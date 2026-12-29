import {
  AccountUnavailable,
  groupSignature,
  type GroupTarget,
  type GroupReceipt,
  DraftPresent,
  FriendUnavailable,
  LoginRequired,
  possibleOutgoing,
  quoteKey,
  replyText,
  SendSkipped,
  SendUnconfirmed,
  type Bubble,
  type Channel,
} from './browser.js'
import { cleanBrowserChoice, resolveBrowser } from './browser-choice.js'
import { ReplyFailure, replyWithMemory, type Generated } from './context.js'
import { SummaryFailure } from './compaction.js'
import { AwaitingReceipt, ChatLoading } from './im.js'
import {
  isClip,
  MediaChanged,
  MediaFailure,
  mediaFeedback,
  mediaLabels,
  describeMedia,
  withoutFrames,
  type MediaRef,
  type MediaPart,
} from './media.js'
import { videoInfo } from './video.js'
import { ChatMemory, type MemoryLine } from './memory.js'
import {
  ContextOverflow,
  type FeedDecision,
  type Line,
  type Models,
  restrictedAction,
  sensitive,
  type Usage,
} from './model.js'
import { RunLogStore, type RunLogCategory, type RunLogLevel } from './runlog.js'
import { day, digest, freshStats, initial, Notice, reason, type State } from './state.js'
import {
  assistantLabel,
  isGroup,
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
  type StatsRange,
  type StatsSummary,
  type View,
  states,
  feedWindow,
  feedShareChoices,
  validFeedSchedules,
  type FeedAction,
  type FeedActionResult,
  type FeedRecent,
} from './shared.js'

type GroupSource = { row: Bubble; key: string; signature: string }
type GroupMentionTarget = { uid: string; label: string }
type GroupEntry = GroupSource & {
  line: MemoryLine
  direct: boolean
  sources?: GroupSource[]
  covered?: string
}
type Batch = {
  group?: {
    direct: boolean
    candidates: GroupEntry[]
    knownOutgoing: string[]
    mentionCandidates: GroupMentionTarget[]
    selfUid?: string
  }
  target?: GroupTarget
  firstKey: string
  keys: string[]
  input: string
  started: number
  due: number
  anchor: string
  media: { ref: MediaRef; key: string }[]
  quotes: string[]
  controller?: AbortController
}
const minute = 60000
const statsBucketMs = 5 * minute
const restoreGrace = 6000
const receiptGrace = 15000
const retryDelay = (attempt: number) => [5000, 15000, 60000][attempt] ?? 180000
const scheduleLateness = 5 * minute
const scheduleReceiptWindow = 2 * minute
type PendingReply = Exclude<State['pending'][string], string>
type ScheduledTask = State['scheduled'][number]
type FeedOpResult = { status: 'success' | 'skipped' | 'failed'; note?: string }
const feedMemoryId = '__douyin_roam_feed__'
const optOut = /别再?自动回|不要自动回|停止自动回|别回了|别再发了|别用AI回/i

function feedErrorDetails(error: unknown): Record<string, string> {
  if (!(error instanceof Error)) return { errorType: typeof error }
  const message = error.message
    .replace(/https?:\/\/[^\s)\]}>,]+/gi, '[链接]')
    .replace(/[A-Za-z]:\\[^\s]+/g, '[本机路径]')
    .slice(0, 240)
  return { errorType: error.name.slice(0, 80), error: message }
}

function incoming(row: Bubble, member?: (sender: string) => string) {
  const { text, quote, media } = row
  const label =
    media?.kind === 'sticker' && media.name ? '表情「' + media.name + '」' : media && mediaLabels[media.kind]
  if (!quote) return label ? '【' + label + '】' : text
  if (quote === 'unavailable') return '【引用内容不可见】' + text
  const author = quote.side === 'in' ? (member && quote.sender ? member(quote.sender) : '好友') : '本账号'
  if (media) return '【引用' + author + (media.kind === 'share' ? '' : '的') + label + '】' + text
  if (!quote.text || sensitive(quote.text) || quote.text.length > 1500) return '【引用内容不可见】' + text
  const combined =
    '【引用' +
    author +
    '的文字】' +
    JSON.stringify(quote.text) +
    (member ? '\n【群内新消息】' : '\n【好友新消息】') +
    text
  return combined.length <= 3000 ? combined : '【引用内容过长】' + text
}

function memberLabel(account: string, id: string, uid: string) {
  return `群友${digest(account, id, uid).slice(0, 8)}` as const
}
function sentText(account: string, id: string, body: string, sender?: string, mentions: string[] = []) {
  const targets = [...new Set(mentions)].filter((uid) => /^[1-9]\d{0,19}$/.test(uid) && uid !== sender)
  const reply = sender ? '【回复' + memberLabel(account, id, sender) + '】' : ''
  const mentioned = targets.length
    ? '【@' + targets.map((uid) => memberLabel(account, id, uid)).join('、') + '】'
    : ''
  return reply + mentioned + body
}
function matchesPendingReply(account: string, id: string, sent: Bubble, pending: PendingReply) {
  const mentions = pending.mentions ?? []
  const actualMentions = sent.group?.mentionedUsers
  if (
    mentions.length &&
    (!isGroup(id) ||
      actualMentions === undefined ||
      mentions.some((uid) => !actualMentions.includes(uid)))
  )
    return false
  if (
    digest(account, id, sent.text) === pending.reply ||
    digest(account, id, replyText(sent.text)) === pending.reply
  )
    return true
  if (!isGroup(id) || !mentions.length || sent.group?.mentionedUsers === undefined) return false
  const value = replyText(sent.text)
  const cuts = [0]
  for (const match of value.matchAll(/\s+/g)) cuts.push((match.index ?? 0) + match[0].length)
  for (const cut of cuts) {
    const prefix = value.slice(0, cut)
    if ((prefix.match(/@/g)?.length ?? 0) < mentions.length) continue
    if (digest(account, id, replyText(value.slice(cut))) === pending.reply) return true
  }
  return false
}
function groupLine(account: string, id: string, row: Bubble, key: string): GroupEntry {
  const member = (uid: string) => memberLabel(account, id, uid)
  const group = row.group!
  const { sender, mention } = group
  const time = row.time ? new Date(row.time).toISOString().slice(5, 19).replace('T', ' ') + ' UTC' : ''
  const who: MemoryLine['who'] =
    row.side === 'out' ? '本账号手动发送' : `${member(sender)}${time ? ' · ' + time : ''}`
  const targets =
    mention === 'all'
      ? ['所有人']
      : (group.mentionedUsers ?? []).map((uid) =>
          uid === (group.selfUid ?? account) ? '本账号' : member(uid),
        )
  const content = incoming(row, member)
  const line = { key, who, text: `${targets.length ? '【提及' + targets.join('、') + '】' : ''}${content}` }
  return {
    row,
    key,
    signature: groupSignature(row),
    line,
    direct: mention === 'me' || !!(row.quote && row.quote !== 'unavailable' && row.quote.side === 'out'),
  }
}

function groupMentionCandidates(account: string, id: string, rows: Bubble[], focus: GroupEntry[]) {
  const result: GroupMentionTarget[] = []
  const seen = new Set<string>()
  const self = new Set([
    account,
    ...rows
      .map((row) => row.group?.selfUid)
      .filter((uid): uid is string => !!uid),
    ...rows
      .filter((row) => row.side === 'out')
      .map((row) => row.group?.sender)
      .filter(Boolean),
  ])
  const add = (uid: string) => {
    if (!/^[1-9]\d{0,19}$/.test(uid) || self.has(uid) || seen.has(uid) || result.length >= 40) return
    seen.add(uid)
    result.push({ uid, label: memberLabel(account, id, uid) })
  }
  for (const entry of focus) {
    add(entry.row.group!.sender)
    for (const uid of entry.row.group?.mentionedUsers ?? []) add(uid)
  }
  return result
}

// Only link consecutive media from this speaker. A quote, even one we cannot
// resolve, is an explicit reference and must never fall back to a nearby card.
function linkGroupMedia(
  rows: Bubble[],
  entries: GroupEntry[],
  key: (row: Bubble) => string,
  now: number,
  previous: Record<string, number> = {},
) {
  const eligible = new Map(entries.map((e) => [e.row.id, e]))
  const recent: Record<string, number> = {}
  const runs = new Map<string, { pending: boolean; sources: (GroupSource & { at: number })[] }>()
  for (const row of rows) {
    if (!row.group || row.side !== 'in') continue
    const { sender } = row.group
    const entry = eligible.get(row.id)
    let run = runs.get(sender)
    if (row.media && !row.ignored && !row.quote && !entry?.direct && row.group.mention !== 'other') {
      const signature = entry?.signature ?? groupSignature(row)
      const at = row.time || previous[signature] || now
      if (!entry && previous[signature] === undefined) {
        runs.delete(sender)
        continue
      }
      if (now - at <= minute) recent[signature] = at
      // A new burst must not pick up previously skipped cards or stale catch-up
      // messages. All pending cards in one burst share the same ordered array.
      if (!run || run.pending !== !!entry || at - run.sources[0]!.at > minute) {
        run = { pending: !!entry, sources: [] }
        runs.set(sender, run)
      }
      run.sources.push({ row, key: entry?.key ?? key(row), signature, at })
      if (entry) entry.sources = run.sources
      continue
    }
    runs.delete(sender)
    if (!entry) continue
    if (row.quote) {
      const original = row.quote !== 'unavailable' && eligible.get(row.quote.original)
      if (original && !original.direct && original.row.media && original.row.group?.sender === sender)
        entry.covered = original.key
      continue
    }
    if (row.media || !run) continue
    // Outside the pending batch, only reopen media for an actual follow-up.
    if (
      !run.pending &&
      !/这个|这条|这张|这段|这些|刚才|上面|前面|总结|看看|视频|作品|表情|动图|图片|语音|听听/.test(row.text)
    )
      continue
    // Compare message times, not the time spent loading a player or waiting
    // for the model. Keep a verified link while the question is still pending.
    const sources = run.sources.filter((s) => Math.abs((row.time || now) - s.at) <= minute)
    if (sources.length) {
      entry.sources = sources
      for (const source of sources) recent[source.signature] = source.at
    }
  }
  return recent
}

function selectGroupTarget(b: Batch, entry: GroupEntry) {
  const { row, line } = entry
  const sources = entry.sources ?? (row.media ? [entry] : [])
  const related = sources.filter((s) => s.row.id !== row.id)
  b.anchor = row.id
  b.input = JSON.stringify({
    发言人: line.who,
    内容: line.text,
    ...(related.length && { 同一发言人连发的媒体: sources.map((s) => incoming(s.row)) }),
  })
  b.target = {
    sender: row.group!.sender,
    signature: entry.signature,
    knownOutgoing: b.group!.knownOutgoing,
    ...(related.length && {
      related: related.map((s) => ({ id: s.row.id, signature: s.signature })),
    }),
  }
  b.media = sources.map((s) => ({ ref: s.row.media!, key: s.key }))
  if (b.group!.direct) {
    b.keys.push(...related.map((s) => s.key))
    if (entry.covered) b.keys.push(entry.covered)
  }
  const quote = quoteKey(row)
  b.quotes = quote ? [quote] : []
}

export class Roam {
  private phase: Phase = 'stopped'
  private note = '后台浏览器未运行'
  private checked = 0
  private logs: View['logs'] = []
  private listening = new Set<string>()
  private waiting = new Map<string, 'loading' | 'draft'>()
  private retrying = new Map<string, { at: number; attempts: number }>()
  private loadingSince = new Map<string, number>()
  private reopened = new WeakSet<PendingReply>()
  private late = new Map<string, PendingReply>()
  private submitting?: string
  private batches = new Map<string, Batch>()
  private writes = Promise.resolve()
  private jobs = Promise.resolve()
  private epoch = 0
  private alive = true
  private active = false
  private feedActive = false
  private retries = 0
  private reconnectAt = 0
  private lastPoll = 0
  private checkSince = 0
  private loginSeen = false
  private sessionBrowser?: BrowserChoice
  private activeBrowser?: BrowserKind
  private preview?: AbortController
  private feedController?: AbortController
  private feedRetryAt = 0
  constructor(
    private state: State,
    private persist: (s: State) => Promise<void>,
    private browser: Channel,
    private models: Models,
    private clock = Date.now,
    private memory = ChatMemory.local(state.memoryId),
    private runLog?: RunLogStore,
  ) {}
  private today() {
    if (this.state.stats.day !== day(this.clock())) this.state.stats = freshStats(this.clock())
    return this.state.stats
  }
  private feedWindow() {
    return feedWindow(this.state.settings.feedWindows, this.clock())
  }
  private feedConfigured() {
    return validFeedSchedules(this.state.settings.feedWindows).length > 0
  }
  private feedCanRun() {
    const window = this.feedWindow()
    return !!window && this.state.feed.pausedWindow !== window.key
  }
  private feedView(): View['feed'] {
    const window = this.feedWindow()
    return {
      configured: this.feedConfigured(),
      inWindow: !!window,
      running: this.feedActive && !!window && this.state.feed.pausedWindow !== window.key,
      paused: !!window && this.state.feed.pausedWindow === window.key,
      ...(window && { window: window.key }),
      sessionStartedAt: this.state.feed.sessionStartedAt,
      sessionCount: this.state.feed.sessionCount,
      limit: this.state.settings.feedMaxVideos,
      recent: this.state.feed.recent.slice(0, 20),
      ...(this.state.feed.lastError && { lastError: this.state.feed.lastError }),
    }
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
        s.autoReply && ['manual', 'manualLogin', 'restoring', 'unconfirmed'].includes(this.phase),
      account: s.accountName,
      revision: s.revision,
      settings: s.settings,
      friends: s.friends,
      groups: s.groups.map(({ muted: _muted, ...group }) => group),
      stats: this.today(),
      checked: this.checked,
      logs: this.logs,
      uncertain: Object.keys(s.pending).filter((id) => id !== this.submitting),
      waiting: [...this.waiting.keys()].filter((id) => this.waiting.get(id) === 'loading'),
      retrying: [...this.retrying].filter(([, r]) => r.at > 0).map(([id]) => id),
      withDraft: [...this.waiting.keys()].filter((id) => this.waiting.get(id) === 'draft'),
      feed: this.feedView(),
    })
  }
  statistics(range: StatsRange): StatsSummary {
    const now = this.clock()
    const duration =
      range === '7d' ? 7 * 24 * 60 * minute : range === '3d' ? 3 * 24 * 60 * minute : 24 * 60 * minute
    const from = now - duration
    const totals: StatsSummary = {
      received: 0,
      sent: 0,
      calls: 0,
      tokens: 0,
      feed: { videos: 0, likes: 0, favorites: 0, comments: 0, shares: 0, failures: 0 },
    }
    for (const bucket of this.state.statsBuckets ?? []) {
      if (bucket.at + statsBucketMs <= from || bucket.at > now) continue
      totals.received += bucket.received
      totals.sent += bucket.sent
      totals.calls += bucket.calls
      totals.tokens += bucket.tokens
    }
    const feedFrom = now - duration
    for (const bucket of this.state.feedStatsBuckets ?? []) {
      if (bucket.at + statsBucketMs <= feedFrom || bucket.at > now) continue
      totals.feed.videos += bucket.videos
      totals.feed.likes += bucket.likes
      totals.feed.favorites += bucket.favorites
      totals.feed.comments += bucket.comments
      totals.feed.shares += bucket.shares
      totals.feed.failures += bucket.failures
    }
    return totals
  }
  private recordStat(metric: keyof StatsSummary, count = 1) {
    if (metric === 'feed') return
    if (!Number.isFinite(count) || count <= 0) return
    this.today()[metric] += count
    if (metric === 'received') this.log('收到一条新消息，已计入统计。', 'message', 'debug', {}, false)
    const now = this.clock()
    const at = Math.floor(now / statsBucketMs) * statsBucketMs
    this.state.statsBuckets = (this.state.statsBuckets ?? []).filter(
      (bucket) => bucket.at >= at - 7 * 24 * 60 * minute,
    )
    const buckets = this.state.statsBuckets
    let bucket = buckets.find((item) => item.at === at)
    if (!bucket) {
      bucket = { at, received: 0, sent: 0, calls: 0, tokens: 0 }
      buckets.push(bucket)
    }
    bucket[metric] += count
  }
  private recordFeedStats(actions: FeedActionResult[], videoCount = 1, extraFailures = 0) {
    const now = this.clock()
    const at = Math.floor(now / statsBucketMs) * statsBucketMs
    this.state.feedStatsBuckets = (this.state.feedStatsBuckets ?? []).filter(
      (bucket) => bucket.at >= at - 7 * 24 * 60 * minute,
    )
    let bucket = this.state.feedStatsBuckets.find((item) => item.at === at)
    if (!bucket) {
      bucket = { at, videos: 0, likes: 0, favorites: 0, comments: 0, shares: 0, failures: 0 }
      this.state.feedStatsBuckets.push(bucket)
    }
    bucket.videos += videoCount
    bucket.failures += extraFailures
    for (const action of actions) {
      if (action.status === 'failed') bucket.failures++
      else if (action.status === 'success') {
        if (action.action === 'like') bucket.likes++
        else if (action.action === 'favorite') bucket.favorites++
        else if (action.action === 'comment') bucket.comments++
        else if (action.action === 'share') bucket.shares++
      }
    }
  }
  private log(
    message: string,
    category?: RunLogCategory,
    level?: RunLogLevel,
    details: Record<string, string | number | boolean> = {},
    persistOnly = false,
  ) {
    const at = this.clock()
    const safeMessage = message.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, ' ').slice(0, 1200)
    const resolvedCategory =
      category ??
      (/模型|Token|压缩|画面.*交给模型/.test(safeMessage)
        ? 'model'
        : /发送|回复|回执/.test(safeMessage)
          ? 'send'
          : /消息|来信|单聊|群聊|表情|语音|视频|引用/.test(safeMessage)
            ? 'message'
            : /浏览器|登录|连接|会话|窗口/.test(safeMessage)
              ? 'browser'
              : 'runtime')
    const resolvedLevel = level ?? (/失败|错误|异常|未能|无法/.test(safeMessage) ? 'warn' : 'info')
    this.runLog?.append({
      at,
      level: resolvedLevel,
      category: resolvedCategory,
      message: safeMessage,
      details: { phase: this.phase, revision: this.state.revision, ...details },
    })
    if (!persistOnly) {
      this.logs.unshift({ at, message: safeMessage })
      this.logs.length = Math.min(this.logs.length, 25)
    }
  }
  private logNoReply(action: 'skip' | 'human') {
    this.log(action === 'human' ? '此消息建议由本人处理。' : '本轮未回复。')
  }
  private status(phase: Phase, note: string) {
    if (phase === 'error') this.resetBrowser()
    const previous = this.phase
    this.phase = phase
    this.note = note
    if (previous !== phase)
      this.log(
        `运行状态从「${states[previous]}」切换为「${states[phase]}」。${note}`,
        'state',
        phase === 'error' ? 'error' : 'info',
        { from: previous, to: phase },
        true,
      )
  }
  private save() {
    const copy = structuredClone(this.state)
    const write = this.writes.then(() => this.persist(copy))
    this.writes = write.catch(() => {
      this.fail(new Notice('保存本地状态失败，已暂停。'))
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
  private historyOnly(id: string) {
    const position = this.state.positions[id]
    if (position) {
      position.catchUp = false
      delete position.unanswered
      delete position.recentMedia
    }
  }
  private cancelScheduled(id?: string, note = '自动回复已暂停') {
    let count = 0
    for (const task of this.state.scheduled) {
      if (task.status !== 'scheduled' || (id && task.conversation !== id)) continue
      task.status = 'cancelled'
      task.note = note
      count++
    }
    if (count)
      this.log(`已取消 ${count} 个尚未执行的定时任务。`, 'send', 'info', {
        count,
        ...(id && { conversation: id }),
      })
  }
  private cancelDueSchedules(id: string, note: string) {
    let count = 0
    for (const task of this.state.scheduled) {
      if (task.conversation !== id || task.status !== 'scheduled' || task.at > this.clock()) continue
      task.status = 'cancelled'
      task.note = note
      count++
    }
    if (count)
      this.log(`会话暂停期间有 ${count} 个定时任务到点，已跳过。`, 'send', 'info', {
        count,
        conversation: id,
      })
    return count > 0
  }
  private feedUsage: Usage = (metric, count) => {
    this.recordStat(metric, count)
    this.log('模型用量已计入统计。', 'model', 'debug', { metric, count }, true)
  }
  private feedSeen(id: string) {
    return this.state.feed.seen.some((item) => item.id === id)
  }
  private trimFeedSeen() {
    const cutoff = this.clock() - this.state.settings.feedDedupDays * 24 * 60 * minute
    this.state.feed.seen = this.state.feed.seen.filter((item) => item.at >= cutoff)
  }
  private async compactFeed(signal: AbortSignal) {
    const memory = this.memory.context(this.state.account, feedMemoryId, 1000000)
    const capacity = await this.models.contextWindow(this.state.settings, signal)
    const window = capacity && Number.isSafeInteger(capacity) && capacity > 0 ? capacity : 8192
    const budget = Math.floor(window * 0.62)
    const tokens = memory.tokens + (memory.summary ? Math.ceil(memory.summary.length / 2) : 0)
    if (tokens < budget * 0.7) return memory
    if (!memory.lines.length) return memory
    const target = Math.max(600, Math.floor(budget * 0.4))
    let used = 0
    const prefix: Line[] = []
    for (const line of memory.lines) {
      const cost = Math.ceil(JSON.stringify(line.line).length / 2) + 1
      if (prefix.length && used + cost > Math.max(600, tokens - budget * 0.35)) break
      prefix.push(line.line)
      used += cost
      if (used >= target) break
    }
    if (!prefix.length) throw new SummaryFailure('刷流上下文接近上限，DSH 尚未完成压缩，已暂停自动刷流。')
    const summary = await this.models.summarize(
      this.state.settings,
      prefix,
      signal,
      this.feedUsage,
      memory.summary,
      false,
    )
    if (!summary || sensitive(summary)) throw new SummaryFailure('刷流上下文压缩结果无效，已暂停自动刷流。')
    this.memory.saveSummary(this.state.account, feedMemoryId, memory.lines[prefix.length - 1]!.seq, summary)
    return this.memory.context(this.state.account, feedMemoryId, 1000000)
  }
  private async processFeedItem(signal: AbortSignal, expectedEpoch: number) {
    const item = await this.browser.feedRead(signal, true)
    if (expectedEpoch !== this.epoch || signal.aborted || !this.feedActive) return
    if (item.advertisement || item.livestream) {
      const skippedKind = item.advertisement ? '广告' : '直播'
      this.log(`推荐流识别到${skippedKind}，未交给模型，直接跳过。`, 'feed', 'info', {
        work: digest(item.id).slice(0, 16),
      })
      this.state.feed.seen.push({ id: item.id, at: this.clock() })
      this.state.feed.sessionCount++
      this.state.feed.recent.unshift({
        id: item.id,
        at: this.clock(),
        summary: skippedKind + '，已跳过',
        actions: [],
        status: 'processed',
      })
      this.state.feed.recent.length = Math.min(this.state.feed.recent.length, 100)
      this.recordFeedStats([], 1)
      await this.save()
      if (
        this.state.settings.feedMaxVideos &&
        this.state.feed.sessionCount >= this.state.settings.feedMaxVideos
      ) {
        this.state.feed.pausedWindow = this.state.feed.window
        this.feedActive = false
        return
      }
      await this.browser.feedNext(signal)
      return
    }
    if (!item.video) throw new MediaChanged()
    this.trimFeedSeen()
    if (this.feedSeen(item.id)) {
      this.log(
        '推荐流作品已在去重期内处理，已跳过。',
        'feed',
        'debug',
        { work: digest(item.id).slice(0, 16) },
        true,
      )
      await this.browser.feedNext(signal)
      return
    }
    const context = await this.compactFeed(signal)
    if (expectedEpoch !== this.epoch || signal.aborted || !this.feedActive) return
    const candidateList = feedShareChoices(this.targets())
    const shareCandidates = candidateList.map(({ id, name }) => ({
      id,
      name: `${isGroup(id) ? '群聊' : '好友'}「${name}」`,
    }))
    const input = JSON.stringify({
      作品ID: digest(item.id).slice(0, 16),
      文案: item.video.video.caption ?? item.title,
      抖音AI总结: item.video.video.aiSummary,
      互动数据: item.video.video.stats,
      字幕: item.video.video.subtitles,
      弹幕: item.video.video.danmaku,
      评论: item.video.video.comments,
      时长秒: item.video.video.duration,
      抽帧情况: item.video.video.sampling,
      作品资料是否不足: !item.video.video.aiSummary && !item.title && !item.video.frames.length,
    })
    this.log(
      '开始分析推荐流作品。',
      'model',
      'debug',
      {
        work: digest(item.id).slice(0, 16),
        mediaCount: item.video.frames.length,
      },
      true,
    )
    const feedContext: Line[] = [
      ...(context.summary ? [{ who: '刷流' as const, text: '早期刷流记录摘要：' + context.summary }] : []),
      ...context.lines.map((entry) => entry.line),
    ]
    let decision: FeedDecision
    try {
      decision = await this.models.feed(this.state.settings, feedContext, input, signal, this.feedUsage, {
        visual: item.video,
        candidates: shareCandidates,
        maxTokens: 1024,
      })
    } catch (error) {
      if (!(error instanceof MediaFailure)) {
        const note = error instanceof Error ? error.message.slice(0, 200) : '模型调用失败'
        this.state.feed.recent.unshift({
          id: item.id,
          at: this.clock(),
          summary: '模型未能完成判断',
          actions: [],
          status: 'failed',
        })
        this.state.feed.recent.length = Math.min(this.state.feed.recent.length, 100)
        this.state.feed.lastError = note
        this.recordFeedStats([], 0, 1)
        this.memory.append(this.state.account, feedMemoryId, [
          { key: digest('feed-work', this.state.account, item.id), who: '刷流', text: '作品处理失败：' + note },
        ])
        await this.save()
        throw error
      }
      this.log('当前模型未能接收推荐流画面，改用作品文字资料判断。', 'feed', 'warn')
      decision = await this.models.feed(this.state.settings, feedContext, input, signal, this.feedUsage, {
        visual: withoutFrames(item.video),
        candidates: shareCandidates,
        maxTokens: 1024,
      })
    }
    if (expectedEpoch !== this.epoch || signal.aborted || !this.feedActive) return
    const actions: FeedActionResult[] = []
    const runAction = async (
      action: FeedAction,
      payload: { comment?: string; target?: string } = {},
    ): Promise<FeedOpResult> => {
      try {
        const result = await this.browser.feedAction(action, payload, signal)
        actions.push({
          action,
          ...result,
          ...(payload.target && { target: digest(payload.target).slice(0, 16) }),
        })
        return result
      } catch (error) {
        signal.throwIfAborted()
        const result = {
          status: 'failed' as const,
          note: error instanceof Error ? error.message.slice(0, 200) : '操作失败',
        }
        actions.push({ action, ...result })
        return result
      }
    }
    if (decision.like && this.state.settings.feedLike) await runAction('like')
    else
      actions.push({
        action: 'like',
        status: 'skipped',
        note: this.state.settings.feedLike ? '模型未选择点赞' : '点赞权限已关闭',
      })
    if (decision.favorite && this.state.settings.feedFavorite) await runAction('favorite')
    else
      actions.push({
        action: 'favorite',
        status: 'skipped',
        note: this.state.settings.feedFavorite ? '模型未选择收藏' : '收藏权限已关闭',
      })
    if (decision.comment && this.state.settings.feedComment)
      await runAction('comment', { comment: decision.comment })
    else
      actions.push({
        action: 'comment',
        status: 'skipped',
        note: this.state.settings.feedComment ? '模型未生成评论' : '评论权限默认关闭',
      })
    if (candidateList.length && decision.shareTargets.length) {
      for (const index of decision.shareTargets) {
        const target = candidateList[index - 1]
        if (!target || !this.targets().some((entry) => entry.id === target.id)) {
          actions.push({ action: 'share', status: 'failed', note: '分享目标已移除' })
          continue
        }
        const result = await runAction('share', { target: target.name })
        if (result.status === 'success')
          this.memory.append(this.state.account, target.id, [
            {
              key: digest('feed-share', this.state.account, item.id, target.id),
              who: '本账号手动发送',
              text: `分享了一个抖音视频：${decision.summary}`,
            },
          ])
      }
    } else
      actions.push({
        action: 'share',
        status: 'skipped',
        note: candidateList.length ? '模型未选择分享对象' : '没有会话允许接收刷流分享',
      })
    const at = this.clock()
    this.state.feed.seen.push({ id: item.id, at })
    this.state.feed.sessionCount++
    const record: FeedRecent = {
      id: item.id,
      at,
      summary: decision.summary,
      actions,
      status: 'processed',
    }
    this.recordFeedStats(actions)
    this.state.feed.recent.unshift(record)
    this.state.feed.recent.length = Math.min(this.state.feed.recent.length, 100)
    this.state.feed.lastError = undefined
    this.memory.append(this.state.account, feedMemoryId, [
      {
        key: digest('feed-work', this.state.account, item.id),
        who: '刷流',
        text: JSON.stringify({
          作品: item.video.video.caption ?? item.title,
          总结: decision.summary,
          动作: actions,
        }),
      },
    ])
    this.log('推荐流作品已完成处理。', 'feed', 'info', {
      work: digest(item.id).slice(0, 16),
      actions: actions.filter((action) => action.status === 'success').length,
      failures: actions.filter((action) => action.status === 'failed').length,
    })
    await this.save()
    if (
      this.state.settings.feedMaxVideos &&
      this.state.feed.sessionCount >= this.state.settings.feedMaxVideos
    ) {
      this.state.feed.pausedWindow = this.state.feed.window
      this.feedActive = false
      this.log('已达到本时间窗的视频数量上限，刷流已停止。', 'feed', 'info')
      await this.save()
      await this.browser.closeFeedTab?.()
      return
    }
    if (!this.feedCanRun()) {
      this.feedActive = false
      await this.save()
      return
    }
    await this.browser.feedNext(signal)
  }
  private beginFeedWindow() {
    const window = this.feedWindow()
    if (!window || !this.feedCanRun()) {
      this.feedActive = false
      return
    }
    if (this.state.feed.window !== window.key) {
      this.state.feed.window = window.key
      this.state.feed.sessionStartedAt = this.clock()
      this.state.feed.sessionCount = 0
      this.state.feed.pausedWindow = undefined
      this.state.feed.lastError = undefined
      this.log('进入自动刷流时间窗，开始处理推荐视频。', 'feed', 'info', {
        window: window.key,
        start: window.start,
        end: window.end,
      })
    }
    this.feedActive = true
  }
  private async runFeed() {
    if (this.clock() < this.feedRetryAt) return
    this.beginFeedWindow()
    if (!this.feedActive || !this.feedCanRun()) return
    const epoch = this.epoch
    const controller = new AbortController()
    this.feedController = controller
    try {
      await this.processFeedItem(controller.signal, epoch)
    } catch (error) {
      if (epoch !== this.epoch || controller.signal.aborted) return
      if (error instanceof LoginRequired) {
        this.feedActive = false
        this.feedRetryAt = this.clock() + 30000
        this.state.feed.lastError =
          error.kind === 'verify'
            ? '推荐流页面需要验证，已暂停刷流，30 秒后自动复查。聊天回复不受影响。'
            : '推荐流登录状态暂未确认，已暂停刷流，30 秒后自动复查。聊天回复不受影响。'
        this.log(this.state.feed.lastError, 'feed', 'warn', { cause: error.kind })
        await this.save()
        return
      }
      if (error instanceof ChatLoading) {
        this.feedActive = false
        this.feedRetryAt = this.clock() + 30000
        this.state.feed.lastError = '推荐流页面暂时无法读取，已暂停刷流，30 秒后自动复查。聊天回复不受影响。'
        this.log(this.state.feed.lastError, 'feed', 'warn', { failure: error.message })
        await this.save()
        // A stale page shell can remain unusable across the scheduled retry.
        // Recreate only the dedicated feed tab and leave chat pages/session alive.
        await this.browser.closeFeedTab?.().catch(() => {})
        return
      }
      if (error instanceof SummaryFailure) {
        this.feedActive = false
        this.state.feed.lastError = error.message.slice(0, 240)
        await this.save()
        return
      }
      this.state.feed.lastError = error instanceof Notice ? error.message.slice(0, 240) : '推荐流处理失败'
      this.log(this.state.feed.lastError + '，将继续复查。', 'feed', 'warn', feedErrorDetails(error))
      await this.save()
      if (this.feedActive && this.feedCanRun()) {
        try {
          await this.browser.feedNext(controller.signal)
        } catch {
          this.feedActive = false
        }
      }
    } finally {
      if (this.feedController === controller) this.feedController = undefined
    }
  }
  async stopFeed() {
    const window = this.feedWindow()
    if (!window) throw new Notice('当前不在自动刷流时间窗内。')
    this.state.feed.pausedWindow = window.key
    this.feedActive = false
    this.feedController?.abort()
    this.feedController = undefined
    this.feedRetryAt = 0
    await this.browser.closeFeedTab?.()
    this.log('已停止本时间窗的自动刷流，下一时间窗会自动恢复。', 'feed', 'info')
    await this.save()
  }
  async clearFeedMemory() {
    if (!this.state.account) throw new Notice('请先确认要清空刷流记忆的抖音账号。')
    this.feedController?.abort()
    this.feedController = undefined
    this.memory.clear(this.state.account, feedMemoryId)
    this.state.feed = { seen: [], recent: [], sessionCount: 0 }
    this.feedActive = this.feedCanRun()
    this.log('已清空当前账号的刷流上下文和作品去重记录。', 'feed', 'info')
    await this.save()
  }
  private retryFriend(id: string, detail: string) {
    this.cancel(id)
    this.listening.delete(id)
    this.waiting.delete(id)
    this.loadingSince.delete(id)
    const attempts = this.retrying.get(id)?.attempts ?? 0
    this.retrying.set(id, { at: this.clock() + retryDelay(attempts), attempts: attempts + 1 })
    if (!attempts)
      this.log(
        detail +
          (isGroup(id)
            ? '，仅暂停该群并自动复查。可在「指定会话」查看。'
            : '，仅暂停这位好友并自动复查。可在「指定会话」查看。'),
      )
  }
  // Releasing runtime resources (including DSH shutdown) must not change either saved switch.
  private cancelWork() {
    this.epoch++
    this.reconnectAt = 0
    this.active = false
    this.feedActive = false
    for (const id of this.batches.keys()) this.cancel(id)
    this.listening.clear()
    this.waiting.clear()
    this.retrying.clear()
    this.loadingSince.clear()
    this.late.clear()
    this.preview?.abort()
    this.preview = undefined
    this.feedController?.abort()
    this.feedController = undefined
  }
  private allowed(id: string) {
    const f = this.targets().find((f) => f.id === id)
    return (
      this.phase === 'running' &&
      this.state.autoReply &&
      this.active &&
      !!f?.enabled &&
      f.until <= this.clock() &&
      !this.state.pending[id]
    )
  }
  async boot() {
    if (!this.state.roaming || !this.state.account) return
    // Older versions stored only a read cursor. Never infer an unsubmitted
    // reply from that cursor itself, only consider messages that came after it.
    if (this.state.autoReply) for (const p of Object.values(this.state.positions)) p.catchUp ??= true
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
      await this.runLog?.flush()
    }
  }
  async control(op: 'connect' | 'manual' | 'start' | 'pause' | 'stop' | 'logout' | 'prepareUpdate') {
    const login = needsLogin(this.phase, this.state.account)
    const takingOver = this.phase === 'manualLogin' || this.phase === 'manual'
    const preserveFeed = op === 'pause' && this.feedActive && this.feedCanRun()
    if (op === 'pause' || op === 'stop' || (op === 'manual' && !login && !takingOver))
      for (const id of Object.keys(this.state.positions)) this.historyOnly(id)
    if (op === 'pause') {
      this.state.autoReply = false
      this.cancelScheduled(undefined, '用户已关闭自动回复')
      if (!this.active && this.phase !== 'running') {
        if (this.phase === 'ready') this.status('ready', '后台已连接，AI 回复已暂停。')
        return this.save()
      }
    }
    if (takingOver) {
      if (op === 'manual') return
      if (op === 'start') throw new Notice('你正在接管浏览器，请先关闭专用窗口。')
    }
    if (op === 'start') {
      if (!this.state.roaming || !this.state.account) throw new Notice('请先开始抖音漫游。')
      this.state.autoReply = true
    }
    // A click on Restore can arrive just after the poll noticed the window closing.
    if (op === 'connect' && (this.phase === 'restoring' || this.phase === 'running')) return
    const closing = op === 'stop' || op === 'logout' || op === 'prepareUpdate'
    if (closing) this.resetBrowser()
    if (op === 'stop' || op === 'logout') this.state.roaming = false
    if (op === 'connect' && this.state.account && !login) this.state.roaming = true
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
          if (preserveFeed && this.browser.alive()) await this.identify(true)
          else if (!this.browser.alive()) this.status('stopped', '已暂停')
          else this.status('ready', '已暂停，待发内容已取消。')
        } else if (op === 'start') {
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
        if (epoch === this.epoch && (op === 'start' || (op === 'connect' && !login))) {
          this.fail(e)
          return
        }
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
  private targets() {
    return [...this.state.friends, ...this.state.groups]
  }
  private hasTarget() {
    return this.targets().some((f) => f.enabled)
  }
  private waitForWindowLogin() {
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
    if (mode === 'manualLogin') this.waitForWindowLogin()
    else if (mode === 'manual') this.status(mode, '自动操作已停止，你可以检查专用浏览器中的标签页。')
    else {
      this.connected = true
      await this.identify(this.active)
    }
  }
  private async awaitLogin(kind: 'login' | 'verify' | 'unconfirmed') {
    if (this.active) {
      this.cancelWork()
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
      this.fail(new AccountUnavailable('检测到账号变更，等待原账号恢复。'))
      await this.browser.close()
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
    const feedReady = this.feedCanRun()
    if (this.state.autoReply && !this.hasTarget() && !feedReady) {
      this.active = false
      this.feedActive = false
      this.status('ready', '自动回复已开启，正在等待添加可回复的好友或群聊。')
      return
    }
    if ((this.state.autoReply || feedReady) && !this.active) {
      try {
        await this.models.check(this.state.settings)
      } catch (e) {
        if (epoch !== this.epoch) return
        if (this.state.autoReply || feedReady) this.waitForModel(e)
        else this.status('ready', '后台已连接，AI 回复已暂停。')
        return
      }
      if (epoch !== this.epoch) return
      // The switch, settings or friend list may have changed during the check.
      this.feedActive = this.feedCanRun()
      this.active = (this.state.autoReply && this.hasTarget()) || this.feedActive
    }
    this.feedActive = this.feedCanRun()
    this.active = (this.state.autoReply && this.hasTarget()) || this.feedActive
    if (this.active) {
      this.status(
        'running',
        this.state.autoReply && this.feedActive
          ? '自动回复和自动刷流已启用。'
          : this.state.autoReply
            ? '自动回复已启用，仅处理指定好友和群聊。'
            : '自动刷流已启用。',
      )
    } else
      this.status(
        'ready',
        this.feedConfigured() ? '后台已连接，AI 回复和自动刷流均未运行。' : '后台已连接，AI 回复已暂停。',
      )
  }
  private waitForModel(error: unknown) {
    this.cancelWork()
    this.checked = this.clock()
    const note = '未能恢复自动回复，稍后自动复查模型。' + reason(error)
    if (this.note !== note) this.log(note)
    this.status('ready', note)
  }
  async configure(settings: Settings, revision: number) {
    if (this.state.revision !== revision) throw new Notice('配置已更新，请刷新设置再保存。')
    const previousSettings = this.state.settings
    const feedChanged =
      JSON.stringify(settings.feedWindows) !== JSON.stringify(previousSettings.feedWindows) ||
      settings.feedMaxVideos !== previousSettings.feedMaxVideos ||
      settings.feedDedupDays !== previousSettings.feedDedupDays ||
      settings.feedLike !== previousSettings.feedLike ||
      settings.feedFavorite !== previousSettings.feedFavorite ||
      settings.feedComment !== previousSettings.feedComment
    const onlyLogLimitChanged =
      settings.logMaxMb !== previousSettings.logMaxMb &&
      Object.keys(settings).every(
        (key) =>
          key === 'logMaxMb' || settings[key as keyof Settings] === previousSettings[key as keyof Settings],
      )
    if (!onlyLogLimitChanged && (settings.model || settings.provider || settings.workspace))
      await this.models.check(settings)
    if (revision !== this.state.revision) throw new Notice('配置已变更，请刷新。')
    const refresh =
      !onlyLogLimitChanged && (this.phase === 'running' || (this.phase === 'ready' && this.state.autoReply))
    if (refresh) {
      for (const id of Object.keys(this.state.positions)) this.historyOnly(id)
      this.cancelWork()
      this.status('ready', '设置已更改，正在重新核对账号和模型。')
    }
    const epoch = this.epoch
    if (settings.logMaxMb !== previousSettings.logMaxMb) await this.runLog?.setMaxMb(settings.logMaxMb)
    if (feedChanged) {
      this.feedController?.abort()
      this.feedController = undefined
      this.feedActive = false
      await this.browser.closeFeedTab?.()
      this.state.feed.window = undefined
      this.state.feed.pausedWindow = undefined
      this.state.feed.sessionCount = 0
    }
    this.state.settings = settings
    if (feedChanged) {
      this.beginFeedWindow()
      this.active = (this.state.autoReply && this.hasTarget()) || this.feedActive
    }
    this.state.revision++
    await this.save()
    if (refresh)
      await this.queue(async () => {
        if (epoch !== this.epoch || !this.alive || !this.state.autoReply) return
        try {
          await this.browser.release()
          if (epoch === this.epoch) await this.identify(true)
        } catch (e) {
          if (epoch === this.epoch) this.fail(e)
        }
      })
  }
  async openLogs() {
    if (!this.runLog) throw new Notice('日志文件服务尚未启动。')
    return this.runLog.open()
  }
  private friendAccess(revision: number) {
    const epoch = this.epoch
    const available = () =>
      this.alive &&
      this.connected &&
      !!this.state.account &&
      (this.phase === 'ready' || (this.phase === 'running' && this.active))
    if (!available()) throw new Notice('请先在专用浏览器中登录并连接后台，再选择好友或群聊。')
    if (this.state.revision !== revision) throw new Notice('运行状态已变化，请重新选择好友或群聊。')
    return () => this.epoch === epoch && this.state.revision === revision && available()
  }
  async mutuals(revision: number) {
    const valid = this.friendAccess(revision)
    const list = await this.browser.mutuals(this.state.account, valid)
    if (!valid()) throw new Notice('运行状态已变化，请重新读取好友。')
    return list
  }
  async groups(revision: number) {
    const valid = this.friendAccess(revision)
    const list = await this.browser.groups(this.state.account, valid)
    if (!valid()) throw new Notice('运行状态已变化，请重新读取群聊。')
    return list
  }
  async addGroups(ids: string[], revision: number) {
    const valid = this.friendAccess(revision)
    if (!ids.length || new Set(ids).size !== ids.length || ids.some((id) => !isGroup(id)))
      throw new Notice('请重新选择群聊。')
    const list = await this.groups(revision)
    const additions = ids.map((id) => {
      const choice = list.items.find((g) => g.id === id)
      if (!choice) throw new Notice('未能核对全部所选群聊，已取消添加。请刷新列表。')
      return { ...choice, enabled: true, until: 0, shareEnabled: false }
    })
    return this.queue(async () => {
      if (!valid()) throw new Notice('运行状态已变化，已取消添加。')
      await this.identify(true)
      if (!valid()) throw new Notice('账号或运行状态已变化，已取消添加。')
      if (this.state.groups.some((g) => ids.includes(g.id))) throw new Notice('所选群聊已添加，请刷新列表。')
      this.state.groups.push(...additions)
      await this.save()
      if (valid() && !this.active && this.state.autoReply) await this.identify(true)
    })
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
        additions.push({ name, id, enabled: true, until: 0, shareEnabled: false })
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
      if (valid() && !this.active && this.state.autoReply) await this.identify(true)
    })
  }
  async friend(id: string, action: 'resume' | 'forget' | 'remove' | 'resolve' | 'resolveResume') {
    const f = this.targets().find((f) => f.id === id)
    if (!f) throw new Notice(isGroup(id) ? '群聊不存在。' : '好友不存在。')
    if (this.submitting === id && action !== 'forget') throw new Notice('正在发送，请稍后再操作。')
    if (action === 'resume' && (!f.enabled || !f.until || this.state.pending[id]))
      throw new Notice('仅可提前结束本人接管。')
    const resolving = action === 'resolve' || action === 'resolveResume'
    if (resolving && !this.state.pending[id]) throw new Notice('没有待核对的发送。')
    this.cancel(id)
    this.listening.delete(id)
    this.waiting.delete(id)
    this.retrying.delete(id)
    this.loadingSince.delete(id)
    this.late.delete(id)
    this.historyOnly(id)
    if (action === 'forget') this.memory.clear(this.state.account, id)
    if (action === 'forget' || action === 'remove' || action === 'resolve')
      this.cancelScheduled(id, action === 'remove' ? '会话已从指定名单移除' : '会话或记忆已由用户重置')
    if (action === 'forget')
      this.state.scheduled = this.state.scheduled.filter((task) => task.conversation !== id)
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
      delete this.state.pending[id]
      if (isGroup(id)) this.state.groups = this.state.groups.filter((g) => g.id !== id)
      else this.state.friends = this.state.friends.filter((v) => v.id !== id)
    }
    if (action === 'resume') f.until = 0
    if (this.active && !this.hasTarget() && this.phase === 'running') {
      this.cancelWork()
      this.status('ready', '自动回复已开启，正在等待添加可回复的好友或群聊。')
    }
    await this.save()
    await this.queue(() => this.browser.release(id))
  }
  async contactPermission(id: string, permission: 'reply' | 'share', enabled: boolean, revision: number) {
    return this.queue(async () => {
      if (revision !== this.state.revision) throw new Notice('账号或设置已变化，请刷新后重试。')
      const contact = this.targets().find((item) => item.id === id)
      if (!contact) throw new Notice(isGroup(id) ? '群聊不存在。' : '好友不存在。')
      if (permission === 'share') {
        contact.shareEnabled = enabled
        await this.save()
        return
      }
      if (this.submitting === id || this.state.pending[id])
        throw new Notice('正在核对该会话的发送结果，请稍后再修改自动回复权限。')
      if (contact.enabled === enabled) return
      contact.enabled = enabled
      contact.until = 0
      this.cancel(id)
      this.retrying.delete(id)
      this.waiting.delete(id)
      this.loadingSince.delete(id)
      this.historyOnly(id)
      this.listening.delete(id)
      const shouldRun = (this.state.autoReply && this.hasTarget()) || this.feedCanRun()
      this.active = shouldRun
      const resumeReplying = enabled && this.state.autoReply && this.hasTarget() && this.phase === 'ready'
      if (!shouldRun && this.phase === 'running')
        this.status('ready', '当前没有允许自动回复的会话，正在等待添加或重新允许会话。')
      await this.save()
      await this.browser.release(id)
      if (resumeReplying) await this.identify(true)
    })
  }
  async forgetAll() {
    if (!this.state.account) throw new Notice('请先确认要清空记忆的抖音账号。')
    for (const id of this.batches.keys()) this.cancel(id)
    this.memory.clear(this.state.account)
    this.cancelScheduled(undefined, '用户已清空聊天记忆')
    this.state.scheduled = []
    this.state.positions = {}
    this.listening.clear()
    this.retrying.clear()
    this.loadingSince.clear()
    this.late.clear()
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
        if (this.state === state) this.recordStat(metric, n)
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
  private optOut(f: Contact) {
    this.cancel(f.id)
    f.enabled = false
    f.until = 0
    this.log('好友要求停止自动回复，已停用。')
  }
  private finishBatch(id: string, b: Batch) {
    const position = this.state.positions[id]
    if (!position) return
    const remaining = b.group ? position.unanswered?.filter((key) => !b.keys.includes(key)) : undefined
    if (remaining?.length) position.unanswered = remaining
    else delete position.unanswered
  }
  private createSchedule(id: string, b: Batch, plan: { at: string; text: string; ack: string }) {
    if (!b.group) return 'invalid' as const
    const at = Date.parse(plan.at)
    const text = replyText(plan.text)
    const ack = replyText(plan.ack)
    const now = this.clock()
    if (
      !Number.isFinite(at) ||
      at <= now ||
      at - now > 365 * 24 * 60 * minute ||
      !text ||
      !ack ||
      text.length > 300 ||
      ack.length > 300 ||
      sensitive(text) ||
      sensitive(ack)
    )
      return 'invalid' as const
    const taskId = digest('schedule', this.state.account, id, b.firstKey)
    if (this.state.scheduled.some((task) => task.id === taskId)) return 'duplicate' as const
    const task: ScheduledTask = {
      id: taskId,
      account: this.state.account,
      conversation: id,
      source: b.firstKey,
      at,
      text,
      status: 'scheduled',
      createdAt: now,
    }
    this.state.scheduled.push(task)
    this.finishBatch(id, b)
    this.log('已创建一次性定时消息。', 'send', 'info', {
      task: taskId,
      conversation: id,
      scheduledAt: new Date(at).toISOString(),
    })
    return 'created' as const
  }
  private scheduledReceipt(task: ScheduledTask, text: string) {
    const actual = replyText(text)
    return actual === task.text || actual === assistantLabel + task.text
  }
  private confirmSchedule(task: ScheduledTask, messageId: string, sentText = task.text) {
    if (!this.state.scheduled.includes(task)) return
    task.status = 'sent'
    delete task.note
    const key = digest(task.account, task.conversation, messageId)
    if (!this.state.seen.includes(key)) {
      this.markSeen([key])
      this.recordStat('sent')
      this.memory.append(task.account, task.conversation, [{ key, who: '我', text: task.text }])
    }
    if (sentText.startsWith(assistantLabel) && !this.state.disclosed.includes(task.conversation))
      this.state.disclosed.push(task.conversation)
    this.log('定时消息已在原会话确认发送。', 'send', 'info', {
      task: task.id,
      conversation: task.conversation,
    })
  }
  private async reconcileSchedule(f: Contact, rows: Bubble[]) {
    const task = this.state.scheduled.find((entry) => entry.conversation === f.id && entry.status === 'sending')
    if (!task) return
    if (task.account !== this.state.account) {
      task.status = 'cancelled'
      task.note = '当前登录账号已变化'
      await this.save()
      return
    }
    const index = task.anchor ? rows.findIndex((row) => row.id === task.anchor) : -1
    const sent =
      index < 0
        ? undefined
        : rows.slice(index + 1).find((row) => row.side === 'out' && this.scheduledReceipt(task, row.text))
    if (sent) {
      this.confirmSchedule(task, sent.id, sent.text)
      await this.save()
      return
    }
    if (this.clock() - (task.attemptAt ?? task.createdAt) >= scheduleReceiptWindow) {
      task.status = 'uncertain'
      task.note = '发送后未能在原会话确认回执，已停止重试以避免重复发送'
      this.log('定时消息发送结果无法确认，已停止重试以避免重复发送。', 'send', 'warn', {
        task: task.id,
        conversation: f.id,
      })
      await this.save()
    }
  }
  private async runScheduled(f: Contact, rows: Bubble[]) {
    if (this.batches.has(f.id) || this.state.pending[f.id]) return
    const task = this.state.scheduled
      .filter(
        (entry) =>
          entry.conversation === f.id && entry.status === 'scheduled' && entry.account === this.state.account,
      )
      .sort((a, b) => a.at - b.at)[0]
    if (!task || task.at > this.clock() || (task.retryAt && task.retryAt > this.clock())) return
    if (this.clock() - task.at > scheduleLateness) {
      task.status = 'failed'
      task.note = '插件在指定时间后超过 5 分钟才恢复，已跳过过期消息'
      this.log('定时任务已过期，未补发。', 'send', 'warn', {
        task: task.id,
        conversation: f.id,
      })
      await this.save()
      return
    }
    if (
      !this.active ||
      !this.state.autoReply ||
      this.phase !== 'running' ||
      !f.enabled ||
      f.until > this.clock()
    ) {
      task.status = 'cancelled'
      task.note = '发送时自动回复未启用或会话已暂停'
      this.log('定时任务未发送，因为自动回复或该会话已暂停。', 'send', 'info', {
        task: task.id,
        conversation: f.id,
      })
      await this.save()
      return
    }
    const epoch = this.epoch
    const valid = () =>
      epoch === this.epoch &&
      this.active &&
      this.state.autoReply &&
      this.phase === 'running' &&
      this.state.account === task.account &&
      this.state.scheduled.includes(task) &&
      (task.status === 'scheduled' || task.status === 'sending') &&
      this.targets().some((target) => target.id === f.id && target.enabled && target.until <= this.clock())
    try {
      if (!(await this.browser.hasSession())) return await this.awaitLogin('login')
      if (!valid()) return
      const expected = rows.findLast((row) => !row.ignored)?.id ?? 'empty'
      const prefix = this.state.disclosed.includes(f.id) ? '' : firstReplyPrefix(this.state.settings)
      const text = formatReply(prefix, task.text)
      let prepared = false
      let sent: string | GroupReceipt | false
      try {
        sent = await this.browser.send(f.id, task.account, expected, text, valid, async () => {
          prepared = true
          task.status = 'sending'
          task.attemptAt = this.clock()
          task.anchor = expected
          delete task.retryAt
          await this.save()
        })
      } catch (error) {
        if (error instanceof LoginRequired && !prepared) return await this.awaitLogin(error.kind)
        if (error instanceof AccountUnavailable) {
          if (prepared) {
            task.status = 'uncertain'
            task.note = '提交后账号状态变化，发送结果无法确认'
            await this.save()
          }
          throw error
        }
        if (prepared || error instanceof SendUnconfirmed) {
          task.status = 'uncertain'
          task.note = '提交后未能确认发送结果，已停止重试'
          this.log('定时消息提交后未收到回执，已停止重试以避免重复发送。', 'send', 'warn', {
            task: task.id,
            conversation: f.id,
          })
          await this.save()
          return
        }
        task.retryAt = this.clock() + retryDelay(1)
        task.note = error instanceof Notice ? error.message.slice(0, 240) : '浏览器暂时未能发送'
        this.log('定时消息发送前核对失败，将在稍后重试。', 'send', 'warn', {
          task: task.id,
          conversation: f.id,
          retryAt: task.retryAt,
        })
        await this.save()
        return
      }
      if (typeof sent === 'string') {
        this.confirmSchedule(task, sent, text)
        await this.save()
        return
      }
      if (prepared) {
        task.status = 'uncertain'
        task.note = '提交后未能确认发送结果，已停止重试'
        this.log('定时消息提交后未收到回执，已停止重试以避免重复发送。', 'send', 'warn', {
          task: task.id,
          conversation: f.id,
        })
      } else {
        task.retryAt = this.clock() + retryDelay(1)
        task.note = '会话在发送前发生变化'
        this.log('定时消息发送前会话发生变化，将在稍后复核。', 'send', 'warn', {
          task: task.id,
          conversation: f.id,
          retryAt: task.retryAt,
        })
      }
      await this.save()
    } catch (error) {
      if (error instanceof LoginRequired) return await this.awaitLogin(error.kind)
      if (epoch === this.epoch && this.alive) this.fail(error)
    }
  }
  private async observeGroup(f: Contact, rows: Bubble[], confirmed?: MemoryLine) {
    const { id } = f
    const { account, positions } = this.state
    const now = this.clock()
    const previous = positions[id]
    const key = (r: Bubble) => digest(account, id, r.id)
    const last = rows.length ? key(rows.at(-1)!) : 'empty'
    const sequence = rows.at(-1)?.group?.sequence
    if (previous?.sequence && (!sequence || BigInt(sequence) < BigInt(previous.sequence))) return
    const resuming = !this.listening.has(id)
    this.listening.add(id)
    if (!previous) {
      positions[id] = { last, at: now, sequence, catchUp: true }
      return this.save()
    }
    const index = rows.findLastIndex((r) => key(r) === previous.last)
    const seen = new Set(this.state.seen)
    const group = this.state.groups.find((g) => g.id === id)!
    const muted = new Set(group.muted)
    const duration = this.state.settings.takeover * minute
    const recheck = f.until > 0
    const fresh = rows.filter((r, i) => {
      if (!r.group || r.ignored || seen.has(key(r))) return false
      if (previous.sequence) return BigInt(r.group.sequence) > BigInt(previous.sequence)
      return previous.last === 'empty' || (index >= 0 ? i > index : !!r.time && r.time >= previous.at)
    })
    const manual = fresh.findLast(possibleOutgoing)
    if (manual || recheck) {
      f.until = manual ? Math.min(manual.time || now, now) + duration : 0
      if (f.until <= now) f.until = 0
      this.log(f.until ? '检测到本人发言，已暂停该群的自动回复。' : '本人接管已结束，该群已恢复自动回复。')
    }
    const historyOnly = recheck || !!manual || !previous.catchUp
    if (historyOnly) this.cancel(id)
    const pending = new Set(historyOnly ? [] : previous.unanswered)
    const additions: MemoryLine[] = []
    const available: GroupEntry[] = []
    const recentEntries: GroupEntry[] = []
    const newRows = new Set(fresh)
    const from = (r: Bubble) => digest(account, id, r.group!.sender)
    for (const row of rows) {
      if (!row.group || row.ignored || row.side === 'unknown') continue
      const hash = key(row)
      const recent = newRows.has(row)
      // Append the echo at its position in the same verified snapshot as any
      // interjections, even if the receipt arrived after a reconnect.
      if (confirmed?.key === hash) {
        additions.push(confirmed)
        continue
      }
      if (!recent && !pending.has(hash)) continue
      const entry = groupLine(account, id, row, hash)
      const selfQuote =
        row.quote &&
        row.quote !== 'unavailable' &&
        row.quote.side === 'in' &&
        row.quote.sender === row.group.sender
      const forOthers = !entry.direct && (row.group.mention === 'other' || (!!row.quote && !selfQuote))
      if (recent && row.side === 'in' && !forOthers && optOut.test(row.text)) {
        muted.add(from(row))
        this.log('群成员要求停止自动回复，已停止回应该成员。')
      }
      if (muted.has(from(row)) || (!row.text && !row.media) || row.text.length > 1500 || sensitive(row.text))
        continue
      if (recent && row.side === 'in') recentEntries.push(entry)
      if (recent) additions.push(entry.line)
      if (historyOnly || row.side !== 'in') continue
      if (recent) this.recordStat('received')
      if (forOthers) continue
      if (!entry.direct && !resuming && row.time && now - row.time > 5 * minute) continue
      available.push(entry)
    }
    this.memory.append(account, id, additions)
    this.markSeen(fresh.map(key))
    // Each unresolved message stays independently addressable after a restart.
    // A group member's interjection must never overwrite another member's mention.
    const entries = available.filter((e) => !muted.has(from(e.row)))
    const recentMedia = linkGroupMedia(rows, entries, key, now, historyOnly ? {} : previous.recentMedia)
    const keys = entries.map((e) => e.key)
    const direct = entries.find((e) => e.direct)
    const active = this.batches.get(id)
    const unchanged = active?.group?.candidates.every((c) =>
      entries.some(
        (e) =>
          e.key === c.key &&
          e.signature === c.signature &&
          (e.sources?.length ?? 0) === (c.sources?.length ?? 0) &&
          !e.sources?.some((s, i) => s.signature !== c.sources?.[i]?.signature),
      ),
    )
    const followUp =
      active?.group &&
      entries.some((e) => !active.keys.includes(e.key) && e.sources?.some((s) => active.keys.includes(s.key)))
    const keep =
      unchanged &&
      active?.group &&
      (active.group.direct ||
        (!direct && !followUp && (active.controller || keys.length === active.keys.length)))
    if (!keep && active) this.cancel(id)
    if (!keep && entries.length) {
      const started = active?.started ?? now
      const candidates = direct ? [direct] : entries
      const knownOutgoing = rows.filter((r) => r.side === 'out' && seen.has(key(r))).map((r) => r.id)
      const selfUid = rows.find((row) => row.group?.selfUid)?.group?.selfUid
      const b: Batch = {
        firstKey: candidates[0]!.key,
        keys: candidates.map((e) => e.key),
        started,
        due: direct ? now : started + 6000,
        anchor: '',
        input: '',
        media: [],
        quotes: [],
        group: {
          direct: !!direct,
          candidates,
          knownOutgoing,
          ...(selfUid && { selfUid }),
          mentionCandidates: groupMentionCandidates(
            account,
            id,
            rows,
            direct ? [direct, ...recentEntries.filter((entry) => entry !== direct)] : candidates,
          ),
        },
      }
      if (direct) selectGroupTarget(b, direct)
      this.batches.set(id, b)
    }
    if (
      !confirmed &&
      !resuming &&
      !recheck &&
      previous.last === last &&
      previous.catchUp &&
      keys.length === (previous.unanswered?.length ?? 0) &&
      !fresh.length
    )
      return
    if (muted.size) group.muted = [...muted]
    positions[id] = {
      last,
      at: now,
      sequence,
      catchUp: true,
      ...(keys.length && { unanswered: keys }),
      ...(Object.keys(recentMedia).length && { recentMedia }),
    }
    await this.save()
  }
  private async observe(f: Contact, rows: Bubble[], confirmed?: MemoryLine) {
    const { id } = f
    if (!this.allowed(id)) return
    if (isGroup(id)) return this.observeGroup(f, rows, confirmed)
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
      this.state.positions[id] = { last, at: now, catchUp: true }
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
      if (r.ignored) continue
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
    const recovering = resuming && !recheck && previous?.catchUp === true && !gap
    const holdUntil = manualAt === undefined ? 0 : manualAt + duration
    const historyOnly =
      (resuming && !recovering) || gap || (manualAt !== undefined && (!recovering || holdUntil > now))
    if (historyOnly) this.cancel(id)
    if (gap && previous) this.log('消息列表发生变化，已重新定位，不补发。')
    if (recheck || ((!resuming || recovering) && manualAt !== undefined)) {
      f.until = holdUntil > now ? holdUntil : 0
      if (f.until)
        this.log(
          recheck ? '检测到新的本人发言，已延长该会话的暂停时间。' : '检测到本人发言或方向不明，已暂停该会话。',
        )
      else if (recheck) this.log('本人接管已结束，该会话已恢复自动回复。')
    }
    // Only reconstruct a contiguous incoming burst still present in the original chat.
    // No text, URLs or media are recovered from settings or generated drafts.
    const unanswered = recovering && !historyOnly ? previous?.unanswered : undefined
    const interrupted =
      unanswered?.length && index >= unanswered.length - 1
        ? rows
            .slice(0, index + 1)
            .filter((r) => !r.ignored)
            .slice(-unanswered.length)
            .map((row) => ({ ...row, key: key(row) }))
        : []
    const lastOutgoing = rows.findLastIndex(possibleOutgoing)
    const retry =
      interrupted.length &&
      interrupted.length === unanswered?.length &&
      lastOutgoing <= index &&
      interrupted.every((r, i) => r.side === 'in' && r.key === unanswered?.[i])
        ? interrupted
        : []
    const additions: MemoryLine[] = []
    const afterReply =
      recovering && lastOutgoing > index ? new Set(rows.slice(lastOutgoing + 1).map(key)) : undefined
    for (const r of [...retry, ...fresh]) {
      if (r.side === 'unknown') continue
      if (r.side === 'in' && optOut.test(r.text)) {
        this.optOut(f)
        break
      }
      if (
        historyOnly ||
        (afterReply && !afterReply.has(r.key)) ||
        (holdUntil && (!r.time || r.time <= holdUntil))
      ) {
        if (r.text && r.text.length <= 1500 && !sensitive(r.text))
          additions.push({ key: r.key, who: r.side === 'in' ? '好友' : '本账号手动发送', text: r.text })
        continue
      }
      if (!retry.includes(r)) this.recordStat('received')
      if (
        (!r.text && !r.media) ||
        r.text.length > 1500 ||
        (!recovering && r.time && now - r.time > 5 * minute)
      ) {
        this.cancel(id)
        this.log('已跳过不支持、过期或过长的消息。')
        continue
      }
      if (sensitive(r.text)) {
        this.cancel(id)
        this.logNoReply(restrictedAction(this.state.settings.role))
        continue
      }
      let prev = this.batches.get(id)
      this.cancel(id)
      const started = prev?.started ?? now
      const text = incoming(r)
      const quoted = quoteKey(r)
      if (prev && prev.input.length + 1 + text.length > 3000) {
        if (!recovering) {
          this.log('本轮合并的来信过长，已跳过。')
          continue
        }
        // Earlier lines stay in context. Keep the latest question answerable.
        prev = undefined
      }
      additions.push({ key: r.key, who: '好友', text })
      this.batches.set(id, {
        // Save the whole burst immediately but exclude it from the historical context.
        firstKey: prev?.firstKey ?? r.key,
        keys: [...(prev?.keys ?? []), r.key],
        input: prev ? prev.input + '\n' + text : text,
        media: [...(prev?.media ?? []), ...(r.media ? [{ ref: r.media, key: r.key }] : [])],
        quotes: [...(prev?.quotes ?? []), ...(quoted ? [quoted] : [])],
        started,
        due: Math.min(started + 12000, now + this.state.settings.merge * 1000),
        anchor: r.id,
      })
    }
    // Advance the durable cursor only after the messages are on disk. A failed write can be retried as context.
    this.memory.append(this.state.account, id, additions)
    const batch = this.batches.get(id)
    this.state.positions[id] = { last, at: now, catchUp: true, ...(batch && { unanswered: batch.keys }) }
    if (recovering && batch && !this.retrying.get(id)?.at) this.log('已核对未回复的来信，正在准备回复。')
    this.markSeen(fresh.map((r) => r.key))
    await this.save()
  }
  private async visuals(id: string, batch: Batch, signal: AbortSignal) {
    const visuals: MediaPart[] = []
    let vision = true
    if (
      batch.media.some(
        ({ ref }) => ref.kind !== 'file' && ref.kind !== 'audio' && !(ref.kind === 'sticker' && ref.name),
      )
    ) {
      try {
        await this.models.checkVision(this.state.settings, signal)
      } catch (e) {
        signal.throwIfAborted()
        if (!(e instanceof MediaFailure)) throw e
        vision = false
        this.log(e.message)
      }
    }
    let previews = 0,
      voices = 0
    for (const { ref } of batch.media) {
      signal.throwIfAborted()
      if (ref.kind === 'sticker' && ref.name) {
        visuals.push({ kind: 'sticker', name: ref.name, frames: [] })
        continue
      }
      if (ref.kind === 'file') {
        visuals.push({ kind: ref.kind, frames: [] })
        this.log('文件卡片没有预览，按看不到内容回复。')
        continue
      }
      if (ref.kind === 'audio') {
        if (ref.file || ++voices > 6) {
          visuals.push({ kind: 'audio', frames: [], ...(ref.quoted && { quoted: true as const }) })
          if (!ref.file && voices === 7) this.log('本轮仅尝试转写前 6 条语音。')
          continue
        }
      } else if ((!vision && ref.kind !== 'share') || ++previews > 6) {
        if (previews === 7) this.log('本轮仅打开前 6 项媒体预览，其余保留可用的文字信息。')
        if (ref.kind === 'share' || ref.kind === 'video')
          visuals.push({ kind: 'unseenVideo', frames: [], video: videoInfo(ref) })
        else visuals.push({ kind: ref.kind === 'sticker' ? 'sticker' : 'unseenImage', frames: [] })
        continue
      }
      const visual = await this.browser
        .media(id, ref, batch.anchor, signal, vision, batch.target)
        .catch((e) => {
          signal.throwIfAborted()
          if (e instanceof MediaChanged) throw e
          return undefined
        })
      signal.throwIfAborted()
      if (ref.kind === 'audio') {
        const voice: MediaPart = { kind: 'audio', frames: [] }
        if (ref.quoted) voice.quoted = true
        const text = visual?.kind === 'audio' && visual.transcript?.trim()
        if (text && text.length <= 1500 && !(ref.quoted && sensitive(text))) voice.transcript = text
        else this.log('没有可用的语音转写，由所选模型结合上下文判断。')
        visuals.push(voice)
      } else if (ref.kind === 'video' || ref.kind === 'share') {
        const base = videoInfo(ref)
        const clip =
          visual && isClip(visual)
            ? { ...visual, video: { ...base, ...visual.video } }
            : { kind: vision ? ('unplayable' as const) : ('unseenVideo' as const), frames: [], video: base }
        if (clip.kind === 'cover' || clip.kind === 'unplayable') {
          const reason =
            'captureIssue' in clip && clip.captureIssue === 'pixels'
              ? '播放器已加载，未读到视频帧'
              : '未找到可用的对应播放器'
          this.log(reason + (clip.kind === 'cover' ? '，只能看到封面。' : '，没有可用画面。'))
        }
        visuals.push(vision ? clip : withoutFrames(clip))
      } else if (visual?.frames.length) {
        visuals.push(visual)
      } else if (ref.kind === 'sticker') {
        visuals.push({ kind: 'sticker', frames: [] })
      } else {
        this.log('未能读取' + mediaLabels[ref.kind] + '画面，将说明无法查看。')
        visuals.push({ kind: 'unseenImage', frames: [] })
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
      if (valid()) {
        this.recordStat(metric, n)
        this.log('模型用量已计入统计。', 'model', 'debug', { metric, count: n }, true)
      }
    }
    this.log(
      '开始生成本轮回复。',
      'model',
      'debug',
      {
        conversationType: isGroup(id) ? 'group' : 'direct',
        mediaCount: b.media.length,
      },
      true,
    )
    const generate = async () => {
      if (b.group && !b.group.direct) {
        // Only numbered, eligible entries can be selected. No media is opened in this pass.
        const candidates = b.group.candidates
        const choice = await replyWithMemory(
          this.models,
          this.memory,
          this.state.account,
          id,
          { firstKey: b.firstKey, input: '', mode: 'select', candidates: candidates.map((c) => c.line) },
          s,
          ctrl.signal,
          usage,
        )
        if (!valid() || !this.allowed(id)) return
        const chosen =
          choice.action === 'select' && Number.isSafeInteger(choice.target)
            ? candidates[choice.target - 1]
            : undefined
        if (!chosen) return { action: 'skip' as const }
        selectGroupTarget(b, chosen)
      }
      let visuals = b.media.length ? await this.visuals(id, b, ctrl.signal) : []
      if (!valid() || !this.allowed(id)) return
      // Treat direct transcripts like incoming text. A quoted voice is only
      // context and must never disable replies or rewrite an older message.
      for (const [i, part] of visuals.entries()) {
        if (part.kind !== 'audio' || part.quoted || !part.transcript) continue
        if (optOut.test(part.transcript)) return { action: 'optOut' as const }
        if (sensitive(part.transcript)) return { action: restrictedAction(s.role) } as const
        this.memory.transcribe(this.state.account, id, b.media[i]!.key, part.transcript)
      }
      const reply = () =>
        replyWithMemory(
          this.models,
          this.memory,
          this.state.account,
          id,
          {
            ...b,
            visuals,
            mode: b.group ? (b.group.direct ? 'direct' : 'participate') : undefined,
            mentionCandidates: b.group?.mentionCandidates.map((candidate) => candidate.label),
            selfUid: b.group?.selfUid,
          },
          s,
          ctrl.signal,
          usage,
        )
      const respond = async () => {
        const result = await reply()
        if (!b.group?.direct || result.action !== 'skip') return result
        ctrl.signal.throwIfAborted()
        const retry = await reply()
        return retry.action === 'skip' ? { action: 'reply' as const, text: '嗯？能再说具体点吗？' } : retry
      }
      if (!visuals.length) return respond()
      // Retry generation only, dropping the rejected modality before trying text.
      while (true) {
        try {
          return await respond()
        } catch (e) {
          if (!valid() || !this.allowed(id)) return
          if (!(e instanceof MediaFailure || e instanceof ContextOverflow)) throw e
          if (!visuals.some((v) => v.frames.length)) {
            const text = mediaFeedback(visuals)
            if (!text) throw e instanceof ContextOverflow ? e : new ReplyFailure()
            this.log('未生成可用的媒体回复，改用简短提示。')
            return { action: 'reply' as const, text }
          }
          const reason =
            e instanceof ContextOverflow
              ? '上下文容量不足'
              : e instanceof MediaFailure
                ? {
                    'image-model-unsupported': '模型不支持图片输入',
                    'attachments-unavailable': 'DSH 附件服务不可用',
                    'attachments-rejected':
                      'DSH 附件服务拒绝或未能保存画面' +
                      (e.diagnostic?.code ? '（' + e.diagnostic.code + '）' : ''),
                    'image-request-failed':
                      '包含画面的模型请求失败' + (e.diagnostic?.code ? '（' + e.diagnostic.code + '）' : ''),
                  }[e.diagnostic?.kind ?? 'image-request-failed']
                : '图片输入失败'
          const count = visuals.reduce((n, part) => n + part.frames.length, 0)
          this.log(
            (count ? '已提取 ' + count + ' 帧，' : '本轮画面') +
              '未能交给模型（' +
              reason +
              '），改用文字接话。',
          )
          visuals = visuals.map(withoutFrames)
        }
      }
    }
    void generate()
      .then((result) =>
        this.queue(async () => {
          if (!valid() || !this.allowed(id)) return
          try {
            let response = result
            if (result?.action === 'schedule') {
              const scheduled = this.createSchedule(id, b, result)
              if (scheduled === 'created') {
                await this.save()
                response = { action: 'reply', text: result.ack }
              } else if (scheduled === 'duplicate') {
                this.log('该群聊的这条消息已经创建过定时任务。', 'send', 'info', {
                  conversation: id,
                })
                this.finishBatch(id, b)
                await this.save()
                return
              } else {
                this.log('模型给出的定时时间或内容未通过检查，请求对方补充明确时间。', 'send', 'warn', {
                  conversation: id,
                })
                response = {
                  action: 'reply',
                  text: '我没能确认具体发送时间，能再说一下日期和几点吗？',
                }
              }
            }
            // Persist an intentional skip together with usage. A reload must not
            // mistake the model's decision for an interrupted generation.
            if (!response || response.action !== 'reply' || sensitive(response.text)) {
              if (response?.action === 'optOut') {
                if (b.target) {
                  const group = this.state.groups.find((g) => g.id === id)!
                  group.muted = [...(group.muted ?? []), digest(this.state.account, id, b.target.sender)]
                  this.log('群成员要求停止自动回复，已停止回应该成员。')
                } else this.optOut(this.targets().find((f) => f.id === id)!)
              } else this.logNoReply(response?.action === 'human' ? restrictedAction(s.role) : 'skip')
              this.finishBatch(id, b)
              await this.save()
              return
            }
            await this.save()
            if (!valid() || !this.allowed(id)) return
            await this.deliver(id, b, response, valid)
          } finally {
            if (this.batches.get(id) === b) {
              this.batches.delete(id)
              this.retrying.delete(id)
            }
          }
        }),
      )
      .catch((e) => {
        if (
          valid() &&
          (e instanceof ContextOverflow ||
            e instanceof SummaryFailure ||
            e instanceof MediaChanged ||
            e instanceof ReplyFailure)
        ) {
          if (e instanceof MediaChanged && b.group) this.retryFriend(id, '群聊媒体或原消息发生变化，将重新核对')
          else if (e instanceof ReplyFailure || e instanceof SummaryFailure)
            this.retryFriend(id, e instanceof ReplyFailure ? e.message : 'DSH 未能压缩这段对话，聊天原文已保留')
          else {
            this.batches.delete(id)
            this.retrying.delete(id)
            this.finishBatch(id, b)
            this.log(e.message)
          }
          void this.save().catch(() => {})
          return
        }
        if (epoch === this.epoch && !ctrl.signal.aborted && this.alive) this.fail(e)
      })
  }
  private async deliver(
    id: string,
    batch: Batch,
    { text: body, records, mentions }: Extract<Generated, { action: 'reply' }>,
    current: () => boolean,
  ) {
    const { anchor, media, quotes, target } = batch
    const mentionTargets = [
      ...new Set(
        (mentions ?? [])
          .map((index) => batch.group?.mentionCandidates[index - 1]?.uid)
          .filter((uid): uid is string => !!uid),
      ),
    ]
    const s = this.state
    for (const { index, label, sources, detail } of records ?? [])
      this.log('本轮模型输入（第 ' + index + ' 项，' + label + '）为' + sources + '。' + (detail ?? ''))
    const valid = () =>
      current() &&
      s.autoReply &&
      this.active &&
      this.targets().some((f) => f.id === id && f.enabled && f.until <= this.clock())
    try {
      await this.models.check(s.settings)
    } catch (error) {
      if (valid()) this.waitForModel(error)
      return
    }
    if (!valid()) return
    const session = await this.browser.hasSession()
    if (!valid()) return
    if (!session) return this.awaitLogin('login')
    const prefix = s.disclosed.includes(id) ? '' : firstReplyPrefix(s.settings)
    body = replyText(body)
    if (!body || sensitive(body)) {
      this.finishBatch(id, batch)
      this.logNoReply('skip')
      await this.save()
      return
    }
    const text = formatReply(prefix, body)
    const record = () => ({
      anchor: digest(id, anchor),
      reply: digest(s.account, id, text),
      at: this.clock(),
      prefixed: !!prefix,
      ...(mentionTargets.length && { mentions: mentionTargets }),
    })
    const reserved = s.positions[id]?.unanswered
    const prepare = async () => {
      if (!valid()) return
      this.late.delete(id)
      this.submitting = id
      s.pending[id] = record()
      const position = s.positions[id]
      const unanswered = position?.unanswered
      this.finishBatch(id, batch)
      try {
        await this.save()
      } catch (e) {
        delete s.pending[id]
        if (position && unanswered) position.unanswered = unanswered
        throw e
      }
    }
    try {
      let ok: string | GroupReceipt | false
      try {
        this.log(
          '开始向原会话提交回复。',
          'send',
          'debug',
          {
            conversationType: isGroup(id) ? 'group' : 'direct',
            mediaCount: media.length,
          },
          true,
        )
        ok = await this.browser.send(
          id,
          s.account,
          anchor,
          text,
          valid,
          prepare,
          media.map(({ ref }) => ref),
          quotes,
          target,
          mentionTargets,
        )
      } catch (e) {
        if (e instanceof SendUnconfirmed || (s.pending[id] && !(e instanceof Notice))) {
          s.pending[id] ??= record()
          this.finishBatch(id, batch)
          this.submitting = undefined
          const detail = e instanceof SendUnconfirmed ? e.message : '提交后未能确认发送结果'
          this.log(detail + '。将自动复查原会话，不会重发。')
          return
        }
        delete s.pending[id]
        if (!valid()) return
        const position = s.positions[id]
        if (position) position.unanswered = reserved
        if (e instanceof LoginRequired) return await this.awaitLogin(e.kind)
        if (e instanceof AccountUnavailable) throw e
        if (
          e instanceof FriendUnavailable ||
          e instanceof ChatLoading ||
          e instanceof SendSkipped ||
          !(e instanceof Notice)
        ) {
          this.retryFriend(id, '发送前' + (e instanceof Notice ? e.message : '浏览器操作失败') + '，本轮未发送')
          return
        }
        throw new Notice('发送前核对失败，本轮未发送。' + e.message)
      }
      delete s.pending[id]
      if (current()) {
        if (!ok && target && s.positions[id]) s.positions[id].unanswered = reserved
        else this.finishBatch(id, batch)
      }
      if (ok) {
        const key = digest(s.account, id, typeof ok === 'string' ? ok : ok.id)
        this.markSeen([key])
        if (prefix) s.disclosed.push(id)
        this.recordStat('sent')
        this.log('已在原会话确认回复。')
        if (current()) {
          const line: MemoryLine = {
            key,
            who: '我',
            text: sentText(s.account, id, body, target?.sender, mentionTargets),
          }
          if (typeof ok === 'string') this.memory.append(s.account, id, [line])
          else {
            this.batches.delete(id)
            this.retrying.delete(id)
            await this.observeGroup(
              s.groups.find((g) => g.id === id)!,
              ok.messages,
              line,
            )
          }
          for (const note of records ?? []) {
            const original = media[note.index - 1]
            if (original && !original.ref.quoted && original.ref.kind === note.kind)
              this.memory.describeVisual(s.account, id, original.key, note)
          }
        }
      } else if (target && valid()) this.retryFriend(id, '群聊原消息或会话状态变化，本轮未发送')
      else this.log('会话或状态发生变化，已取消旧回复。')
    } finally {
      this.submitting = undefined
      await this.save()
    }
  }
  // Poll the original chat without another send attempt. The durable incoming
  // cursor already covers the triggering message, even if the plugin restarted.
  private async reconcile(id: string, rows: Bubble[]) {
    const s = this.state
    const pending = s.pending[id] ?? this.late.get(id)
    if (!pending) return true
    const legacy = typeof pending === 'string'
    const anchor = legacy ? pending : pending.anchor
    const index = rows.findIndex((r) => r.side === 'in' && digest(id, r.id) === anchor)
    const outgoing =
      index < 0
        ? []
        : rows
            .slice(index + 1)
            .filter(
              (r) =>
                possibleOutgoing(r) &&
                (!isGroup(id) ||
                  (r.quote && r.quote !== 'unavailable' && r.quote.original === rows[index]!.id)),
            )
    const age = legacy ? Infinity : this.clock() - pending.at
    // After the hold expires keep just the last fingerprint in memory, until
    // the next send or outgoing bubble. A slow echo needn't trigger takeover.
    if (!s.pending[id]) {
      if (age >= 2 * minute || index < 0) {
        this.late.delete(id)
        return true
      }
      if (!outgoing.length) return true
      this.late.delete(id)
    }
    let confirmed: MemoryLine | undefined
    const sent = outgoing[0]
    if (
      !legacy &&
      outgoing.length === 1 &&
      sent?.side === 'out' &&
      !rows.slice(0, index + 1).some((r) => r.id === sent.id) &&
      matchesPendingReply(s.account, id, sent, pending)
    ) {
      const key = digest(s.account, id, sent.id)
      if (!s.seen.includes(key)) {
        if (s.positions[id]) {
          const text =
            pending.prefixed && sent.text.startsWith(assistantLabel)
              ? sent.text.slice(assistantLabel.length)
              : sent.text
          if (isGroup(id))
            confirmed = {
              key,
              who: '我',
              text: sentText(
                s.account,
                id,
                text,
                rows[index]?.group?.sender,
                rows[index]?.group?.mentionedUsers,
              ),
            }
          else this.memory.append(s.account, id, [{ key, who: '我', text }])
        }
        this.markSeen([key])
        if (pending.prefixed && !s.disclosed.includes(id)) s.disclosed.push(id)
        this.recordStat('sent')
      }
      this.log('已自动确认迟到的发送回执，继续回复新消息。')
    } else {
      if (!legacy && !outgoing.length && age < receiptGrace) return false
      if (!s.pending[id]) return true
      if (!legacy && index >= 0 && !outgoing.length && age < 2 * minute) this.late.set(id, pending)
      // Never count an ambiguous send as successful. Unknown outgoing messages
      // still go through normal manual-takeover checks in observe().
      if ((legacy || index < 0) && !isGroup(id)) {
        this.listening.delete(id)
        this.historyOnly(id)
      }
      this.log('原会话已核对，未确认的回复不重发，仅继续处理新消息。')
    }
    delete s.pending[id]
    // Persist the group receipt together with the cursor and its remaining tasks.
    if (confirmed) return confirmed
    await this.save()
    return true
  }
  private fail(e: unknown) {
    this.cancelWork()
    this.connected = false
    if (
      this.alive &&
      this.state.roaming &&
      this.state.account &&
      !['manual', 'manualLogin', 'login', 'verify', 'stopped'].includes(this.phase)
    ) {
      const delay = retryDelay(this.retries++)
      this.reconnectAt = this.clock() + delay
      this.status(
        'starting',
        (e instanceof Notice ? e.message : '后台连接中断。') + delay / 1000 + ' 秒后自动重试。',
      )
      if (this.retries <= 4) this.log(this.note)
    } else {
      this.status('error', reason(e))
      this.log(this.note)
    }
  }
  async tick() {
    return this.queue(async () => {
      if (!this.alive) return
      const epoch = this.epoch
      const reconnecting = this.reconnectAt > 0 && this.clock() >= this.reconnectAt
      try {
        if (reconnecting) {
          this.reconnectAt = 0
          await this.save()
          if (epoch !== this.epoch) return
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
            this.fail(new AccountUnavailable('暂时未能核对抖音号。'))
            return
          }
          // Revisit the profile once if a stale sign-in prompt survived the startup grace period.
          await this.identify(this.phase === 'restoring' && elapsed >= restoreGrace)
        } else if (this.phase === 'ready' || (this.phase === 'running' && this.active)) {
          if (!this.feedCanRun()) await this.browser.closeFeedTab?.()
          if (!this.browser.alive()) throw new Error('closed')
          const session = await this.browser.hasSession()
          if (epoch !== this.epoch) return
          if (!session) return await this.awaitLogin('login')
          if (this.phase === 'ready') {
            this.retries = 0
            if (
              this.feedCanRun() ||
              (this.state.autoReply && this.hasTarget() && this.clock() - this.checked >= 30000)
            )
              await this.identify(true)
            return
          }
          // A suspended computer may keep all pages open without another poll.
          if (this.lastPoll && this.clock() - this.lastPoll > 5 * minute) {
            this.listening.clear()
            for (const id of this.batches.keys()) this.cancel(id)
          }
          this.lastPoll = this.clock()
          if (this.clock() - this.checked >= 60000) {
            try {
              await this.models.check(this.state.settings)
            } catch (e) {
              if (epoch === this.epoch) this.waitForModel(e)
              return
            }
            if (epoch !== this.epoch) return
            await this.identify(true)
          }
          const targets = this.state.autoReply ? this.targets() : []
          const preparation = new Map<string, { ok: true } | { ok: false; error: unknown }>()
          const now = this.clock()
          const prepareChat = this.browser.prepareChat?.bind(this.browser)
          const due = targets.filter((f) => {
            const retry = this.retrying.get(f.id)
            return this.active && f.enabled && f.until <= now && (!retry || now >= retry.at)
          })
          if (prepareChat && due.length) {
            let next = 0
            const prepareWorker = async () => {
              while (epoch === this.epoch) {
                const f = due[next++]
                if (!f) return
                try {
                  await prepareChat(f.id, !!this.retrying.get(f.id)?.at)
                  preparation.set(f.id, { ok: true })
                } catch (error) {
                  preparation.set(f.id, { ok: false, error })
                }
              }
            }
            await Promise.all(
              Array.from({ length: Math.min(3, due.length) }, () => prepareWorker()),
            )
            if (epoch !== this.epoch) return
          }
          for (const f of targets) {
            if (epoch !== this.epoch) return
            const group = isGroup(f.id)
            const pending = this.state.pending[f.id]
            const retry = this.retrying.get(f.id)
            if (retry && this.clock() < retry.at) continue
            if (!this.active || !f.enabled || f.until > this.clock()) {
              this.listening.delete(f.id)
              if (f.until > this.clock() && this.cancelDueSchedules(f.id, '定时时间到时正在手动接管会话'))
                await this.save()
              continue
            }
            let rows: Bubble[]
            try {
              const prepared = preparation.get(f.id)
              if (prepared && !prepared.ok) throw prepared.error
              rows = await this.browser.read(
                f.id,
                !!pending || f.until > 0 || !this.listening.has(f.id),
                !!retry?.at,
              )
            } catch (e) {
              if (epoch !== this.epoch) return
              if (e instanceof LoginRequired) return await this.awaitLogin(e.kind)
              if (e instanceof AccountUnavailable || !this.browser.alive()) throw e
              if (!this.targets().includes(f)) continue
              if (!(e instanceof ChatLoading || e instanceof DraftPresent)) {
                this.retryFriend(
                  f.id,
                  e instanceof FriendUnavailable ? e.message : group ? '群聊页面读取失败' : '单聊页面读取失败',
                )
                if (!(e instanceof FriendUnavailable) || retry) await this.browser.reopenIfEmpty(f.id)
                continue
              }
              this.retrying.delete(f.id)
              if (e instanceof DraftPresent) {
                this.historyOnly(f.id)
                this.loadingSince.delete(f.id)
              } else if (!(e instanceof AwaitingReceipt) || !pending) {
                const since = this.loadingSince.get(f.id) ?? this.clock()
                this.loadingSince.set(f.id, since)
                if (this.clock() - since >= 30000 && (await this.browser.reopenIfEmpty(f.id))) {
                  this.loadingSince.delete(f.id)
                  this.log(
                    group ? '群聊加载超时，正在重新打开该群。' : '单聊加载超时，正在重新打开这位好友的会话。',
                  )
                }
              }
              // Retry this same page on the next poll. Do not move the cursor,
              // deliver an old batch or let this chat block other friends.
              this.cancel(f.id)
              this.listening.delete(f.id)
              const kind = e instanceof DraftPresent ? 'draft' : 'loading'
              if (this.waiting.get(f.id) !== kind) {
                this.waiting.set(f.id, kind)
                this.log(
                  e instanceof DraftPresent
                    ? group
                      ? '群聊有未发送的草稿，请先处理。仅暂停该群。'
                      : '单聊有未发送的草稿，请先处理。仅暂停这位好友。'
                    : e.message +
                        (group
                          ? '，正在自动重试。可在「指定会话」查看。'
                          : '，正在自动重试。可在「指定会话」查看。'),
                )
              }
              // A stale local sending placeholder can outlive the server request.
              // Reopen just this chat once, only when its verified editor is empty.
              if (
                e instanceof AwaitingReceipt &&
                pending &&
                typeof pending !== 'string' &&
                this.clock() - pending.at >= 30000 &&
                !this.reopened.has(pending)
              ) {
                if (await this.browser.reopenIfEmpty(f.id)) this.reopened.add(pending)
              }
              continue
            }
            if (epoch !== this.epoch) return
            if (pending !== this.state.pending[f.id] || !this.targets().includes(f)) continue
            const receipt = pending || this.late.has(f.id) ? await this.reconcile(f.id, rows) : true
            if (!receipt) continue
            if (epoch !== this.epoch || !this.allowed(f.id)) continue
            this.loadingSince.delete(f.id)
            if (this.waiting.delete(f.id) || retry?.at)
              this.log(group ? '群聊已核对，已恢复监听。' : '单聊已核对，已恢复监听。')
            await this.reconcileSchedule(f, rows)
            if (epoch !== this.epoch) return
            await this.observe(f, rows, receipt === true ? undefined : receipt)
            if (epoch !== this.epoch) return
            const b = this.batches.get(f.id)
            if (retry && retry === this.retrying.get(f.id)) {
              if (b) retry.at = 0
              else this.retrying.delete(f.id)
            }
            if (b && !b.controller && b.due <= this.clock() && this.allowed(f.id)) this.generate(f.id, b)
            await this.runScheduled(f, rows)
          }
          if (this.feedCanRun()) await this.runFeed()
          if (this.active && !this.hasTarget() && !this.feedCanRun()) {
            this.cancelWork()
            this.status(
              'ready',
              this.state.autoReply
                ? '自动回复已开启，正在等待添加可回复的好友或群聊。'
                : '当前不在自动刷流时间窗内。',
            )
            await this.browser.release()
          }
          if (epoch === this.epoch) this.retries = 0
        }
      } catch (e) {
        if (epoch !== this.epoch) return
        if (e instanceof LoginRequired) return this.awaitLogin(e.kind)
        this.fail(e)
      }
    })
  }
}
