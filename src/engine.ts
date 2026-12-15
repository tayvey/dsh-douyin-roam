import { type Bubble, type Channel, peerId } from './browser.js'
import { type Line, type Models, restrictedAction, sensitive } from './model.js'
import { day, digest, freshStats, initial, Notice, quiet, reason, type State } from './state.js'
import {
  firstReplyPrefix,
  formatReply,
  needsLogin,
  type Contact,
  type Phase,
  type Settings,
  type View,
} from './shared.js'

type Batch = {
  context: Line[]
  input: string
  started: number
  due: number
  anchor: string
  controller?: AbortController
}
const minute = 60000
const restoreGrace = 6000
const optOut = /别再?自动回|不要自动回|停止自动回|别回了|别再发了|别用AI回/i

export class Roam {
  private phase: Phase = 'stopped'
  private note = '后台浏览器未运行'
  private checked = 0
  private logs: View['logs'] = []
  private memory = new Map<string, Line[]>()
  private listening = new Set<string>()
  private batches = new Map<string, Batch>()
  private writes = Promise.resolve()
  private jobs = Promise.resolve()
  private epoch = 0
  private alive = true
  private active = false
  // Only for the current browser takeover. Restarting DSH uses state.resume separately.
  private resumeAfterTakeover = false
  private retries = 0
  private reconnectAt = 0
  private checkSince = 0
  private loginSeen = false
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
      resumeAfterTakeover: this.resumeAfterTakeover,
      account: s.accountName,
      revision: s.revision,
      settings: s.settings,
      friends: s.friends,
      stats: this.today(),
      checked: this.checked,
      logs: this.logs,
      uncertain: Object.keys(s.pending),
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
  }
  private stopNow() {
    this.epoch++
    this.reconnectAt = 0
    this.active = false
    this.resumeAfterTakeover = false
    this.state.resume = false
    for (const id of this.batches.keys()) this.cancel(id)
    this.listening.clear()
    this.trial?.abort()
    this.trial = undefined
  }
  private allowed(id: string) {
    const f = this.state.friends.find((f) => f.id === id)
    return (
      this.phase === 'running' &&
      this.active &&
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
    const login = needsLogin(this.phase, this.state.account)
    const takingOver = this.phase === 'manualLogin' || this.phase === 'manual'
    if (takingOver) {
      if (op === 'pause') this.resumeAfterTakeover = false
      if (op === 'manual' || op === 'pause') return
      if (op === 'start') throw new Notice('你正在接管浏览器，请先关闭专用窗口。')
    }
    // A click on Restore can arrive just after the poll noticed the window closing.
    if (op === 'connect' && (this.phase === 'restoring' || this.phase === 'running')) return
    const resume =
      (op === 'manual' && this.phase === 'running' && this.active) ||
      ((op === 'connect' || op === 'manual') && this.resumeAfterTakeover)
    // Invalidate in-flight work before waiting for slow browser I/O.
    this.stopNow()
    this.resumeAfterTakeover = resume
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
          if (login) await this.connect('manualLogin')
          else if (op === 'manual') await this.connect('manual')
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
  private hasEnabledFriend() {
    return this.state.friends.some((f) => f.enabled && !this.state.pending[f.id])
  }
  private assertConfigured() {
    if (!this.state.account) throw new Notice('请先在专用浏览器中登录并确认账号。')
    if (!this.hasEnabledFriend()) throw new Notice('请先启用至少一位已确认的互关好友。')
  }
  private waitForWindowLogin() {
    this.resumeAfterTakeover = false
    this.loginSeen = false
    this.status('manualLogin', '请在专用窗口完成登录和验证。')
  }
  private async connect(mode: 'manual' | 'manualLogin' | 'background' | 'restoring') {
    const epoch = this.epoch
    this.connected = false
    if (mode === 'restoring') this.status(mode, '正在恢复后台连接并核对账号，AI 回复仍处于暂停状态。')
    else this.status('starting', '正在启动专用浏览器…')
    await this.browser.open(this.state.directory, mode === 'manual' || mode === 'manualLogin')
    if (epoch !== this.epoch) return
    this.checkSince = this.clock()
    if (mode === 'manualLogin') this.waitForWindowLogin()
    else if (mode === 'manual') this.status(mode, '你可以继续使用专用窗口。')
    else {
      this.connected = true
      await this.identify(this.active)
    }
  }
  private async awaitLogin(kind: 'login' | 'verify' | 'unconfirmed') {
    if (this.active) {
      this.stopNow()
      if (kind === 'unconfirmed') await this.browser.release()
      await this.save()
    }
    if (kind === 'unconfirmed') {
      if (this.phase !== 'unconfirmed') this.checkSince = this.clock()
      this.status(kind, '已检测到登录会话，正在重试核对抖音号。你也可以打开浏览器查看「我」页面。')
      return
    }
    // Never pop up a window or keep a login flow running in the background.
    this.resumeAfterTakeover = false
    this.connected = false
    await this.browser.close()
    this.status(
      kind,
      kind === 'verify'
        ? '抖音需要验证。请打开专用浏览器，按页面提示完成验证。'
        : '尚未登录或登录已失效。请在专用浏览器中登录。',
    )
  }
  private async identify(refresh: boolean) {
    const epoch = this.epoch
    const who = await this.browser.identity(refresh)
    if (epoch !== this.epoch) return
    // During startup the login dialog can render before the saved profile finishes loading.
    if (
      this.phase === 'restoring' &&
      (who.kind === 'login' || who.kind === 'unconfirmed') &&
      this.clock() - this.checkSince < restoreGrace
    )
      return
    if (who.kind !== 'ready') return this.awaitLogin(who.kind)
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
      if (epoch !== this.epoch) return
    }
    this.checked = this.clock()
    if (this.resumeAfterTakeover) {
      await this.models.check(this.state.settings)
      if (epoch !== this.epoch) return
      // The user can save different settings or disable friends while the check is pending.
      this.active = this.resumeAfterTakeover
      this.resumeAfterTakeover = false
    }
    if (this.active) {
      this.assertConfigured()
      this.status('running', '自动回复已启用，仅处理指定好友。')
      this.state.resume = this.state.settings.restore
      await this.save()
    } else this.status('ready', '后台已连接，AI 回复已暂停。开启后只处理新消息。')
  }
  async configure(settings: Settings, revision: number) {
    if (this.state.revision !== revision) throw new Notice('配置已更新，请刷新设置再保存。')
    if (settings.model || settings.provider || settings.workspace) await this.models.check(settings)
    if (revision !== this.state.revision) throw new Notice('配置已变更，请刷新。')
    if (this.phase === 'running' || this.active) await this.control('pause')
    if (revision !== this.state.revision) throw new Notice('配置已变更，请刷新。')
    if (
      settings.role !== this.state.settings.role ||
      settings.workspace !== this.state.settings.workspace ||
      settings.provider !== this.state.settings.provider ||
      settings.model !== this.state.settings.model ||
      settings.history !== this.state.settings.history
    ) {
      this.memory.clear()
      this.state.positions = {}
    }
    this.resumeAfterTakeover = false
    this.state.settings = settings
    this.state.revision++
    await this.save()
  }
  async add(link: string) {
    const id = peerId(link)
    const epoch = this.epoch
    await this.queue(async () => {
      if (this.phase !== 'ready' || !this.connected || !this.state.account)
        throw new Notice('请在专用浏览器中登录，待后台显示「已暂停」后再添加好友。')
      if (this.state.friends.some((f) => f.id === id)) throw new Notice('此好友已添加。')
      await this.identify(true)
      if (epoch !== this.epoch || this.phase !== 'ready') throw new Notice(this.note)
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
    this.listening.delete(id)
    if (action === 'forget' || action === 'remove') {
      this.memory.delete(id)
      delete this.state.positions[id]
    }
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
    if (!this.hasEnabledFriend()) this.resumeAfterTakeover = false
    await this.save()
    await this.queue(() => this.browser.release(id))
  }
  async forgetAll() {
    for (const id of this.batches.keys()) this.cancel(id)
    this.memory.clear()
    this.state.positions = {}
    this.listening.clear()
    this.log('已清空全部聊天记忆和待发回复。')
    await this.save()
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
  private markSeen(key: string) {
    this.state.seen = [...this.state.seen.slice(-999), key]
  }
  private async observe(f: Contact, rows: Bubble[]) {
    const { id } = f
    if (!this.allowed(id)) return
    const now = this.clock()
    const key = (r: Bubble) => digest(this.state.account, id, r.id)
    const last = rows.length ? key(rows.at(-1)!) : 'empty'
    const previous = this.state.positions[id]
    const recheck = f.until > 0
    const resuming = recheck || !this.listening.has(id)
    if (!resuming && previous?.last === last) return
    this.listening.add(id)
    // Only the hashed position crosses a restart. Never import history before first enable.
    this.state.positions[id] = { last, at: now }
    if (!previous && !recheck) return this.save()
    const index = previous?.last === 'empty' ? -1 : rows.findLastIndex((r) => key(r) === previous?.last)
    const gap = index < 0 && previous?.last !== 'empty'
    const duration = this.state.settings.takeover * minute
    const seen = new Set(this.state.seen)
    const fresh: Bubble[] = []
    let manualAt: number | undefined
    let latestDated = 0
    for (const [i, r] of rows.entries()) {
      const after = gap ? previous && r.time !== undefined && r.time >= previous.at : i > index
      // Recheck dated outgoing messages even if the old position scrolled off the page,
      // or the user cleared memory. Only records after a known position can enter context.
      const recent = recheck && r.side === 'out' && r.time && r.time > now - duration && r.time <= now
      if (!after && !recent) continue
      const hash = key(r)
      if (seen.has(hash)) continue
      seen.add(hash)
      if (after) fresh.push(r)
      if (r.side === 'in') continue
      // An undated bubble needs detection time only if no later bubble gives us a timestamp.
      if (r.time && r.time <= now) {
        latestDated = Math.max(latestDated, r.time)
        manualAt = latestDated
      } else manualAt = now
    }
    const historyOnly = resuming || gap || manualAt !== undefined
    if (historyOnly) this.cancel(id)
    if (gap && previous) this.log('消息列表发生变化，已重新定位，不补发。')
    if (recheck || (!resuming && manualAt !== undefined)) {
      f.until = manualAt !== undefined && manualAt + duration > now ? manualAt + duration : 0
      if (f.until)
        this.log(
          recheck ? '检测到新的本人发言，已延长该会话的暂停时间。' : '检测到本人发言或方向不明，已暂停该会话。',
        )
      else if (recheck) this.log('本人接管已结束，该会话已恢复自动回复。')
    }
    for (const r of fresh) {
      this.markSeen(key(r))
      if (r.side === 'unknown') continue
      if (r.side === 'in' && optOut.test(r.text)) {
        this.cancel(id)
        f.enabled = false
        f.until = 0
        this.log('好友要求停止自动回复，已停用。')
        break
      }
      if (historyOnly) {
        if (r.text && r.text.length <= 1500 && !sensitive(r.text))
          this.remember(id, { who: r.side === 'in' ? '好友' : '本账号手动发送', text: r.text })
        continue
      }
      this.today().received++
      if (!r.text || r.text.length > 1500 || this.limit(id) || (r.time && now - r.time > 5 * minute)) {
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
      const started = prev?.started ?? now
      const input = prev ? prev.input + '\n' + r.text : r.text
      if (input.length > 3000) continue
      // Snapshot before this burst. A canceled generation must not erase a real incoming message.
      const context = prev?.context ?? this.memory.get(id) ?? []
      this.remember(id, { who: '好友', text: r.text })
      this.batches.set(id, {
        context,
        input,
        started,
        due: Math.min(started + 12000, now + this.state.settings.merge * 1000),
        anchor: r.id,
      })
    }
    await this.save()
  }
  private generate(id: string, b: Batch) {
    const epoch = this.epoch
    const ctrl = (b.controller = new AbortController())
    const valid = () => !ctrl.signal.aborted && epoch === this.epoch && this.alive && this.batches.get(id) === b
    const s = this.state.settings
    this.today().calls++
    void this.models
      .reply(s, b.context, b.input, ctrl.signal, (n) => {
        if (valid()) this.today().tokens += n
      })
      .then((result) =>
        this.queue(async () => {
          if (!valid() || !this.allowed(id)) return
          try {
            await this.save()
            if (!valid() || !this.allowed(id)) return
            if (result.action !== 'reply' || this.limit(id) || sensitive(result.text)) {
              this.logNoReply(result.action === 'reply' ? 'skip' : result.action)
              return
            }
            await this.deliver(id, b.anchor, result.text, valid)
          } finally {
            if (this.batches.get(id) === b) this.batches.delete(id)
          }
        }),
      )
      .catch((e) => {
        if (epoch === this.epoch && !ctrl.signal.aborted && this.alive) this.fail(e)
      })
  }
  private async deliver(id: string, anchor: string, body: string, current: () => boolean) {
    const s = this.state
    const valid = () =>
      current() &&
      this.active &&
      !this.limit(id) &&
      s.friends.some((f) => f.id === id && f.enabled && f.until <= this.clock())
    await this.models.check(s.settings)
    const session = await this.browser.hasSession()
    if (!valid()) return
    if (!session) return this.awaitLogin('login')
    s.pending[id] = digest(id, anchor)
    await this.save()
    try {
      const prefix = s.disclosed.includes(id) ? '' : firstReplyPrefix(s.settings)
      const text = formatReply(prefix, body)
      const ok = valid() && (await this.browser.send(id, s.account, anchor, text, valid))
      if (ok) {
        this.markSeen(digest(s.account, id, ok))
        if (prefix) s.disclosed.push(id)
        this.today().sent++
        s.hourly[id] = [...(s.hourly[id] ?? []).filter((t) => this.clock() - t < 60 * minute), this.clock()]
        if (current()) this.remember(id, { who: '我', text: body })
        this.log('已在原会话确认回复。')
      } else this.log('会话或状态发生变化，已取消旧回复。')
      delete s.pending[id]
    } catch {
      this.log('发送结果不明，暂停该好友，请人工核对。')
      throw new Notice('未确认发送结果，已停止该会话，不会重发。')
    } finally {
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
    return this.queue(async () => {
      if (!this.alive) return
      const epoch = this.epoch
      try {
        if (this.reconnectAt && this.clock() >= this.reconnectAt) {
          this.reconnectAt = 0
          await this.connect('background')
          return
        }
        if (this.phase === 'manualLogin' || this.phase === 'manual') {
          // Only the user ends a takeover. Login checks update the status without
          // navigating or closing the visible browser.
          if (!this.browser.alive()) return await this.connect('restoring')
          if (this.phase === 'manual') {
            const session = await this.browser.hasSession().catch(() => undefined)
            if (epoch === this.epoch && session === false) this.waitForWindowLogin()
            return
          }
          const complete = await this.browser.loginComplete()
          if (epoch !== this.epoch) return
          if (complete && this.loginSeen) this.status('manual', '已检测到登录，窗口将保持打开。')
          this.loginSeen = complete
        } else if (this.phase === 'unconfirmed' || this.phase === 'restoring') {
          const elapsed = this.clock() - this.checkSince
          if (elapsed > 180000) {
            this.resumeAfterTakeover = false
            await this.browser.close()
            this.status('error', '未能从个人主页核对抖音号，已停止重试。请检查网络或打开浏览器查看「我」页面。')
            return
          }
          // Revisit the profile once if a stale sign-in prompt survived the startup grace period.
          await this.identify(this.phase === 'restoring' && elapsed >= restoreGrace)
        } else if (this.phase === 'ready' || (this.phase === 'running' && this.active)) {
          if (!this.browser.alive()) throw new Error('closed')
          const session = await this.browser.hasSession()
          if (epoch !== this.epoch) return
          if (!session) return await this.awaitLogin('login')
          if (this.phase === 'ready') return
          if (this.clock() - this.checked >= 60000) {
            await this.models.check(this.state.settings)
            await this.identify(true)
          }
          for (const f of this.state.friends) {
            if (epoch !== this.epoch) return
            if (!this.allowed(f.id)) {
              this.listening.delete(f.id)
              continue
            }
            const rows = await this.browser.read(f.id, f.until > 0 || !this.listening.has(f.id))
            if (epoch !== this.epoch) return
            await this.observe(f, rows)
            const b = this.batches.get(f.id)
            if (b && !b.controller && b.due <= this.clock() && this.allowed(f.id)) this.generate(f.id, b)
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
