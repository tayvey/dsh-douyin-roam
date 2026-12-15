export const name = 'dsh-douyin-roam'
export const route = '/api/' + name
export type Mode = 'off' | 'draft' | 'auto'
export type AccountRole = 'owner' | 'assistant'
export interface Settings {
  workspace: string
  provider: string
  model: string
  effort: string
  role: AccountRole
  markFirstReply: boolean
  persona: string
  mode: Mode
  history: number
  merge: number
  quietFrom: string
  quietTo: string
  hourly: number
  daily: number
  takeover: number
  restore: boolean
}
export const defaults: Settings = {
  workspace: '',
  provider: '',
  model: '',
  effort: '',
  role: 'owner',
  markFirstReply: true,
  persona:
    '你叫小漫，随和、有好奇心，像朋友一样说话。对方分享趣事时一起乐，吐槽时先听听，不急着给建议。通常用一两句短句接话，偶尔开点善意的玩笑，不必每次都追问。表情适量，不主动自我介绍，不用客服式开场白或落款。',
  mode: 'off',
  history: 12,
  merge: 4,
  quietFrom: '',
  quietTo: '',
  hourly: 12,
  daily: 60,
  takeover: 30,
  restore: false,
}
export type Contact = { id: string; name: string; enabled: boolean; until: number }
export type Choice = { id: string; name: string }
export type Catalog = { workspaces: Choice[]; models: (Choice & { provider: string; providerName: string })[] }
export const assistantLabel = '（AI 助手回复）'
export function firstReplyPrefix(settings: Settings) {
  return settings.role === 'assistant' && settings.markFirstReply ? assistantLabel : ''
}
export function formatReply(prefix: string, body: string) {
  return body.startsWith(prefix) ? body : prefix + body
}
export type Draft = { id: string; peer: string; input: string; text: string; prefix: string; expires: number }
export type Stats = { day: string; received: number; sent: number; calls: number; tokens: number }
export type Phase =
  | 'stopped'
  | 'starting'
  | 'restoring'
  | 'unconfirmed'
  | 'login'
  | 'confirm'
  | 'verify'
  | 'ready'
  | 'manualLogin'
  | 'manual'
  | 'running'
  | 'error'
export type View = {
  phase: Phase
  note: string
  account: string
  qr?: string
  revision: number
  settings: Settings
  friends: Contact[]
  drafts: Draft[]
  stats: Stats
  logs: { at: number; message: string }[]
  checked: number
  uncertain: string[]
}
export const states: Record<Phase, string> = {
  stopped: '已停止',
  starting: '连接中',
  restoring: '核对账号中',
  unconfirmed: '账号待核对',
  login: '等待登录',
  confirm: '等待确认',
  verify: '需要验证',
  ready: '已暂停',
  manualLogin: '窗口登录中',
  manual: '手动接管',
  running: '后台运行中',
  error: '运行中断',
}
