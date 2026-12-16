import { SendSkipped, SendUnconfirmed, type Bubble, type Channel } from './browser.js'
import { cleanBrowserChoice, resolveBrowser } from './browser-choice.js'
import { replyWithMemory } from './context.js'
import { SummaryFailure } from './compaction.js'
import { ChatLoading } from './im.js'
import {
  MediaChanged,
  MediaFailure,
  mediaFeedback,
  mediaLabels,
  withoutFrames,
  type MediaRef,
  type MediaPart,
} from './media.js'
import { ChatMemory, type MemoryLine } from './memory.js'
import { ContextOverflow, type Models, restrictedAction, sensitive, type Usage } from './model.js'
import { day, digest, freshStats, initial, Notice, reason, type State } from './state.js'
import {
  firstReplyPrefix,
  formatReply,
  needsLogin,
  sameBrowser,
  type BrowserChoice,
  type BrowserKind,
  type Contact,
  type PersonaRequest,
  type Phase,
  type Settings,
  type View,
} from './shared.js'

type Batch = {
  firstKey: string
  input: string
  started: number
  due: number
  anchor: string
  media: MediaRef[]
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
  private listening = new Set<string>()
  private waiting = new Set<string>()
  private submitting?: string
  private batches = new Map<string, Batch>()
  private writes = Promise.resolve()
  private jobs = Promise.resolve()
  private epoch = 0
  private alive = true
  private active = false
  private retries = 0
  private reconnectAt = 0
  private checkSince = 0
  private loginSeen = false
  private sessionBrowser?: BrowserChoice
  private activeBrowser?: BrowserKind
  private preview?: AbortController
  constructor(
    private state: State,
    private persist: (s: State) => Promise<void>,
    private browser: Channel,
    private models: Models,
    private clock = Date.now,
    private memory = ChatMemory.local(state.memoryId),
  ) {}
  private today() {
    if (this.state.stats.day !== day(this.clock())) this.state.stats = freshStats(this.clock())
    return this.state.stats
  }
  view(): View {
    const s = this.state
    return structuredClone({
      phase: this.phase,
      browser: s.browser,
      activeBrowser: this.activeBrowser,
      browserPending: !!this.sessionBrowser && !sameBrowser(this.sessionBrowser, s.browser),
      note: this.note,
      roaming: s.roaming,
      autoReply: s.autoReply,
      resumeAfterTakeover:
        s.autoReply && (this.phase === 'manual' || this.phase === 'restoring' || this.phase === 'unconfirmed'),
      account: s.accountName,
      revision: s.revision,
      settings: s.settings,
      friends: s.friends,
      stats: this.today(),
      checked: this.checked,
      logs: this.logs,
      uncertain: Object.keys(s.pending).filter((id) => id !== this.submitting),
      waiting: [...this.waiting],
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
    if (phase === 'error') this.resetBrowser()
    this.phase = phase
    this.note = note
  }
  private save() {
    const copy = structuredClone(this.state)
    const write = this.writes.then(() => this.persist(copy))
    this.writes = write.catch(() => {
      this.cancelWork()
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
  // Releasing runtime resources (including DSH shutdown) must not change either saved switch.
  private cancelWork() {
    this.epoch++
    this.reconnectAt = 0
    this.active = false
    for (const id of this.batches.keys()) this.cancel(id)
    this.listening.clear()
    this.waiting.clear()
    this.preview?.abort()
    this.preview = undefined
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
  async boot() {
    if (!this.state.roaming || !this.state.account) return
    const epoch = this.epoch
    try {
      await this.queue(async () => {
        if (this.alive && epoch === this.epoch) await this.connect('background')
      })
    } catch (e) {
      if (epoch === this.epoch) this.fail(e)
    }
  }
  async dispose() {
    this.alive = false
    this.cancelWork()
    try {
      await this.queue(() => this.browser.close())
      await this.writes
    } finally {
      this.memory.close()
    }
  }
  async control(op: 'connect' | 'manual' | 'start' | 'pause' | 'stop' | 'logout' | 'prepareUpdate') {
    const login = needsLogin(this.phase, this.state.account)
    const takingOver = this.phase === 'manualLogin' || this.phase === 'manual'
    if (op === 'pause') {
      this.state.autoReply = false
      if (!this.active && this.phase !== 'running') return this.save()
    }
    if (takingOver) {
      if (op === 'manual') return
      if (op === 'start') throw new Notice('你正在接管浏览器，请先关闭专用窗口。')
    }
    // A click on Restore can arrive just after the poll noticed the window closing.
    if (op === 'connect' && (this.phase === 'restoring' || this.phase === 'running')) return
    const closing = op === 'stop' || op === 'logout' || op === 'prepareUpdate'
    if (closing) this.resetBrowser()
    if (op === 'stop' || op === 'logout') this.state.roaming = false
    if (op === 'connect' && this.state.account && !login) this.state.roaming = true
    if (op === 'logout') this.state.autoReply = false
    // Invalidate in-flight work before waiting for slow browser I/O.
    this.cancelWork()
    const epoch = this.epoch
    this.status(closing ? 'stopped' : 'starting', '正在切换运行状态…')
    // Queue the user's choice now, even if shutdown cancels the pending browser operation.
    const saved = this.save()
    return this.queue(async () => {
      await saved
      if (epoch !== this.epoch) return
      try {
        if (closing) {
          await this.browser.close()
          if (op === 'logout') {
            await this.browser.erase(this.state.directory)
            this.logs = []
            this.checked = 0
            const previous = this.state
            this.state = {
              ...initial(),
              browser: previous.browser,
              memoryId: previous.memoryId,
              revision: previous.revision + 1,
            }
            await this.save()
          }
          this.status(
            'stopped',
            op === 'logout'
              ? '已清除本机登录和账号设置。'
              : op === 'prepareUpdate'
                ? '更新前已关闭专用浏览器，重新加载时按原状态恢复。'
                : '专用浏览器已关闭，保留本机登录。',
          )
        } else if (op === 'pause') {
          await this.browser.release()
          if (!this.browser.alive()) this.status('stopped', '已暂停')
          else this.status('ready', '已暂停，待发内容已取消。')
        } else if (op === 'start') {
          if (!this.state.roaming) throw new Notice('请先开始抖音漫游。')
          this.assertConfigured()
          await this.models.check(this.state.settings)
          if (epoch !== this.epoch) return
          this.active = true
          await this.browser.release()
          if (epoch !== this.epoch) return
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
          this.cancelWork()
          this.status('error', reason(e))
        }
        throw e
      }
    })
  }
  private connected = false
  private resetBrowser() {
    this.sessionBrowser = undefined
    this.activeBrowser = undefined
  }
  async configureBrowser(choice: BrowserChoice, previous: BrowserChoice) {
    const browser = cleanBrowserChoice(choice)
    if (browser.mode !== 'auto') resolveBrowser(browser)
    return this.queue(async () => {
      if (!sameBrowser(previous, this.state.browser))
        throw new Notice('浏览器设置已在其他窗口修改，请放弃更改后重新选择。')
      this.state.browser = browser
      await this.save()
    })
  }
  private hasEnabledFriend() {
    return this.state.friends.some((f) => f.enabled && (!this.state.pending[f.id] || f.id === this.submitting))
  }
  private assertConfigured() {
    if (!this.state.account) throw new Notice('请先在专用浏览器中登录并确认账号。')
    if (!this.hasEnabledFriend()) throw new Notice('没有可回复的好友，请检查「指定好友」名单。')
  }
  private async waitForWindowLogin() {
    if (this.state.autoReply) {
      this.state.autoReply = false
      await this.save()
    }
    this.loginSeen = false
    this.status('manualLogin', '请在专用窗口完成登录和验证。')
  }
  private async connect(mode: 'manual' | 'manualLogin' | 'background' | 'restoring') {
    const epoch = this.epoch
    this.connected = false
    if (mode === 'restoring') this.status(mode, '正在恢复后台连接并核对账号，AI 回复仍处于暂停状态。')
    else this.status('starting', '正在启动专用浏览器…')
    // Keep takeover and recovery on the same profile, even if the user saved a new preference.
    const choice = (this.sessionBrowser ??= this.state.browser)
    const kind = await this.browser.open(
      this.state.directory,
      mode === 'manual' || mode === 'manualLogin',
      choice,
    )
    if (epoch !== this.epoch) return
    this.activeBrowser = kind
    this.checkSince = this.clock()
    if (mode === 'manualLogin') await this.waitForWindowLogin()
    else if (mode === 'manual') this.status(mode, '你可以继续使用专用窗口。')
    else {
      this.connected = true
      await this.identify(this.active)
    }
  }
  private async awaitLogin(kind: 'login' | 'verify' | 'unconfirmed') {
    if (this.active || (kind !== 'unconfirmed' && this.state.autoReply)) {
      this.cancelWork()
      this.state.autoReply = false
      if (kind === 'unconfirmed') await this.browser.release()
      await this.save()
    }
    if (kind === 'unconfirmed') {
      if (this.phase !== 'unconfirmed') this.checkSince = this.clock()
      this.status(kind, '已检测到登录会话，正在重试核对抖音号。你也可以打开浏览器查看「我」页面。')
      return
    }
    // Never pop up a window or keep a login flow running in the background.
    this.connected = false
    this.resetBrowser()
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
      this.cancelWork()
      this.state.roaming = false
      this.state.autoReply = false
      await this.browser.close()
      this.status('error', '检测到账号变更。请先退出旧账号，再重新登录。各账号的记忆分开保留。')
      await this.save()
      return
    }
    const changed = this.state.account !== who.id || this.state.accountName !== who.label
    if (changed) {
      this.state.account = who.id
      this.state.accountName = who.label
      this.state.revision++
    }
    if (changed || !this.state.roaming) {
      this.state.roaming = true
      await this.save()
      if (epoch !== this.epoch) return
    }
    this.checked = this.clock()
    if (this.state.autoReply && !this.active) {
      try {
        this.assertConfigured()
        await this.models.check(this.state.settings)
      } catch (e) {
        if (epoch !== this.epoch) return
        this.state.autoReply = false
        this.log('未能恢复自动回复。' + reason(e))
        await this.save()
      }
      if (epoch !== this.epoch) return
      // The switch, settings or friend list may have changed during the check.
      this.active = this.state.autoReply
    }
    if (this.active) {
      this.assertConfigured()
      this.status('running', '自动回复已启用，仅处理指定好友。')
      if (!this.state.autoReply) {
        this.state.autoReply = true
        await this.save()
      }
    } else this.status('ready', '后台已连接，AI 回复已暂停。开启后只处理新消息。')
  }
  async configure(settings: Settings, revision: number) {
    if (this.state.revision !== revision) throw new Notice('配置已更新，请刷新设置再保存。')
    if (settings.model || settings.provider || settings.workspace) await this.models.check(settings)
    if (revision !== this.state.revision) throw new Notice('配置已变更，请刷新。')
    if (this.phase === 'running' || this.active) await this.control('pause')
    if (revision !== this.state.revision) throw new Notice('配置已变更，请刷新。')
    this.state.autoReply = false
    this.state.settings = settings
    this.state.revision++
    await this.save()
  }
  private friendAccess(revision: number) {
    const epoch = this.epoch
    const available = () =>
      this.alive &&
      this.connected &&
      !!this.state.account &&
      (this.phase === 'ready' || (this.phase === 'running' && this.active))
    if (!available()) throw new Notice('请先在专用浏览器中登录并连接后台，再选择好友。')
    if (this.state.revision !== revision) throw new Notice('运行状态已变化，请重新选择好友。')
    return () => this.epoch === epoch && this.state.revision === revision && available()
  }
  async mutuals(revision: number) {
    const valid = this.friendAccess(revision)
    const list = await this.browser.mutuals(this.state.account, valid)
    if (!valid()) throw new Notice('运行状态已变化，请重新读取好友。')
    return list
  }
  async addFriends(ids: string[], revision: number) {
    const valid = this.friendAccess(revision)
    const selected = new Set(ids)
    const checkSelection = () => {
      if (!valid()) throw new Notice('运行状态已变化，已取消添加。')
      if (this.state.friends.some((f) => selected.has(f.id))) throw new Notice('此好友已添加。')
    }
    // Only the account page and the final commit share the queue with chat polling and delivery.
    await this.queue(async () => {
      checkSelection()
      await this.identify(true)
      if (!valid() && this.phase !== 'ready' && this.phase !== 'running') throw new Notice(this.note)
    })
    const additions: Contact[] = []
    for (const id of selected) {
      if (!valid()) throw new Notice('账号或运行状态已变化，已取消添加。')
      try {
        const name = await this.browser.inspect(id)
        additions.push({ name, id, enabled: true, until: 0 })
      } catch (e) {
        if (ids.length === 1) throw e
        throw new Notice('本次未添加好友。主页尾号 ' + id.slice(-6) + ' 核验失败。' + reason(e))
      }
    }
    return this.queue(async () => {
      // Another settings window may have added one of these friends during inspection.
      checkSelection()
      if (this.active || additions.length > 1) await this.identify(true)
      else if (!(await this.browser.hasSession())) throw new Notice('登录已失效，已取消添加。')
      if (!valid()) throw new Notice('账号或运行状态已变化，已取消添加。')
      this.state.friends.push(...additions)
      await this.save()
    })
  }
  async friend(id: string, action: 'resume' | 'forget' | 'remove' | 'resolve' | 'resolveResume') {
    const f = this.state.friends.find((f) => f.id === id)
    if (!f) throw new Notice('好友不存在。')
    if (this.submitting === id && action !== 'forget') throw new Notice('正在发送，请稍后再操作。')
    if (action === 'remove' && this.state.pending[id]) throw new Notice('请先核对未确认的发送。')
    if (action === 'resume' && (!f.enabled || !f.until || this.state.pending[id]))
      throw new Notice('仅可提前结束本人接管。')
    const resolving = action === 'resolve' || action === 'resolveResume'
    if (resolving && !this.state.pending[id]) throw new Notice('没有待核对的发送。')
    this.cancel(id)
    this.listening.delete(id)
    this.waiting.delete(id)
    if (action === 'forget') this.memory.clear(this.state.account, id)
    // Re-adding resumes saved context but never imports messages from outside the list.
    if (action === 'forget' || action === 'remove') delete this.state.positions[id]
    if (resolving) {
      delete this.state.pending[id]
      // Older clients only confirm the outcome. Resuming new messages requires an explicit choice.
      if (action === 'resolve') {
        f.enabled = false
        f.until = 0
      }
    }
    if (action === 'remove') {
      this.state.friends = this.state.friends.filter((v) => v.id !== id)
    }
    if (action === 'resume') f.until = 0
    if (!this.hasEnabledFriend()) {
      this.state.autoReply = false
      if (this.active) await this.control('pause')
    }
    await this.save()
    await this.queue(() => this.browser.release(id))
  }
  async forgetAll() {
    if (!this.state.account) throw new Notice('请先确认要清空记忆的抖音账号。')
    for (const id of this.batches.keys()) this.cancel(id)
    this.memory.clear(this.state.account)
    this.state.positions = {}
    this.listening.clear()
    this.log('已清空当前账号的全部聊天记忆和待发回复。')
    await this.save()
  }
  async trialReply(s: Settings, input: string) {
    const result = await this.runPreview((signal, usage) => this.models.reply(s, [], input, signal, usage))
    return result.action === 'reply'
      ? { ...result, text: formatReply(firstReplyPrefix(s), result.text) }
      : result
  }
  writePersona(request: PersonaRequest) {
    return this.runPreview((signal, usage) => this.models.writePersona(request, signal, usage))
  }
  private async runPreview<T>(generate: (signal: AbortSignal, usage: Usage) => Promise<T>) {
    if (this.preview) throw new Notice('正在生成性格或试聊回复，请稍候。')
    const ctrl = (this.preview = new AbortController())
    const state = this.state
    try {
      const result = await generate(ctrl.signal, (metric, n) => {
        if (this.state === state) this.today()[metric] += n
      })
      ctrl.signal.throwIfAborted()
      return result
    } finally {
      if (this.preview === ctrl) this.preview = undefined
      if (this.state === state) await this.save()
    }
  }
  private markSeen(keys: string[]) {
    this.state.seen = this.state.seen.concat(keys).slice(-1000)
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
    // The cursor controls catch-up independently of the saved conversation.
    if (!previous && !recheck) {
      this.state.positions[id] = { last, at: now }
      return this.save()
    }
    const index = previous?.last === 'empty' ? -1 : rows.findLastIndex((r) => key(r) === previous?.last)
    const gap = index < 0 && previous?.last !== 'empty'
    const duration = this.state.settings.takeover * minute
    const seen = new Set(this.state.seen)
    const fresh: (Bubble & { key: string })[] = []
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
      if (after) fresh.push({ ...r, key: hash })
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
    const additions: MemoryLine[] = []
    for (const r of fresh) {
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
          additions.push({ key: r.key, who: r.side === 'in' ? '好友' : '本账号手动发送', text: r.text })
        continue
      }
      this.today().received++
      if ((!r.text && !r.media) || r.text.length > 1500 || (r.time && now - r.time > 5 * minute)) {
        this.cancel(id)
        this.log('已跳过不支持、过期或过长的消息。')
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
      const text = r.media ? '【' + mediaLabels[r.media.kind] + '】' : r.text
      const input = prev ? prev.input + '\n' + text : text
      const media = [...(prev?.media ?? []), ...(r.media ? [r.media] : [])]
      if (input.length > 3000) {
        this.log('本轮合并的来信过长，已跳过。')
        continue
      }
      additions.push({ key: r.key, who: '好友', text })
      this.batches.set(id, {
        // Save the whole burst immediately but exclude it from the historical context.
        firstKey: prev?.firstKey ?? r.key,
        input,
        media,
        started,
        due: Math.min(started + 12000, now + this.state.settings.merge * 1000),
        anchor: r.id,
      })
    }
    // Advance the durable cursor only after the messages are on disk. A failed write can be retried as context.
    this.memory.append(this.state.account, id, additions)
    this.state.positions[id] = { last, at: now }
    this.markSeen(fresh.map((r) => r.key))
    await this.save()
  }
  private async visuals(id: string, batch: Batch, signal: AbortSignal) {
    const visuals: MediaPart[] = []
    let vision = true
    if (batch.media.some((ref) => ref.kind !== 'file' && ref.kind !== 'audio')) {
      try {
        await this.models.checkVision(this.state.settings, signal)
      } catch (e) {
        signal.throwIfAborted()
        if (!(e instanceof MediaFailure)) throw e
        vision = false
        this.log(e.message)
      }
    }
    let previews = 0
    for (const ref of batch.media) {
      signal.throwIfAborted()
      if (ref.kind === 'file' || ref.kind === 'audio') {
        visuals.push({ kind: ref.kind, frames: [] })
        this.log(
          ref.kind === 'file' ? '文件卡片没有预览，按看不到内容回复。' : '语音不转写，按听不到内容回复。',
        )
        continue
      }
      if (!vision || ++previews > 6) {
        if (previews === 7) this.log('本轮仅提取前 6 项画面，其余按无法查看处理。')
        visuals.push({ kind: ref.kind === 'image' ? 'unseenImage' : 'unseenVideo', frames: [] })
        continue
      }
      const visual = await this.browser.media(id, ref, batch.anchor, signal).catch((e) => {
        signal.throwIfAborted()
        if (e instanceof MediaChanged) throw e
        return undefined
      })
      signal.throwIfAborted()
      if (visual?.frames.length) {
        if (visual.kind === 'cover') this.log('视频暂时无法播放，本轮仅识别封面。')
        visuals.push(visual)
      } else {
        this.log('未能读取' + mediaLabels[ref.kind] + '画面，将说明无法查看。')
        visuals.push({ kind: ref.kind === 'image' ? 'unseenImage' : 'unplayable', frames: [] })
      }
    }
    return visuals
  }
  private generate(id: string, b: Batch) {
    const epoch = this.epoch
    const ctrl = (b.controller = new AbortController())
    const valid = () => !ctrl.signal.aborted && epoch === this.epoch && this.alive && this.batches.get(id) === b
    const s = this.state.settings
    const usage: Usage = (metric, n) => {
      if (valid()) this.today()[metric] += n
    }
    const generate = async () => {
      let visuals = b.media.length ? await this.visuals(id, b, ctrl.signal) : []
      if (!valid() || !this.allowed(id)) return
      const reply = () =>
        replyWithMemory(
          this.models,
          this.memory,
          this.state.account,
          id,
          { ...b, visuals },
          s,
          ctrl.signal,
          usage,
        )
      if (!visuals.length) return reply()
      // A provider can reject images even if its catalog advertised them. Retry only
      // generation, once, with this same friend's text and explicit visibility limits.
      while (true) {
        try {
          return await reply()
        } catch (e) {
          if (!valid() || !this.allowed(id)) return
          if (!(e instanceof MediaFailure || e instanceof ContextOverflow)) throw e
          if (!visuals.some((v) => v.frames.length)) break
          this.log('本轮画面未能交给模型，改用文字接话。')
          visuals = visuals.map(withoutFrames)
        }
      }
      this.log('未生成可用的媒体回复，改用简短提示。')
      return { action: 'reply' as const, text: mediaFeedback(visuals) }
    }
    void generate()
      .then((result) =>
        this.queue(async () => {
          if (!valid() || !this.allowed(id)) return
          try {
            await this.save()
            if (!valid() || !this.allowed(id)) return
            if (!result) return
            if (result.action !== 'reply' || sensitive(result.text)) {
              this.logNoReply(result.action === 'human' ? restrictedAction(s.role) : 'skip')
              return
            }
            await this.deliver(id, b, result.text, valid)
          } finally {
            if (this.batches.get(id) === b) this.batches.delete(id)
          }
        }),
      )
      .catch((e) => {
        if (
          valid() &&
          (e instanceof ContextOverflow || e instanceof SummaryFailure || e instanceof MediaChanged)
        ) {
          this.batches.delete(id)
          this.log(e.message)
          void this.save().catch(() => {})
          return
        }
        if (epoch === this.epoch && !ctrl.signal.aborted && this.alive) this.fail(e)
      })
  }
  private async deliver(id: string, { anchor, media }: Batch, body: string, current: () => boolean) {
    const s = this.state
    const valid = () =>
      current() && this.active && s.friends.some((f) => f.id === id && f.enabled && f.until <= this.clock())
    await this.models.check(s.settings)
    const session = await this.browser.hasSession()
    if (!valid()) return
    if (!session) return this.awaitLogin('login')
    const prepare = async () => {
      if (!valid()) return
      this.submitting = id
      s.pending[id] = digest(id, anchor)
      try {
        await this.save()
      } catch (e) {
        delete s.pending[id]
        throw e
      }
    }
    try {
      const prefix = s.disclosed.includes(id) ? '' : firstReplyPrefix(s.settings)
      const text = formatReply(prefix, body)
      let ok: string | false
      try {
        ok = await this.browser.send(id, s.account, anchor, text, valid, prepare, media)
      } catch (e) {
        if (e instanceof SendUnconfirmed || (s.pending[id] && !(e instanceof Notice))) {
          s.pending[id] ??= digest(id, anchor)
          this.submitting = undefined
          this.listening.delete(id)
          const detail = e instanceof SendUnconfirmed ? e.message : '提交后未能确认发送结果'
          this.log(detail + '。已暂停该好友，请在「指定好友」核对，不会重发。')
          if (this.active && !this.hasEnabledFriend()) {
            this.cancelWork()
            s.autoReply = false
            this.status('ready', '后台已连接，暂无可回复的好友。请在「指定好友」核对发送结果。')
            await this.browser.release()
          }
          return
        }
        delete s.pending[id]
        if (e instanceof Notice && !(e instanceof SendSkipped || e instanceof ChatLoading))
          throw new Notice('发送前核对失败，本轮未发送。' + e.message)
        const detail = e instanceof Notice ? e.message : '浏览器操作失败'
        this.log('发送前' + detail + '，本轮未发送。')
        return
      }
      delete s.pending[id]
      if (ok) {
        const key = digest(s.account, id, ok)
        this.markSeen([key])
        if (prefix) s.disclosed.push(id)
        this.today().sent++
        this.log('已在原会话确认回复。')
        if (current()) this.memory.append(s.account, id, [{ key, who: '我', text: body }])
      } else this.log('会话或状态发生变化，已取消旧回复。')
    } finally {
      this.submitting = undefined
      await this.save()
    }
  }
  private fail(e: unknown) {
    this.cancelWork()
    this.state.autoReply = false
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
            if (epoch === this.epoch && session === false) await this.waitForWindowLogin()
            return
          }
          const complete = await this.browser.loginComplete()
          if (epoch !== this.epoch) return
          if (complete && this.loginSeen) this.status('manual', '已检测到登录，窗口将保持打开。')
          this.loginSeen = complete
        } else if (this.phase === 'unconfirmed' || this.phase === 'restoring') {
          const elapsed = this.clock() - this.checkSince
          if (elapsed > 180000) {
            this.state.autoReply = false
            await this.save()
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
            if (epoch !== this.epoch) return
            await this.identify(true)
          }
          for (const f of this.state.friends) {
            if (epoch !== this.epoch) return
            if (!this.allowed(f.id)) {
              this.listening.delete(f.id)
              continue
            }
            let rows: Bubble[]
            try {
              rows = await this.browser.read(f.id, f.until > 0 || !this.listening.has(f.id))
            } catch (e) {
              if (epoch !== this.epoch) return
              if (!(e instanceof ChatLoading)) throw e
              if (!this.allowed(f.id)) continue
              // Retry this same page on the next poll. Do not move the cursor,
              // deliver an old batch or let this chat block other friends.
              this.cancel(f.id)
              this.listening.delete(f.id)
              if (!this.waiting.has(f.id)) {
                this.waiting.add(f.id)
                this.log(e.message + '，正在自动重试。可在「指定好友」查看。')
              }
              continue
            }
            if (epoch !== this.epoch) return
            if (this.waiting.delete(f.id)) this.log('单聊已核对，已恢复监听，不补发旧消息。')
            await this.observe(f, rows)
            const b = this.batches.get(f.id)
            if (b && !b.controller && b.due <= this.clock() && this.allowed(f.id)) this.generate(f.id, b)
          }
          if (epoch === this.epoch) this.retries = 0
        }
      } catch (e) {
        if (epoch !== this.epoch) return
        if (this.active && !(e instanceof Notice) && this.retries < 3) {
          this.cancelWork()
          this.active = true
          this.reconnectAt = this.clock() + [5000, 15000, 60000][this.retries++]!
          this.status('starting', '连接中断，稍后重新连接…')
        } else this.fail(e)
      }
    })
  }
}
