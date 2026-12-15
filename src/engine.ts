import { randomUUID } from 'node:crypto'
import { type Bubble, type Channel, latest, peerId } from './browser.js'
import { type Line, type Models, restrictedAction, sensitive } from './model.js'
import { day, digest, freshStats, initial, Notice, quiet, reason, type State } from './state.js'
import { firstReplyPrefix, formatReply, type Draft, type Phase, type Settings, type View } from './shared.js'

type Batch = { input: string; started: number; due: number; anchor: string; controller?: AbortController }
type Candidate = Draft & { anchor: string }
const minute = 60000
const optOut = /别再?自动回|不要自动回|停止自动回|别回了|别再发了|别用AI回/i

export class Roam {
  private phase: Phase = 'stopped'
  private note = '后台浏览器未运行'
  private qr?: string
  private checked = 0
  private logs: View['logs'] = []
  private memory = new Map<string, Line[]>()
  private cursors = new Map<string, string>()
  private batches = new Map<string, Batch>()
  private drafts = new Map<string, Candidate>()
  private sent = new Map<string, string>()
  private writes = Promise.resolve()
  private jobs = Promise.resolve()
  private epoch = 0
  private alive = true
  private active = false
  private retries = 0
  private reconnectAt = 0
  private loginSince = 0
  private trial?: AbortController
  constructor(
    private state: State,
    private persist: (s: State) => Promise<void>,
    private browser: Channel,
    private models: Models,
    private clock = Date.now,
  ) {}
  private today() {
    if (this.state.stats.day !== day(this.clock())) this.state.stats = freshStats(this.clock())
    return this.state.stats
  }
  view(): View {
    const s = this.state
    return structuredClone({
      phase: this.phase,
      note: this.note,
      account: s.accountName,
      qr: this.qr,
      revision: s.revision,
      settings: s.settings,
      friends: s.friends,
      stats: this.today(),
      checked: this.checked,
      logs: this.logs,
      uncertain: Object.keys(s.pending),
      drafts:
        s.settings.mode === 'draft'
          ? [...this.drafts.values()].filter((d) => d.expires > this.clock()).map(({ anchor, ...d }) => d)
          : [],
    })
  }
  private log(message: string) {
    this.logs.unshift({ at: this.clock(), message })
    this.logs.length = Math.min(this.logs.length, 25)
  }
  private logNoReply(action: 'skip' | 'human') {
    this.log(action === 'human' ? '此消息建议由本人处理。' : '本轮未回复。')
  }
  private status(phase: Phase, note: string) {
    this.phase = phase
    this.note = note
    this.qr = undefined
  }
  private save() {
    const copy = structuredClone(this.state)
    const write = this.writes.then(() => this.persist(copy))
    this.writes = write.catch(() => {
      this.stopNow()
      this.status('error', '保存本地状态失败，已暂停。')
    })
    return write
  }
  private queue<T>(job: () => Promise<T>) {
    const run = this.jobs.then(job)
    this.jobs = run.then(
      () => {},
      () => {},
    )
    return run
  }
  private cancel(id: string) {
    this.batches.get(id)?.controller?.abort()
    this.batches.delete(id)
    this.drafts.delete(id)
  }
  private stopNow() {
    this.epoch++
    this.reconnectAt = 0
    this.active = false
    this.state.resume = false
    for (const id of this.batches.keys()) this.cancel(id)
    this.drafts.clear()
    this.cursors.clear()
    this.sent.clear()
    this.qr = undefined
    this.trial?.abort()
    this.trial = undefined
  }
  private allowed(id: string) {
    const f = this.state.friends.find((f) => f.id === id)
    return (
      this.phase === 'running' &&
      this.active &&
      this.state.settings.mode !== 'off' &&
      !!f?.enabled &&
      f.until <= this.clock() &&
      !this.state.pending[id]
    )
  }
  private limit(id: string) {
    const s = this.state.settings
    return (
      quiet(s, this.clock()) ||
      this.today().sent >= s.daily ||
      (this.state.hourly[id] ?? []).filter((t) => this.clock() - t < 60 * minute).length >= s.hourly
    )
  }
  async boot() {
    if (this.state.resume && this.state.settings.restore && this.state.account) {
      this.active = true
      try {
        await this.queue(async () => {
          this.assertConfigured()
          await this.models.check(this.state.settings)
          if (this.alive && this.active) await this.connect('background')
        })
      } catch (e) {
        this.fail(e)
      }
    }
  }
  async dispose() {
    this.alive = false
    const resume = this.state.resume
    this.stopNow()
    this.state.resume = resume
    await this.queue(() => this.browser.close())
    await this.writes
    this.memory.clear()
  }
  async control(op: 'connect' | 'manual' | 'start' | 'pause' | 'stop' | 'logout') {
    const loggingIn =
      this.phase !== 'unconfirmed' &&
      (!this.state.account || ['login', 'confirm', 'verify', 'manualLogin'].includes(this.phase))
    const takingOver = this.phase === 'manualLogin' || this.phase === 'manual'
    // Invalidate in-flight work before waiting for slow browser I/O.
    this.stopNow()
    const epoch = this.epoch
    this.status(op === 'stop' || op === 'logout' ? 'stopped' : 'starting', '正在切换运行状态…')
    return this.queue(async () => {
      if (epoch !== this.epoch) return
      await this.save()
      try {
        if (op === 'stop' || op === 'logout') {
          await this.browser.close()
          if (op === 'logout') {
            await this.browser.erase(this.state.directory)
            this.memory.clear()
            this.logs = []
            this.checked = 0
            const previous = this.state
            this.state = { ...initial(), revision: previous.revision + 1 }
            await this.save()
          }
          this.status('stopped', op === 'logout' ? '已清除本机登录和账号设置。' : '已停止，保留本机登录。')
        } else if (op === 'pause') {
          await this.browser.release()
          if (!this.browser.alive()) this.status('stopped', '已暂停')
          else this.status('ready', '已暂停，待发内容已取消。')
        } else if (op === 'start') {
          this.assertConfigured()
          await this.models.check(this.state.settings)
          if (epoch !== this.epoch) return
          this.active = true
          await this.browser.release()
          if (this.browser.alive() && this.connected) await this.identify(true)
          else await this.connect('background')
        } else {
          this.retries = 0
          if (op === 'manual') await this.connect(loggingIn ? 'manualLogin' : 'manual')
          else await this.connect(takingOver ? 'restoring' : 'background')
        }
      } catch (e) {
        if (epoch === this.epoch) {
          this.stopNow()
          this.status('error', reason(e))
        }
        throw e
      }
    })
  }
  private connected = false
  private assertConfigured() {
    if (!this.state.account) throw new Notice('请先扫码登录并确认账号。')
    if (this.state.settings.mode === 'off') throw new Notice('请在回复设置中选择草稿或自动回复并保存。')
    if (!this.state.friends.some((f) => f.enabled && !this.state.pending[f.id]))
      throw new Notice('请先启用至少一位已确认的互关好友。')
  }
  private async connect(mode: 'manual' | 'manualLogin' | 'background' | 'restoring') {
    const epoch = this.epoch
    this.connected = false
    if (mode === 'restoring') this.status(mode, '正在恢复后台并核对登录账号…')
    else this.status('starting', '正在启动专用浏览器…')
    await this.browser.open(this.state.directory, mode === 'manual' || mode === 'manualLogin')
    if (epoch !== this.epoch) return
    this.loginSince = this.clock()
    if (mode === 'manualLogin') {
      this.status(
        mode,
        '请在专用窗口完成登录或验证。如再次出现二维码，请在窗口内扫码。登录成功后窗口会自动关闭并恢复后台。',
      )
    } else if (mode === 'manual') {
      this.status(mode, '已暂停回复。关闭专用窗口或点击「恢复后台」后，插件会重新核对账号。')
    } else {
      this.connected = true
      await this.identify(this.active)
    }
  }
  private async identify(refresh: boolean) {
    const epoch = this.epoch
    const who = await this.browser.identity(refresh)
    if (epoch !== this.epoch) return
    // During startup the login dialog can render before the saved profile finishes loading.
    if (
      this.phase === 'restoring' &&
      (who.kind === 'login' || who.kind === 'unconfirmed') &&
      this.clock() - this.loginSince < 6000
    )
      return
    if (who.kind !== 'ready') {
      if (this.phase === 'running' || this.active) {
        this.stopNow()
        this.loginSince = this.clock()
        await this.browser.release()
        await this.save()
      }
      if (who.kind === 'unconfirmed') {
        this.status(
          'unconfirmed',
          '暂时无法从个人主页核对抖音号，正在自动重试。你也可以打开浏览器查看「我」页面。',
        )
      } else if (who.kind === 'verify') {
        const method = who.method === 'sms' ? '短信验证' : '安全验证'
        this.status('verify', `抖音需要${method}。请打开专用浏览器完成验证，登录成功后会自动恢复后台。`)
      } else if (who.kind === 'confirm') {
        if (this.phase !== 'confirm') this.loginSince = this.clock()
        this.status(
          'confirm',
          who.mobile ? '已扫码，请在手机上的抖音 App 确认登录。' : '正在确认登录结果，请稍候。',
        )
      } else {
        this.status(
          'login',
          who.qr ? '请用抖音扫码并在手机确认。' : '抖音显示了登录入口，正在获取二维码。也可以打开浏览器登录。',
        )
        this.qr = who.qr
      }
      return
    }
    if (this.state.account && this.state.account !== who.id) {
      this.stopNow()
      this.memory.clear()
      await this.browser.close()
      this.status('error', '检测到账号变更。请先清除旧账号数据，再重新登录。')
      await this.save()
      return
    }
    if (this.state.account !== who.id || this.state.accountName !== who.label) {
      this.state.account = who.id
      this.state.accountName = who.label
      this.state.revision++
      await this.save()
    }
    this.checked = this.clock()
    if (this.active) {
      this.assertConfigured()
      this.status(
        'running',
        this.state.settings.mode === 'draft' ? '仅生成草稿，等待你确认。' : '自动回复已启用，仅处理指定好友。',
      )
      this.state.resume = this.state.settings.restore
      await this.save()
    } else this.status('ready', '账号已登录，点击「开始运行」后才会读取指定会话。')
  }
  async configure(settings: Settings, revision: number) {
    if (this.state.revision !== revision) throw new Notice('配置已更新，请刷新设置再保存。')
    if (settings.model || settings.provider || settings.workspace || settings.mode !== 'off')
      await this.models.check(settings)
    if (revision !== this.state.revision) throw new Notice('配置已变更，请刷新。')
    if (this.phase === 'running' || this.active) await this.control('pause')
    if (revision !== this.state.revision) throw new Notice('配置已变更，请刷新。')
    if (
      settings.role !== this.state.settings.role ||
      settings.workspace !== this.state.settings.workspace ||
      settings.provider !== this.state.settings.provider ||
      settings.model !== this.state.settings.model ||
      settings.history !== this.state.settings.history
    )
      this.memory.clear()
    this.state.settings = settings
    this.state.revision++
    await this.save()
  }
  async add(link: string) {
    const id = peerId(link)
    const epoch = this.epoch
    await this.queue(async () => {
      if (this.phase !== 'ready' || !this.connected || !this.state.account)
        throw new Notice('请在后台登录后暂停运行，再添加好友。')
      if (this.state.friends.some((f) => f.id === id)) throw new Notice('此好友已添加。')
      const account = await this.browser.identity(true)
      if (account.kind !== 'ready' || account.id !== this.state.account)
        throw new Notice('请重新确认当前登录。')
      const name = await this.browser.inspect(id)
      if (epoch !== this.epoch) return
      this.state.friends.push({ name, id, enabled: false, until: 0 })
      await this.save()
    })
  }
  async friend(id: string, action: 'enable' | 'disable' | 'forget' | 'remove' | 'resolve') {
    const f = this.state.friends.find((f) => f.id === id)
    if (!f) throw new Notice('好友不存在。')
    this.cancel(id)
    this.cursors.delete(id)
    if (action === 'forget' || action === 'remove') this.memory.delete(id)
    if (action === 'resolve') {
      delete this.state.pending[id]
      f.enabled = false
    }
    if (action === 'remove') {
      if (this.state.pending[id]) throw new Notice('请先核对未确认的发送。')
      this.state.friends = this.state.friends.filter((v) => v.id !== id)
    }
    if (action === 'enable' || action === 'disable') {
      f.enabled = action === 'enable'
      f.until = 0
    }
    await this.save()
    await this.queue(() => this.browser.release(id))
  }
  forgetAll() {
    for (const id of this.batches.keys()) this.cancel(id)
    this.memory.clear()
    this.drafts.clear()
    this.log('已清空本次运行的聊天记忆和草稿')
  }
  async trialReply(s: Settings, input: string) {
    if (this.trial) throw new Notice('试聊正在生成中。')
    const ctrl = (this.trial = new AbortController())
    const state = this.state
    try {
      this.today().calls++
      const result = await this.models.reply(s, [], input, ctrl.signal, (n) => {
        if (this.state === state) this.today().tokens += n
      })
      ctrl.signal.throwIfAborted()
      return result.action === 'reply'
        ? { ...result, text: formatReply(firstReplyPrefix(s), result.text) }
        : result
    } finally {
      if (this.trial === ctrl) this.trial = undefined
      if (this.state === state) await this.save()
    }
  }
  private remember(id: string, ...lines: Line[]) {
    const n = this.state.settings.history
    if (n) this.memory.set(id, [...(this.memory.get(id) ?? []), ...lines].slice(-n))
  }
  private async observe(id: string, rows: Bubble[]) {
    if (!this.allowed(id)) return
    const last = latest(rows)
    const old = this.cursors.get(id)
    this.cursors.set(id, last)
    if (!old || old === last) return
    const index = old === 'empty' ? -1 : rows.map((r) => r.id).lastIndexOf(old)
    if (index < 0 && old !== 'empty') {
      this.cancel(id)
      this.log('消息列表发生变化，已重新定位，不补发。')
      return
    }
    for (const r of rows.slice(index + 1)) {
      const key = digest(this.state.account, id, r.id)
      if (this.state.seen.includes(key)) continue
      this.state.seen = [...this.state.seen.slice(-999), key]
      if (r.side !== 'in') {
        if (r.side === 'out' && this.sent.get(id) === r.id) {
          this.sent.delete(id)
          continue
        }
        this.cancel(id)
        const f = this.state.friends.find((f) => f.id === id)!
        f.until = this.clock() + this.state.settings.takeover * minute
        this.log('检测到本人发言或方向不明，已暂停该会话。')
        await this.save()
        return
      }
      this.today().received++
      if (optOut.test(r.text)) {
        this.cancel(id)
        this.state.friends.find((f) => f.id === id)!.enabled = false
        this.log('好友要求停止自动回复，已停用。')
        await this.save()
        return
      }
      if (!r.text || r.text.length > 1500 || this.limit(id) || (r.time && this.clock() - r.time > 5 * minute)) {
        this.cancel(id)
        this.log('已跳过非文字、过期或超出限制的消息。')
        continue
      }
      if (sensitive(r.text)) {
        this.cancel(id)
        this.logNoReply(restrictedAction(this.state.settings.role))
        continue
      }
      const prev = this.batches.get(id)
      this.cancel(id)
      const started = prev?.started ?? this.clock()
      const input = prev ? prev.input + '\n' + r.text : r.text
      if (input.length > 3000) continue
      this.batches.set(id, {
        input,
        started,
        due: Math.min(started + 12000, this.clock() + this.state.settings.merge * 1000),
        anchor: r.id,
      })
    }
    await this.save()
  }
  private generate(id: string, b: Batch) {
    const epoch = this.epoch
    const ctrl = (b.controller = new AbortController())
    const valid = () =>
      !ctrl.signal.aborted &&
      this.allowed(id) &&
      this.batches.get(id) === b &&
      this.cursors.get(id) === b.anchor
    const s = this.state.settings
    this.today().calls++
    void this.models
      .reply(s, this.memory.get(id) ?? [], b.input, ctrl.signal, (n) => {
        if (valid()) this.today().tokens += n
      })
      .then((result) =>
        this.queue(async () => {
          if (!valid()) return
          this.batches.delete(id)
          await this.save()
          if (result.action !== 'reply' || this.limit(id)) {
            this.logNoReply(result.action === 'reply' ? 'skip' : result.action)
            return
          }
          if (!this.allowed(id) || ctrl.signal.aborted || this.cursors.get(id) !== b.anchor) return
          const d = {
            id: randomUUID(),
            peer: id,
            input: b.input,
            text: result.text,
            prefix: this.state.disclosed.includes(id) ? '' : firstReplyPrefix(s),
            expires: this.clock() + 5 * minute,
            anchor: b.anchor,
          }
          this.drafts.set(id, d)
          if (s.mode === 'auto') await this.deliver(d, d.text)
          else this.log('新草稿待确认。')
        }),
      )
      .catch((e) => {
        if (epoch === this.epoch && !ctrl.signal.aborted && this.alive) this.fail(e)
      })
  }
  async draft(key: string, text?: string) {
    return this.queue(async () => {
      const d = [...this.drafts.values()].find((d) => d.id === key)
      if (!d) throw new Notice('草稿已失效。')
      if (text === undefined) this.drafts.delete(d.peer)
      else await this.deliver(d, text)
    })
  }
  private async deliver(d: Candidate, body: string) {
    const id = d.peer
    const s = this.state
    const epoch = this.epoch
    const valid = () =>
      this.alive &&
      this.active &&
      epoch === this.epoch &&
      this.drafts.get(id) === d &&
      this.clock() < d.expires &&
      !this.limit(id) &&
      s.friends.some((f) => f.id === id && f.enabled && f.until <= this.clock())
    if (!this.allowed(id) || !valid() || sensitive(body))
      throw new Notice('草稿已失效或包含需要人工处理的内容。')
    await this.models.check(s.settings)
    if (!valid()) return
    s.pending[id] = digest(id, d.anchor)
    await this.save()
    try {
      const text = formatReply(d.prefix, body)
      const ok = valid() && (await this.browser.send(id, s.account, d.anchor, text, valid))
      if (ok) {
        this.sent.set(id, ok)
        if (d.prefix) s.disclosed.push(id)
        this.today().sent++
        s.hourly[id] = [...(s.hourly[id] ?? []).filter((t) => this.clock() - t < 60 * minute), this.clock()]
        this.remember(id, { who: '好友', text: d.input }, { who: '我', text: body })
        this.log('已在原会话确认回复。')
      } else this.log('会话或状态发生变化，已取消旧回复。')
      delete s.pending[id]
    } catch {
      this.log('发送结果不明，暂停该好友，请人工核对。')
      throw new Notice('未确认发送结果，已停止该会话，不会重发。')
    } finally {
      this.drafts.delete(id)
      await this.save()
    }
  }
  private fail(e: unknown) {
    this.stopNow()
    this.status('error', reason(e))
    this.log(this.note)
    void this.save().catch(() => {})
  }
  async tick() {
    if (!this.alive) return
    return this.queue(async () => {
      const epoch = this.epoch
      try {
        if (this.reconnectAt && this.clock() >= this.reconnectAt) {
          this.reconnectAt = 0
          await this.connect('background')
          return
        }
        if (this.phase === 'manualLogin' || this.phase === 'manual') {
          // Closing the window can race the last login check. Reopen the same profile once
          // and let the background browser verify the account before reporting success.
          const closed = !this.browser.alive()
          if (!closed && (this.phase === 'manual' || !(await this.browser.loginComplete()))) return
          if (epoch === this.epoch && this.alive) await this.connect('restoring')
        } else if (
          this.phase === 'login' ||
          this.phase === 'confirm' ||
          this.phase === 'verify' ||
          this.phase === 'unconfirmed' ||
          this.phase === 'restoring'
        ) {
          if (this.phase === 'verify') this.loginSince = this.clock()
          else if (this.clock() - this.loginSince > 180000) {
            await this.browser.close()
            if (this.phase === 'unconfirmed')
              this.status(
                'error',
                '未能从个人主页核对抖音号，已停止重试。请检查网络或打开浏览器查看「我」页面。',
              )
            else
              this.status('stopped', '登录超时。若扫码后还需短信或安全验证，请打开浏览器接管并在窗口内登录。')
            return
          }
          await this.identify(false)
        } else if (this.phase === 'running' && this.active) {
          if (!this.browser.alive()) throw new Error('closed')
          if (this.clock() - this.checked >= 60000) {
            await this.models.check(this.state.settings)
            await this.identify(true)
          }
          for (const f of this.state.friends) {
            if (epoch !== this.epoch) return
            if (!this.allowed(f.id)) {
              this.cursors.delete(f.id)
              continue
            }
            const rows = await this.browser.read(f.id)
            if (epoch !== this.epoch) return
            await this.observe(f.id, rows)
            const b = this.batches.get(f.id)
            if (b && !b.controller && b.due <= this.clock() && this.allowed(f.id)) this.generate(f.id, b)
            if ((this.drafts.get(f.id)?.expires ?? Infinity) <= this.clock()) this.drafts.delete(f.id)
          }
          if (epoch === this.epoch) this.retries = 0
        }
      } catch (e) {
        if (epoch !== this.epoch) return
        if (this.active && !(e instanceof Notice) && this.retries < 3) {
          this.stopNow()
          this.active = true
          this.reconnectAt = this.clock() + [5000, 15000, 60000][this.retries++]!
          this.status('starting', '连接中断，稍后重新连接…')
        } else this.fail(e)
      }
    })
  }
}
