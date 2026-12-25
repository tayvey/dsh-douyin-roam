export const name = 'dsh-douyin-roam'
export const route = '/api/' + name
export const browserNames = { edge: 'Microsoft Edge', chrome: 'Google Chrome', chromium: 'Chromium' }
export type BrowserKind = keyof typeof browserNames
export type BrowserChoice = { mode: 'auto' | 'edge' | 'chrome' } | { mode: 'custom'; path: string }
export function sameBrowser(a: BrowserChoice, b: BrowserChoice) {
  return a.mode === b.mode && (a.mode !== 'custom' || (b.mode === 'custom' && a.path === b.path))
}
export type AccountRole = 'owner' | 'assistant'
export interface ModelSelection {
  workspace: string
  provider: string
  model: string
  effort: string
}
export interface PersonaRequest extends ModelSelection {
  requirements: string
  current?: string
}
export const maxPersonaLength = 2000
export const maxRequirementsLength = 1000
export const maxAiNameLength = 32
export interface Settings extends ModelSelection {
  role: AccountRole
  aiName: string
  markFirstReply: boolean
  persona: string
  merge: number
  takeover: number
  logMaxMb: number
  feedWindows: FeedSchedule[]
  feedMaxVideos: number
  feedDedupDays: number
  feedLike: boolean
  feedFavorite: boolean
  feedComment: boolean
}
export const defaults: Settings = {
  workspace: '',
  provider: '',
  model: '',
  effort: '',
  role: 'owner',
  aiName: '小漫',
  markFirstReply: true,
  persona:
    '随和、有好奇心，像朋友一样说话。对方分享趣事时一起乐，吐槽时先听听，不急着给建议。通常用一两句短句接话，偶尔开点善意的玩笑，不必每次都追问。表情适量，不主动自我介绍，不用客服式开场白或落款。',
  merge: 4,
  takeover: 30,
  logMaxMb: 500,
  feedWindows: [],
  feedMaxVideos: 0,
  feedDedupDays: 30,
  feedLike: true,
  feedFavorite: true,
  feedComment: false,
}
export type Contact = Choice & { enabled: boolean; until: number; shareEnabled: boolean }
export function feedShareChoices(contacts: Contact[]) {
  return contacts.filter((contact) => contact.shareEnabled)
}
export type Choice = { id: string; name: string; members?: number }
export const isGroup = (id: string) => id.startsWith('group:')
export type MutualList = { items: Choice[]; partial: boolean }
export const maxFriendSelection = 50
export type Catalog = {
  workspaces: Choice[]
  models: (Choice & { provider: string; providerName: string; vision?: boolean })[]
}
export const assistantLabel = '（AI 助手回复）'
export function firstReplyPrefix(settings: Settings) {
  return settings.role === 'assistant' && settings.markFirstReply ? assistantLabel : ''
}
export function formatReply(prefix: string, body: string) {
  return body.startsWith(prefix) ? body : prefix + body
}
export type Stats = { day: string; received: number; sent: number; calls: number; tokens: number }
export type StatsRange = '24h' | '3d' | '7d'
export type FeedStatsSummary = {
  videos: number
  likes: number
  favorites: number
  comments: number
  shares: number
  failures: number
}
export type StatsSummary = { received: number; sent: number; calls: number; tokens: number; feed: FeedStatsSummary }
export type FeedAction = 'like' | 'favorite' | 'comment' | 'share'
export type FeedActionStatus = 'success' | 'skipped' | 'failed'
export type FeedActionResult = { action: FeedAction; status: FeedActionStatus; target?: string; note?: string }
export type FeedRecent = {
  id: string
  at: number
  summary: string
  actions: FeedActionResult[]
  status: 'processed' | 'failed'
}
export type FeedState = {
  seen: { id: string; at: number }[]
  recent: FeedRecent[]
  window?: string
  sessionStartedAt?: number
  sessionCount: number
  pausedWindow?: string
  lastError?: string
}
export type FeedView = {
  configured: boolean
  inWindow: boolean
  running: boolean
  paused: boolean
  window?: string
  sessionStartedAt?: number
  sessionCount: number
  limit: number
  recent: FeedRecent[]
  lastError?: string
}
export type FeedWindow = { key: string; start: number; end: number }
export type FeedSchedule = { from: string; to: string }
function parseClock(value: string) {
  const match = /^(\d{2}):(\d{2})$/.exec(value)
  if (!match) return
  const hour = Number(match[1])
  const minute = Number(match[2])
  if (hour > 23 || minute > 59) return
  return hour * 60 + minute
}
export function feedWindow(windows: FeedSchedule[], now = Date.now()): FeedWindow | undefined {
  const current = new Date(now)
  const day = new Date(current)
  day.setHours(0, 0, 0, 0)
  const make = (offset: number, minutes: number) => {
    const date = new Date(day)
    date.setDate(date.getDate() + offset)
    date.setMinutes(minutes)
    return date.getTime()
  }
  const minuteOfDay = current.getHours() * 60 + current.getMinutes()
  for (const item of windows) {
    const startMinute = parseClock(item.from)
    const endMinute = parseClock(item.to)
    if (startMinute === undefined || endMinute === undefined) continue
    const range = `${item.from}-${item.to}`
    if (startMinute === endMinute) {
      return { key: dayKey(day) + ':' + range, start: make(0, 0), end: make(1, 0) }
    }
    if (startMinute < endMinute) {
      if (minuteOfDay >= startMinute && minuteOfDay < endMinute)
        return { key: dayKey(day) + ':' + range, start: make(0, startMinute), end: make(0, endMinute) }
      continue
    }
    if (minuteOfDay >= startMinute)
      return { key: dayKey(day) + ':' + range, start: make(0, startMinute), end: make(1, endMinute) }
    if (minuteOfDay < endMinute) {
      const yesterday = new Date(day)
      yesterday.setDate(yesterday.getDate() - 1)
      return {
        key: dayKey(yesterday) + ':' + range,
        start: make(-1, startMinute),
        end: make(0, endMinute),
      }
    }
  }
}
export function validFeedSchedules(windows: FeedSchedule[]) {
  return windows.filter((item) => parseClock(item.from) !== undefined && parseClock(item.to) !== undefined)
}
function dayKey(date: Date) {
  return [date.getFullYear(), String(date.getMonth() + 1).padStart(2, '0'), String(date.getDate()).padStart(2, '0')].join('-')
}
export type Phase =
  | 'stopped'
  | 'starting'
  | 'restoring'
  | 'unconfirmed'
  | 'login'
  | 'verify'
  | 'ready'
  | 'manualLogin'
  | 'manual'
  | 'running'
  | 'error'
export function needsLogin(phase: Phase, account: string) {
  return phase === 'login' || phase === 'verify' || (!account && (phase === 'stopped' || phase === 'error'))
}
export type View = {
  phase: Phase
  browser: BrowserChoice
  activeBrowser?: BrowserKind
  browserPending: boolean
  note: string
  roaming: boolean
  autoReply: boolean
  resumeAfterTakeover: boolean
  account: string
  revision: number
  settings: Settings
  friends: Contact[]
  groups: Contact[]
  stats: Stats
  logs: { at: number; message: string }[]
  checked: number
  uncertain: string[]
  waiting: string[]
  retrying: string[]
  withDraft: string[]
  feed: FeedView
}
export const states: Record<Phase, string> = {
  stopped: '已停止',
  starting: '连接中',
  restoring: '核对账号中',
  unconfirmed: '账号待核对',
  login: '需要登录',
  verify: '需要验证',
  ready: '回复已暂停',
  manualLogin: '窗口登录中',
  manual: '手动接管',
  running: '后台运行中',
  error: '运行中断',
}
