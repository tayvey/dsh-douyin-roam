import * as React from 'react'
import { BrowserSettings, type BrowserDraft } from './client/BrowserSettings.js'
import { FriendPicker } from './client/FriendPicker.js'
import { PersonaEditor, usePersonaWriter } from './client/PersonaEditor.js'
import { SettingsTabs, type Tab } from './client/SettingsTabs.js'
import { UpdateHeader } from './client/UpdateHeader.js'
import { createUpdates, type PluginManager, type Updates } from './client/updates.js'
import {
  name,
  isGroup,
  route,
  defaults,
  maxAiNameLength,
  assistantLabel,
  firstReplyPrefix,
  needsLogin,
  type Choice,
  type MutualList,
  type Settings,
  type Catalog,
  type View,
  type StatsRange,
  type StatsSummary,
} from './shared.js'

async function call<T>(requestBody?: unknown): Promise<T> {
  const res = await window.fetch(new URL(route.slice(1), document.baseURI), {
    cache: 'no-store',
    mode: 'same-origin',
    ...(requestBody
      ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(requestBody) }
      : {}),
  })
  const body = await res.text()
  let data: unknown
  try {
    data = JSON.parse(body)
  } catch {
    throw new Error(res.ok ? 'DSH 返回了无法识别的数据。' : '暂时无法连接 DSH 宿主，请检查插件是否已加载。')
  }
  if (!res.ok) {
    const message =
      data && typeof data === 'object' && 'error' in data && typeof data.error === 'string'
        ? data.error
        : '操作失败'
    throw new Error(message)
  }
  return data as T
}
const css = `
.dy-roam{
  --line:var(--dsw-alias-border-l2,#8893a439);
  --soft:color-mix(in srgb,currentColor 4%,transparent);
  --mute:var(--dsw-alias-label-secondary,light-dark(#656d7b,#adb5c3));
  --act:var(--dsw-alias-accent-primary,#3569de);
  --link:var(--dsw-alias-accent-primary,light-dark(#275ac4,#81aaff));
  container:roam / inline-size;width:100%;min-width:0;max-width:740px;
  font-size:13px;line-height:1.6;overflow-wrap:anywhere;padding-bottom:30px
}
.dy-roam *{box-sizing:border-box}
.dy-roam h2,.dy-roam h3,.dy-roam p{margin:0}
.dy-roam h2{font-size:19px;font-weight:600}.dy-roam h3{font-size:14px;font-weight:600}
.dy-roam .bar{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.dy-roam .grow{flex:1 1 auto;min-width:0;overflow-wrap:anywhere}
.dy-roam .box{margin:16px 0;border:1px solid var(--line);border-radius:14px;padding:18px;display:grid;grid-template-columns:minmax(0,1fr);gap:12px}
.dy-roam .grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(200px,100%),1fr));gap:12px}
.dy-roam .rules{grid-template-columns:repeat(2,minmax(0,1fr))}
.dy-roam .row{border-top:1px solid var(--line);padding-top:12px}
.dy-roam .muted,.dy-roam small{font-size:12px;color:var(--mute);font-weight:400}
.dy-roam button,.dy-roam input,.dy-roam textarea,.dy-roam select{color:inherit;font:inherit;background:transparent;border:1px solid var(--line);border-radius:8px;padding:7px 10px;max-width:100%;min-width:0}
.dy-roam label{display:grid;gap:4px;min-width:0}
.dy-roam input:not([type=checkbox]),.dy-roam select,.dy-roam textarea{width:100%;background:var(--soft)}
.dy-roam input[type=checkbox]{accent-color:var(--act);width:16px;height:16px;margin:0}
.dy-roam select option{background:Canvas;color:CanvasText}
.dy-roam button[role=switch]{display:inline-flex;align-items:center;gap:8px;border:none;padding:6px 0;font-weight:500}
.dy-roam button[role=switch]:before{content:'';width:32px;height:18px;border-radius:12px;background:radial-gradient(circle at 9px 50%,white 6px,transparent 7px) var(--mute)}
.dy-roam button[role=switch][aria-checked=true]:before{background:radial-gradient(circle at 23px 50%,white 6px,transparent 7px) var(--act)}
.dy-roam button{cursor:pointer}
.dy-roam button:hover:not(:disabled){border-color:var(--act)}
.dy-roam button:disabled{opacity:.48;cursor:default}
.dy-roam [role=tablist]{display:flex;flex-wrap:wrap;gap:4px;margin-top:16px;box-shadow:inset 0 -1px var(--line)}
.dy-roam button[role=tab]{position:relative;flex:1 1 120px;display:flex;align-items:center;justify-content:center;gap:7px;white-space:nowrap;padding:11px 8px;border:0;border-radius:7px;color:var(--mute);font-weight:500}
.dy-roam [role=tab]:hover{color:inherit;background:var(--soft)}
.dy-roam [role=tab][aria-selected=true]{color:var(--link);box-shadow:inset 0 -2px currentColor;font-weight:600}
.dy-roam [role=tab]:focus-visible{outline:2px solid var(--act);outline-offset:-3px}
.dy-roam [role=tab][title]:after{content:'';position:absolute;top:6px;right:6px;width:6px;height:6px;background:var(--link);border-radius:50%}
.dy-roam .guide{padding:9px 12px;border-radius:8px;background:var(--soft)}
.dy-roam .jump{border:none;color:var(--link);padding:0}
.dy-roam .jump:hover{text-decoration:underline}
.dy-roam .check{display:flex;gap:8px;align-items:flex-start}
.dy-roam .check input[type=checkbox]{flex-shrink:0;margin-top:2px}
.dy-roam .save{display:grid;gap:8px}
.dy-roam .main{background:var(--act);border-color:transparent;color:white;font-weight:500}
.dy-roam .danger{color:#d84c4c}
.dy-roam button.danger{color:light-dark(#bd2936,#ff858e);border-color:color-mix(in srgb,currentColor 55%,transparent)}
.dy-roam button.danger:hover:not(:disabled){background:color-mix(in srgb,currentColor 10%,transparent);border-color:currentColor}
.dy-roam button.main.danger{background:#c73542;border-color:transparent;color:white}
.dy-roam button.main.danger:hover:not(:disabled){background:#b52936;border-color:transparent}
.dy-roam .tag{display:inline-flex;align-items:center;gap:6px;border-radius:16px;background:var(--soft);padding:3px 10px;font-size:12px}
.dy-roam .tag:before{display:block;content:'';width:7px;height:7px;background:currentColor;border-radius:50%}
.dy-roam .success{color:#13a178}
.dy-roam textarea{resize:vertical;line-height:1.65}
.dy-roam .numbers{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:12px;padding:14px 16px;background:var(--soft);border-radius:10px}
.dy-roam .feed-numbers{grid-template-columns:repeat(auto-fit,minmax(76px,1fr))}
.dy-roam .numbers strong{display:block;font-size:20px;font-weight:600;font-variant-numeric:tabular-nums}
.dy-roam .log{display:grid;grid-template-columns:auto 1fr;gap:16px;align-items:baseline}
.dy-roam .log small{font-variant-numeric:tabular-nums}
.dy-roam .empty{text-align:center;padding:20px 0}
.dy-roam .browser-settings button[aria-expanded]{border:0;padding:0;width:100%;text-align:left;font-weight:500}
.dy-roam .browser-settings button[aria-expanded]:hover{color:var(--link)}
.dy-roam .browser-settings button[aria-expanded] small{text-align:right}
.dy-roam .browser-fields{display:grid;gap:10px;grid-template-columns:minmax(0,1fr);margin-top:12px}
.dy-roam .picker{display:grid;gap:10px;background:var(--soft);border-radius:10px;padding:12px;grid-template-columns:minmax(0,1fr)}
.dy-roam .picker .bar{gap:14px}
.dy-roam .choices{max-height:245px;overflow:auto;overscroll-behavior:contain}
.dy-roam .choices label{display:flex;align-items:center;gap:10px;padding:9px 6px;border-radius:6px}
.dy-roam .choices label:has(input:enabled){cursor:pointer}
.dy-roam .choices label:has(input:disabled){color:var(--mute)}
.dy-roam .choices label:has(input:enabled):hover{background:var(--soft)}
.dy-roam .choices label:has(input:checked:enabled){background:color-mix(in srgb,var(--act) 9%,transparent)}
.dy-roam .choices input,.dy-roam .choices label>small{flex-shrink:0}
@container roam (max-width:510px){
  .dy-roam [role=tab] svg{display:none}
  .dy-roam [role=tablist]{gap:0}
  .dy-roam button[role=tab]{font-size:12px;padding:11px 3px}
  .dy-roam .box{padding:14px}
  .dy-roam .numbers{grid-template-columns:repeat(2,minmax(0,1fr))}
}
.dy-roam .bubble{background:var(--soft);padding:10px 14px;border-radius:10px;white-space:pre-wrap;user-select:text}
.dy-roam button.assist{display:inline-flex;align-items:center;gap:5px;color:var(--link)}
.dy-roam .writer{display:grid;grid-template-columns:minmax(0,1fr);gap:10px;padding:12px;border-radius:10px;background:color-mix(in srgb,var(--act) 6%,transparent)}
.dy-roam .writer textarea,.dy-roam .writer .bubble{background:Canvas;color:CanvasText}
.dy-roam .writer .preview-label{color:var(--link);margin-bottom:5px;font-weight:500}
.dy-roam .writer small{flex-basis:220px}
.dy-roam .notice{position:sticky;top:0;z-index:1;background:Canvas;color:CanvasText;border:1px solid var(--line);border-radius:9px;margin-top:8px;padding:10px}
.dy-roam .notice .grow{flex-basis:250px}
.dy-roam .notice .bar{margin-left:auto}
.dy-roam .takeover{display:grid;gap:4px;padding:10px 12px;border-left:3px solid var(--act);border-radius:6px;background:color-mix(in srgb,var(--act) 7%,transparent)}
.dy-roam .feed-window{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr) auto;gap:12px;align-items:end}
.dy-roam .updates{display:grid;gap:5px}
.dy-roam .updates button{padding:4px 10px}
.dy-roam .new-release{margin-top:5px}
.dy-roam .updates .notes-toggle{color:var(--link);border:0;padding:0;font-size:12px}
.dy-roam .release-notes,.dy-roam .updates code{padding:10px 12px;border:1px solid var(--line);border-radius:9px;flex:0 0 100%;min-width:0}
.dy-roam .release-notes select{width:auto;padding:3px 8px}
.dy-roam .release-notes [role=status]{margin-top:6px;white-space:pre-wrap;max-height:240px;overflow:auto;user-select:text}
.dy-roam .updates code{user-select:all;font-size:12px;background:var(--soft)}
`
const time = (t: number) => new Date(t).toLocaleTimeString('zh-CN', { hour12: false })
function Icon({ size = 18, active }: { size?: number; active?: boolean }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      aria-hidden="true"
      fill="none"
      stroke="currentColor"
      strokeWidth={active ? 2 : 1.7}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M21 11a9 9 0 0 1-9 9H4l1.6-3A9 9 0 1 1 21 11Z" />
      <path d="M9 13v-3m3 5V7m3 6v-3" />
    </svg>
  )
}
type Run = (data: object, success?: string) => Promise<boolean>
type Notice =
  | { kind: 'error' | 'success'; text: string }
  | { kind: 'logout'; account: string }
  | { kind: 'forget'; revision: number; friend?: Choice }
  | { kind: 'feedClear'; revision: number }
export function Panel({ updates }: { updates: Updates }) {
  const takeoverHint = React.useId()
  const replyHint = React.useId()
  const memoryHint = React.useId()
  const updateState = React.useSyncExternalStore(updates.subscribe, updates.getSnapshot)
  const installing = updateState.phase === 'installing'
  const [v, view] = React.useState<View>()
  const [s, edit] = React.useState({ ...defaults })
  const [browserDraft, editBrowser] = React.useState<BrowserDraft>()
  const revision = React.useRef(-1)
  const [tab, setTab] = React.useState<Tab>('account')
  const dirty = React.useRef(new Set<Tab>())
  const [cat, catalog] = React.useState<Catalog>({ workspaces: [], models: [] })
  const [efforts, setEfforts] = React.useState<Choice[]>([])
  const [statsRange, setStatsRange] = React.useState<StatsRange>('24h')
  const [stats, setStats] = React.useState<StatsSummary>({
    received: 0,
    sent: 0,
    calls: 0,
    tokens: 0,
    feed: { videos: 0, likes: 0, favorites: 0, comments: 0, shares: 0, failures: 0 },
  })
  const [statsError, setStatsError] = React.useState('')
  const [notice, setNotice] = React.useState<Notice>()
  const report = (text: string) => setNotice({ kind: 'error', text })
  const error = notice?.kind === 'error' ? notice.text : ''
  const [busy, loading] = React.useState(false)
  const [input, question] = React.useState('')
  const [answer, reply] = React.useState('')
  const writer = usePersonaWriter(s, v?.account, (request) => call({ op: 'writePersona', ...request }))
  React.useEffect(() => reply(''), [s.role, s.aiName, s.markFirstReply, s.persona])
  const sequence = React.useRef(0)
  const accept = (data: View, reset = false) => {
    view(data)
    if (reset || (!dirty.current.size && revision.current !== data.revision)) {
      dirty.current.clear()
      edit(data.settings)
      revision.current = data.revision
    }
  }
  const update = <K extends keyof Settings>(k: K, value: Settings[K]) => {
    dirty.current.add(tab)
    edit((prev) => ({ ...prev, [k]: value }))
    if (notice?.kind === 'success') setNotice(undefined)
  }
  const refresh = () =>
    call<Catalog>({ op: 'catalog' })
      .then(catalog)
      .catch((e) => report(e.message))
  React.useEffect(() => {
    let done = false,
      timer: number
    const poll = async () => {
      const current = sequence.current
      try {
        const data = await call<View>()
        if (!done && current === sequence.current) accept(data)
      } catch {
        if (!done) report('暂时无法连接 DSH 宿主，请检查插件是否已加载。')
      }
      if (!done) timer = window.setTimeout(poll, 2000)
    }
    void poll()
    void refresh()
    return () => {
      done = true
      window.clearTimeout(timer)
    }
  }, [])
  React.useEffect(() => {
    let done = false
    setEfforts([])
    if (s.model && s.provider)
      void call<Choice[]>({ op: 'efforts', model: s.model, provider: s.provider })
        .then((list) => {
          if (!done) setEfforts(list)
        })
        .catch(() => {
          if (!done) report('无法读取该模型的思考强度。')
        })
    return () => {
      done = true
    }
  }, [s.model, s.provider])
  React.useEffect(() => {
    if (tab !== 'logs') return
    let done = false
    let timer = 0
    const load = async () => {
      try {
        const next = await call<StatsSummary>({ op: 'statistics', range: statsRange })
        if (!done) {
          setStats(next)
          setStatsError('')
        }
      } catch (e) {
        if (!done) setStatsError((e as Error).message)
      }
    }
    void load()
    timer = window.setInterval(load, 5000)
    return () => {
      done = true
      window.clearInterval(timer)
    }
  }, [tab, statsRange])
  const run: Run = async (data, success = '') => {
    const { op } = data as { op: string }
    sequence.current++
    loading(true)
    setNotice(undefined)
    try {
      const next = await call<View>(data)
      sequence.current++
      accept(next, op === 'configure' || op === 'logout')
      if (op === 'setBrowser' || op === 'logout') editBrowser(undefined)
      if ((op === 'stop' || op === 'prepareUpdate') && next.phase !== 'stopped')
        throw new Error('专用浏览器尚未关闭，请重试。')
      if (op === 'logout') {
        writer.edit(undefined)
        reply('')
        question('')
      }
      if (success) setNotice({ kind: 'success', text: success })
      return true
    } catch (e) {
      report((e as Error).message)
      return false
    } finally {
      loading(false)
    }
  }
  const tryChat = async () => {
    loading(true)
    setNotice(undefined)
    reply('')
    try {
      const d = await call<{ action: string; text?: string }>({ op: 'trial', settings: s, input })
      reply(d.text ?? (d.action === 'skip' ? '这条消息可以不回复。' : '这条消息建议由本人处理。'))
    } catch (e) {
      report((e as Error).message)
    } finally {
      loading(false)
    }
  }
  const openLogFile = async () => {
    loading(true)
    setNotice(undefined)
    try {
      await call({ op: 'openLogs' })
      setNotice({ kind: 'success', text: '已打开运行记录日志文件。' })
    } catch (e) {
      report((e as Error).message)
    } finally {
      loading(false)
    }
  }
  if (!v) return <div role="status">{error || '正在连接抖音漫游…'}</div>
  const running = v.phase === 'running'
  const ready = v.phase === 'ready'
  const connecting = v.phase === 'starting' || v.phase === 'restoring'
  const active = v.phase === 'manual' || v.phase === 'manualLogin'
  const stopped = v.phase === 'stopped' && !!v.account
  const login = needsLogin(v.phase, v.account)
  const confirmLogout = notice?.kind === 'logout' && notice.account === v.account
  const forget = notice?.kind === 'forget' && notice.revision === v.revision ? notice : undefined
  const feedClear = notice?.kind === 'feedClear' && notice.revision === v.revision
  const confirm = confirmLogout || forget || feedClear
  const message = notice?.kind === 'success' ? notice.text : ''
  const connectLabel =
    v.phase === 'manual' ? '恢复后台' : v.phase === 'unconfirmed' ? '重新核对账号' : '开始抖音漫游'
  const historyHint = '接管期间的对话只用作上下文，不补发。'
  const resumeHint = '核对原账号后会恢复自动回复。' + historyHint
  const modelIndex = cat.models.findIndex((m) => m.provider === s.provider && m.id === s.model)
  const canPreview = modelIndex >= 0 && cat.workspaces.some((w) => w.id === s.workspace)
  const changed = dirty.current.size > 0
  const pendingBrowser = !!browserDraft && !v.activeBrowser && !active
  const selectTab = (next: Tab) => {
    if (next === tab) return
    setNotice(undefined)
    setTab(next)
  }
  const groups = v.groups ?? []
  const contacts = [...v.friends, ...groups]
  const hasReplyTarget = contacts.some((f) => f.enabled)
  const pendingChats = v.uncertain.filter(
    (id) => !v.withDraft?.includes(id) && !v.waiting?.includes(id) && !v.retrying?.includes(id),
  )
  const goTo = (target: Tab, label: string) => (
    <button type="button" className="jump" onClick={() => selectTab(target)}>
      {label}
    </button>
  )
  const links = (ids: string[]) => (
    ids.length ? goTo('contacts', '查看指定会话') : null
  )
  const connectionHint = (
    <>
      {active
        ? '接管期间，AI 回复已暂停。关闭专用窗口后自动恢复后台连接。'
        : connecting
          ? v.note || '正在连接后台，请稍候。'
          : stopped
            ? '漫游已停止。请先开始抖音漫游。'
            : v.phase === 'error' && v.note
              ? v.note
              : '请先登录抖音账号并连接后台。'}
      {v.resumeAfterTakeover && resumeHint}
      {!connecting && goTo('account', '前往账号登录')}
    </>
  )
  const numeric = (k: 'takeover' | 'merge', label: string, min: number, max: number) => (
    <label>
      {label}
      <input
        type="number"
        min={min}
        max={max}
        value={s[k]}
        onChange={(e) => update(k, Number(e.target.value))}
      />
    </label>
  )
  return (
    <section className="dy-roam">
      <style>{css}</style>
      <UpdateHeader
        updates={updates}
        state={updateState}
        phase={v.phase}
        autoReply={v.autoReply}
        busy={busy || writer.writing}
        changed={changed || !!browserDraft}
        stop={() => run({ op: 'prepareUpdate' })}
      />
      <div inert={installing}>
        <SettingsTabs
          current={tab}
          onSelect={selectTab}
          dirty={browserDraft ? new Set<Tab>([...dirty.current, 'account']) : dirty.current}
        >
          {(error || message || busy || confirm) && (
            <div className="notice bar" role={error || confirm ? 'alert' : 'status'}>
              {confirm ? (
                <>
                  <span className="grow">
                    {forget ? (
                      <>
                        {forget.friend
                          ? `将清空与「${forget.friend.name}」（尾号 ${forget.friend.id.slice(-6)}）的本机记忆`
                          : '将清空当前账号的全部本机记忆，包括已移除的好友和群聊'}
                        ，并取消相应的待发回复。此操作无法撤销，不影响抖音聊天记录，也不会删除 DSH 附件。
                      </>
                    ) : feedClear ? (
                      '将清空当前账号的刷流上下文、作品去重记录和最近刷流列表。此操作无法撤销，不影响好友和群聊记忆。'
                    ) : (
                      '将关闭专用浏览器，清除本机登录、好友名单、群聊名单和账号设置。保留本机聊天记忆和浏览器选择。此操作无法撤销，不影响其他设备。'
                    )}
                  </span>
                  <div className="bar">
                    <button
                      className="main danger"
                      disabled={busy}
                      onClick={() => {
                        if (feedClear) return run({ op: 'clearFeedMemory', revision: v.revision }, '已清空当前账号的刷流记忆')
                        if (!forget) return run({ op: 'logout' })
                        const { friend, revision } = forget
                        return friend
                          ? run(
                              {
                                op: isGroup(friend.id) ? 'group' : 'friend',
                                id: friend.id,
                                action: 'forget',
                                revision,
                              },
                              isGroup(friend.id) ? '已清空这个群的本机记忆' : '已清空这位好友的本机记忆',
                            )
                          : run({ op: 'forgetAll', revision }, '已清空当前账号的全部本机记忆')
                      }}
                    >
                      {feedClear || forget ? '确认清空' : '确认清除并退出'}
                    </button>
                    <button autoFocus onClick={() => setNotice(undefined)}>
                      取消
                    </button>
                  </div>
                </>
              ) : (
                <>
                  <span className={'grow ' + (error ? 'danger' : '')}>
                    {error || (busy ? '正在处理…' : message)}
                  </span>
                  {!busy && <button onClick={() => setNotice(undefined)}>关闭</button>}
                </>
              )}
            </div>
          )}
          {tab === 'account' && (
            <div className="box">
              <div className="bar">
                <h3 className="grow">{v.account || '连接抖音账号'}</h3>
                {v.account && (
                  <button
                    className="danger"
                    disabled={busy}
                    onClick={() =>
                      setNotice(confirmLogout ? undefined : { kind: 'logout', account: v.account })
                    }
                  >
                    退出 / 换号
                  </button>
                )}
              </div>
              {active ? (
                <div className="takeover" role="status">
                  <strong>接管期间，AI 回复已暂停</strong>
                  <p>
                    {v.note}直接关闭专用窗口后自动恢复后台连接。
                    {v.resumeAfterTakeover ? resumeHint : 'AI 回复保持暂停。'}
                  </p>
                  <p>点击下方「停止抖音漫游」会保留登录，不再自动恢复后台。</p>
                </div>
              ) : (
                <p role={v.phase === 'verify' ? 'alert' : 'status'}>
                  {ready && v.autoReply
                    ? v.note
                    : ready || running
                      ? '账号已登录，后台已连接。'
                      : login && !v.account && v.phase === 'stopped'
                        ? '在专用浏览器窗口中完成扫码和验证，关窗后自动连接后台。'
                        : v.note}
                  {v.resumeAfterTakeover && resumeHint}
                </p>
              )}
              <div className="bar" role="group" aria-label="抖音漫游总控">
                {!running &&
                  !ready &&
                  !connecting &&
                  (login ? (
                    <button
                      className="main"
                      disabled={busy || pendingBrowser}
                      onClick={() => run({ op: 'manual' })}
                    >
                      {v.phase === 'verify' ? '打开浏览器验证' : '打开浏览器登录'}
                    </button>
                  ) : v.phase === 'manualLogin' ? null : (
                    <button
                      className="main"
                      disabled={busy || pendingBrowser}
                      onClick={() => run({ op: 'connect' })}
                    >
                      {connectLabel}
                    </button>
                  ))}
                {(v.phase !== 'stopped' || v.roaming) && (
                  <button className="main danger" onClick={() => run({ op: 'stop' })}>
                    停止抖音漫游
                  </button>
                )}
                {!active && !login && !connecting && (
                  <button
                    aria-describedby={running ? takeoverHint : undefined}
                    disabled={busy || pendingBrowser}
                    onClick={() => run({ op: 'manual' })}
                  >
                    人工接管
                  </button>
                )}
              </div>
              {running && (
                <small id={takeoverHint}>接管会暂停 AI 回复并取消待发内容。关窗后自动恢复。{historyHint}</small>
              )}
              {stopped && v.autoReply && <small>再次开始漫游时，核对原账号和模型后会恢复自动回复。</small>}
              {pendingBrowser && <small>请先在高级设置中保存或放弃浏览器更改，再启动专用浏览器。</small>}
              <small className="row">
                独立浏览器 · 后台静音{v.checked ? ' · 上次核对 ' + time(v.checked) : ''}
                {v.account && (v.roaming ? ' · 重启 DSH 后自动开始漫游' : ' · 重启 DSH 后保持停止')}
              </small>
              <BrowserSettings
                view={v}
                busy={busy || connecting}
                draft={browserDraft}
                edit={(value) => {
                  editBrowser(value)
                  setNotice(undefined)
                }}
                save={(value) => run({ op: 'setBrowser', ...value }, '浏览器设置已保存。')}
              />
            </div>
          )}
          {tab === 'config' && (
            <div className="box">
              <div className="bar">
                <h3 className="grow">工作区与模型</h3>
                <button onClick={refresh}>刷新列表</button>
              </div>
              <label>
                工作区
                <select value={s.workspace} onChange={(e) => update('workspace', e.target.value)}>
                  <option value="">选择工作区</option>
                  {cat.workspaces.map((w) => (
                    <option key={w.id} value={w.id}>
                      {w.name}
                    </option>
                  ))}
                </select>
              </label>
              <div className="grid">
                <label>
                  提供方 / 模型
                  <select
                    value={modelIndex}
                    onChange={(e) => {
                      const m = cat.models[Number(e.target.value)]
                      update('provider', m?.provider ?? '')
                      update('model', m?.id ?? '')
                      update('effort', '')
                    }}
                  >
                    <option value={-1}>选择模型</option>
                    {cat.models.map((m, i) => (
                      <option key={i} value={i}>
                        {m.providerName} / {m.name}
                        {m.vision ? ' · 支持图片' : ''}
                      </option>
                    ))}
                  </select>
                </label>
                {!!efforts.length && (
                  <label>
                    思考强度
                    <select value={s.effort} onChange={(e) => update('effort', e.target.value)}>
                      <option value="">模型默认</option>
                      {efforts.map((e) => (
                        <option key={e.id} value={e.id}>
                          {e.name}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
              </div>
              {cat.models[modelIndex]?.vision === false && (
                <small>
                  当前模型不支持图片输入。仍能使用表情名称、语音转写和分享作品的抖音 AI
                  总结、文案、字幕、弹幕、评论及互动数据。看不到的画面由模型结合上文接话。
                </small>
              )}
              <small>只使用模型聊天能力，不向好友开放工作区文件、命令、技能或其他会话。</small>
              <h3 className="row">角色与性格</h3>
              <div className="grid">
                <label>
                  账号角色
                  <select
                    value={s.role}
                    disabled={busy}
                    onChange={(e) => update('role', e.target.value as Settings['role'])}
                  >
                    <option value="owner">账号主人 · AI 专用小号</option>
                    <option value="assistant">AI 助手 · 本人常用号</option>
                  </select>
                </label>
                {s.role === 'owner' && (
                  <label>
                    AI 的名字
                    <input
                      aria-label="AI 的名字"
                      placeholder="选填，留空则不设名字"
                      autoComplete="off"
                      disabled={busy}
                      maxLength={maxAiNameLength}
                      value={s.aiName}
                      onChange={(e) => update('aiName', e.target.value)}
                    />
                  </label>
                )}
              </div>
              {s.role === 'assistant' ? (
                <>
                  <small>AI 帮你代回消息。好友问起身份时，会说明自己是你的 AI 助手。</small>
                  <label className="check">
                    <input
                      type="checkbox"
                      checked={s.markFirstReply}
                      disabled={busy}
                      onChange={(e) => update('markFirstReply', e.target.checked)}
                    />
                    <span>首次回复每位好友或每个群时，在开头加上「{assistantLabel}」</span>
                  </label>
                </>
              ) : (
                <small>AI 以账号主人的身份聊天，回复不加助手前缀。名字只用于聊天，不会修改抖音昵称。</small>
              )}
              <PersonaEditor
                writer={writer}
                value={s.persona}
                onChange={(value) => update('persona', value)}
                available={canPreview}
                busy={busy}
              />
              <div className="bar" style={{ flexWrap: 'nowrap' }}>
                <input
                  placeholder="模拟一条好友消息"
                  aria-label="模拟消息"
                  maxLength={1500}
                  value={input}
                  onChange={(e) => question(e.target.value)}
                />
                <button
                  style={{ flexShrink: 0 }}
                  disabled={busy || writer.writing || !input.trim() || !s.persona.trim() || !canPreview}
                  onClick={tryChat}
                >
                  试聊
                </button>
              </div>
              <small>
                试聊使用当前表单和真实模型，会消耗额度，不会发到抖音。
                {firstReplyPrefix(s) && '试聊按首次回复预览，不影响好友的标记记录。'}
              </small>
              {answer && <div className="bubble">{answer}</div>}
            </div>
          )}
          {tab === 'contacts' && (
            <div className="box">
              <div className="bar">
                <h3 className="grow">
                  指定会话 <small>{v.friends.length} 位好友 · {groups.length} 个群聊</small>
                </h3>
                {v.account && (
                  <button disabled={busy} onClick={() => setNotice({ kind: 'forget', revision: v.revision })}>
                    清空全部记忆
                  </button>
                )}
              </div>
              <p className="muted">
                每个好友和群聊可分别允许自动回复及自动刷流分享。移除会话会保留本机记忆，重新添加后可接着聊。
              </p>
              {ready || running ? (
                <div className="grid">
                  <div>
                    <h3>好友</h3>
                    <FriendPicker
                      key={'friends:' + v.account + ':' + v.revision}
                      friends={v.friends}
                      busy={busy}
                      revision={v.revision}
                      load={() => call<MutualList>({ op: 'mutuals', revision: v.revision })}
                      run={run}
                    />
                  </div>
                  <div>
                    <h3>群聊</h3>
                    <FriendPicker
                      key={'groups:' + v.account + ':' + v.revision}
                      group
                      friends={groups}
                      busy={busy}
                      revision={v.revision}
                      load={() => call<MutualList>({ op: 'groups', revision: v.revision })}
                      run={run}
                    />
                  </div>
                </div>
              ) : (
                <p className="guide">{connectionHint}</p>
              )}
              {contacts.map((f) => {
                const group = isGroup(f.id)
                const action = (action: 'resume' | 'remove') =>
                  run(
                    group
                      ? { op: 'group', id: f.id, action, revision: v.revision }
                      : { op: 'friend', id: f.id, action },
                  )
                const pending = v.uncertain.includes(f.id)
                const held = f.enabled && f.until > 0
                const status = v.retrying?.includes(f.id)
                  ? pending
                    ? group
                      ? '正在自动恢复群聊，随后核对发送结果，不会重发。'
                      : '正在自动恢复单聊，随后核对发送结果，不会重发。'
                    : group
                      ? '正在自动复查，核对群聊后会检查漏回的消息。'
                      : '正在自动复查，确认互关和单聊后会检查漏回的消息。'
                  : v.withDraft?.includes(f.id)
                    ? '输入框有未发送的草稿，请先处理。草稿清空后自动复查。'
                    : pending
                      ? running
                        ? '正在自动复查发送结果，随后继续回复新消息，不会重发。'
                        : '恢复运行后自动复查发送结果，不会重发。'
                      : !f.enabled
                        ? '自动回复已关闭。'
                        : held
                          ? f.until > Date.now()
                            ? '本人接管，' + time(f.until) + ' 复查'
                            : '本人接管，等待复查'
                          : v.waiting?.includes(f.id)
                            ? group
                              ? '正在等待群聊加载，核对完成前不会回复。'
                              : '正在等待单聊加载，核对完成前不会回复。'
                            : ''
                return (
                  <div className="bar row" key={f.id}>
                    <div className="grow">
                      <strong>{f.name}</strong> <small>{group ? '群聊' : '好友'}</small>{' '}
                      <small>
                        {f.members ? f.members + ' 人 · ' : ''}…{f.id.slice(-6)}
                      </small>
                      {status && <p className="muted">{status}</p>}
                    </div>
                    <label className="check">
                      <input
                        type="checkbox"
                        aria-label={`允许对${f.name}自动回复`}
                        checked={f.enabled}
                        disabled={busy || pending}
                        onChange={(e) =>
                          run({
                            op: 'contactPermission',
                            id: f.id,
                            permission: 'reply',
                            enabled: e.target.checked,
                            revision: v.revision,
                          })
                        }
                      />
                      <span>自动回复</span>
                    </label>
                    <label className="check">
                      <input
                        type="checkbox"
                        aria-label={`允许向${f.name}分享作品`}
                        checked={!!f.shareEnabled}
                        disabled={busy}
                        onChange={(e) =>
                          run({
                            op: 'contactPermission',
                            id: f.id,
                            permission: 'share',
                            enabled: e.target.checked,
                            revision: v.revision,
                          })
                        }
                      />
                      <span>允许分享</span>
                    </label>
                    {!pending && held && (
                      <button disabled={busy} onClick={() => action('resume')}>
                        提前恢复
                      </button>
                    )}
                    <button
                      disabled={busy}
                      onClick={() => setNotice({ kind: 'forget', revision: v.revision, friend: f })}
                    >
                      清空记忆
                    </button>
                    <button disabled={busy} onClick={() => action('remove')}>
                      移除
                    </button>
                  </div>
                )
              })}
            </div>
          )}
          {tab === 'feed' && (
            <>
              <div className="box">
                <div className="bar">
                  <div className="grow">
                    <h3>推荐流自动刷流</h3>
                    <p className="muted">在指定时间窗内读取推荐视频，先用抖音 AI 总结，缺少总结时固定抽取 20 帧，再由所选模型决定互动。</p>
                  </div>
                  {v.feed.running && (
                    <button type="button" disabled={busy} onClick={() => run({ op: 'stopFeed' }, '已停止本时间窗的自动刷流')}>
                      停止本次刷流
                    </button>
                  )}
                </div>
                <div className="grid">
                  {s.feedWindows.map((window, index) => (
                    <div className="feed-window" key={index}>
                      <label>
                        开始时间
                        <input
                          aria-label={`第 ${index + 1} 个时间段开始时间`}
                          type="time"
                          value={window.from}
                          onChange={(e) =>
                            update(
                              'feedWindows',
                              s.feedWindows.map((item, i) => (i === index ? { ...item, from: e.target.value } : item)),
                            )
                          }
                        />
                      </label>
                      <label>
                        结束时间
                        <input
                          aria-label={`第 ${index + 1} 个时间段结束时间`}
                          type="time"
                          value={window.to}
                          onChange={(e) =>
                            update(
                              'feedWindows',
                              s.feedWindows.map((item, i) => (i === index ? { ...item, to: e.target.value } : item)),
                            )
                          }
                        />
                      </label>
                      <button
                        type="button"
                        aria-label={`移除第 ${index + 1} 个时间段`}
                        disabled={busy}
                        onClick={() => update('feedWindows', s.feedWindows.filter((_, i) => i !== index))}
                      >
                        移除
                      </button>
                    </div>
                  ))}
                  <button
                    type="button"
                    disabled={busy || s.feedWindows.length >= 12}
                    onClick={() => update('feedWindows', [...s.feedWindows, { from: '', to: '' }])}
                  >
                    添加时间段
                  </button>
                </div>
                <div className="grid">
                  <label>
                    每个时间窗最多处理视频数
                    <input
                      type="number"
                      min={0}
                      max={100000}
                      value={s.feedMaxVideos || ''}
                      placeholder="不限制"
                      onChange={(e) => update('feedMaxVideos', Number(e.target.value) || 0)}
                    />
                  </label>
                  <label>
                    作品去重保留天数
                    <input
                      type="number"
                      min={1}
                      max={3650}
                      value={s.feedDedupDays}
                      onChange={(e) => update('feedDedupDays', Number(e.target.value))}
                    />
                  </label>
                </div>
                <small>
                  可添加多个时间段，任一完整时间段内都会运行。删除全部时间段或时间未填写完整时自动刷流停用。视频数量上限留空或填 0 时，会一直处理到当前时间段结束。起止时间相同表示全天运行，支持跨午夜时间段。
                </small>
              </div>
              <div className="box">
                <h3>允许模型执行的互动</h3>
                <div className="grid rules">
                  {([
                    ['feedLike', '点赞', '允许模型逐条决定是否点赞，已点赞作品不会重复点击。'],
                    ['feedFavorite', '收藏', '允许模型逐条决定是否收藏，已收藏作品不会重复点击。'],
                    ['feedComment', '评论', '允许模型生成并直接发布一条不超过 100 字的评论。'],
                  ] as const).map(([key, label, hint]) => (
                    <label className="check" key={key}>
                      <input type="checkbox" checked={s[key]} onChange={(e) => update(key, e.target.checked)} />
                      <span>{label}<small>{hint}</small></span>
                    </label>
                  ))}
                </div>
                <small>评论默认关闭。分享权限在每个指定会话中单独配置。</small>
              </div>
            </>
          )}
          {tab === 'reply' && (
            <>
              <div className="box">
                <div className="bar">
                  <div className="grow">
                    <h3>好友私信与群聊</h3>
                    <p className="muted">
                      仅回复指定好友和群聊的新消息。支持文字、表情、语音转文字、图片和视频画面。
                    </p>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={v.autoReply}
                    aria-describedby={replyHint + ' ' + memoryHint}
                    disabled={
                      !v.autoReply && (!ready || busy || changed || !s.workspace || !s.model || !hasReplyTarget)
                    }
                    onClick={() => run({ op: v.autoReply ? 'pause' : 'start' })}
                  >
                    自动回复
                  </button>
                </div>
                {running && !!v.retrying?.length && (
                  <p className="guide" role="status">
                    有 {v.retrying.length}{' '}
                    {v.retrying.some(isGroup) ? '个会话正在自动复查' : '位好友正在自动复查'}，其他会话照常运行。
                    {links(v.retrying)}
                  </p>
                )}
                {running && !!v.waiting?.length && (
                  <p className="guide" role="status">
                    有 {v.waiting.length} {v.waiting.some(isGroup) ? '个会话正在加载' : '位好友的单聊正在加载'}
                    ，核对完成后自动恢复。
                    {links(v.waiting)}
                  </p>
                )}
                {running && !!v.withDraft?.length && (
                  <p className="guide" role="status">
                    有 {v.withDraft.length}{' '}
                    {v.withDraft.some(isGroup) ? '个会话的输入框里有草稿' : '位好友的输入框里有草稿'}
                    ，处理后自动复查。
                    {links(v.withDraft)}
                  </p>
                )}
                {!!pendingChats.length && (
                  <p className="guide" role="status">
                    有 {pendingChats.length}{' '}
                    {pendingChats.some(isGroup) ? '个会话的发送结果待核对' : '位好友的发送结果待核对'}，
                    {running ? '正在自动复查' : '恢复运行后自动复查'}，不会重发。
                    {links(pendingChats)}
                  </p>
                )}
                {!running &&
                  (stopped && v.autoReply ? (
                    <p className="guide">
                      漫游已停止，当前不会回复。再次开始漫游后会恢复自动回复，你也可以现在关闭开关。
                      {goTo('account', '前往账号登录')}
                    </p>
                  ) : !ready ? (
                    <p className="guide">{connectionHint}</p>
                  ) : v.autoReply ? (
                    <p className="guide" role="status">
                      {v.note}{' '}
                      {hasReplyTarget ? (
                        goTo('config', '查看运行配置')
                      ) : (
                        <>
                          {goTo('contacts', '查看指定会话')}
                        </>
                      )}
                    </p>
                  ) : changed ? (
                    <p className="guide">请先保存设置或放弃更改，再开启自动回复。</p>
                  ) : !s.workspace || !s.model ? (
                    <p className="guide">请先选择工作区和模型。 {goTo('config', '前往运行配置')}</p>
                  ) : !hasReplyTarget && !v.uncertain.length ? (
                    <p className="guide">
                      {v.friends.length ? '暂无可回复的会话，请检查名单。' : '请先添加互关好友或群聊。'}{' '}
                      {goTo('contacts', '前往指定会话')}
                    </p>
                  ) : null)}
                <small id={replyHint}>
                  开启后，AI 会直接发送回复。当前账号的开关只由你手动更改。临时中断或重启 DSH
                  后会自动核对漏掉的消息。私聊会合并回复漏掉的来信，群聊会优先补回点名。手动暂停和接管期间的消息不补发。打开会话可能改变已读状态，请遵守平台规则并确保已获授权。
                </small>
                <small id={memoryHint} className="row">
                  每位好友、每个群聊的聊天记忆相互独立。来信和记忆（含摘要及暂停期间的对话）会发送给所选模型提供方。
                  来信中引用的历史文字和媒体也会参与本轮回复。内置表情优先使用名称。识别收藏表情、图片和视频画面需要支持图片输入的模型。动图最多按顺序提取
                  8 帧。DSH
                  会在本机保存并提交表情图、图片预览、动图帧和视频抽帧，视频不含声音。播放可能留下观看记录。
                  模型可读取视频字幕。分享作品优先使用抖音 AI
                  总结，取不到时才尝试抽帧。作品文案、点赞量、评论量、收藏量、分享量和筛选出的弹幕、评论也会交给模型。纯文字模型也会打开作品页。AI
                  总结和观众观点仅供参考。
                  视频打不开时由模型结合上文接话。确认回复后，实际提供的画面数量、文字来源及有效的动图和视频摘要会记入当前会话的聊天记忆。
                  语音使用抖音自带的「转文字」，只把转写文字交给模型，不播放或上传音频。新消息的语音转写会记入聊天记忆。
                  转写失败、方言或意思不清时，由所选模型结合上文和设定的语气决定怎么回复。接近上下文上限时，DSH
                  会将早期对话发给摘要模型提供方进行压缩，消耗模型额度。
                  原文和摘要以明文保存在本机，可在「指定会话」中手动清空。清空记忆不会删除 DSH
                  附件。
                </small>
              </div>
              <div className="box">
                <h3>回复规则</h3>
                <div className="grid rules">
                  {numeric('merge', '合并连发（秒）', 0, 12)}
                  {numeric('takeover', '本人接管（分钟）', 1, 1440)}
                </div>
                <small>
                  合并连发仅适用于私聊。检测到本人发言后，只暂停对应的会话。到期时复查，若你又发了消息，从最后一次发言重新计时。恢复时只补充上下文，不补发回复。
                </small>
              </div>
            </>
          )}
          {(tab === 'config' || tab === 'reply' || tab === 'feed' || tab === 'logs') && (
            <div className="save">
              {tab !== 'logs' && !s.persona.trim() && (
                <small>请在「运行配置」中填写性格，或采用 AI 生成的性格。</small>
              )}
              {s.role !== v.settings.role && <small>保存新角色会取消待发回复，保留原有的对话记忆。</small>}
              <div className="bar">
                <span className="muted grow">
                  {changed &&
                    (dirty.current.size > 1
                      ? '多项设置 · '
                      : dirty.current.has('config')
                        ? '运行配置 · '
                        : dirty.current.has('logs')
                          ? '统计 · '
                          : dirty.current.has('feed')
                            ? '自动刷流 · '
                          : '自动回复 · ')}
                  {!changed
                    ? '设置已同步'
                    : running
                      ? '保存会取消待发回复，重新核对后自动继续'
                      : v.autoReply
                        ? '保存后保留自动回复开关'
                        : '有未保存的修改'}
                </span>
                {changed && (
                  <button
                    disabled={busy}
                    onClick={() => {
                      writer.edit(undefined)
                      accept(v, true)
                    }}
                  >
                    放弃更改
                  </button>
                )}
                <button
                  className="main"
                  disabled={!changed || busy || (tab !== 'logs' && !s.persona.trim())}
                  onClick={() =>
                    run({ op: 'configure', settings: s, revision: revision.current }, '设置已保存')
                  }
                >
                  保存设置
                </button>
              </div>
            </div>
          )}
          {tab === 'logs' && (
            <>
              <div className="box">
                <div className="bar">
                  <h3 className="grow">运行统计</h3>
                  <label>
                    统计范围
                    <select value={statsRange} onChange={(e) => setStatsRange(e.target.value as StatsRange)}>
                      <option value="24h">近24小时</option>
                      <option value="3d">近3天</option>
                      <option value="7d">近7天</option>
                    </select>
                  </label>
                </div>
                <div className="numbers">
                  {Object.entries({
                    收到消息: stats.received,
                    已回复: stats.sent,
                    模型调用: stats.calls,
                    'Token 用量': stats.tokens,
                  }).map(([label, n]) => (
                    <div key={label}>
                      <small>{label}</small>
                      <strong>{n.toLocaleString('zh-CN')}</strong>
                    </div>
                  ))}
                </div>
                {statsError && <small role="status">{statsError}</small>}
                <div className="row grid">
                  <label>
                    日志文件上限（MB）
                    <input
                      type="number"
                      min={1}
                      max={100000}
                      value={s.logMaxMb}
                      onChange={(e) => update('logMaxMb', Number(e.target.value))}
                    />
                  </label>
                  <div>
                    <small>默认 500 MB。达到上限后会自动删除最旧的日志内容。</small>
                    <div className="bar" style={{ marginTop: 8 }}>
                      <button type="button" disabled={busy} onClick={() => void openLogFile()}>
                        打开运行记录日志文件
                      </button>
                    </div>
                  </div>
                </div>
                <div className="row">
                  <div className="bar">
                    <h3 className="grow">自动刷流</h3>
                    <span className="muted">
                      {v.feed.running ? '运行中' : v.feed.paused ? '本时间段已停止' : v.feed.inWindow ? '等待启动' : '不在时间段内'}
                    </span>
                  </div>
                  <div className="numbers feed-numbers">
                    {Object.entries({
                      处理视频: stats.feed?.videos ?? 0,
                      点赞: stats.feed?.likes ?? 0,
                      收藏: stats.feed?.favorites ?? 0,
                      评论: stats.feed?.comments ?? 0,
                      分享: stats.feed?.shares ?? 0,
                      失败: stats.feed?.failures ?? 0,
                    }).map(([label, count]) => (
                      <div key={label}>
                        <small>{label}</small>
                        <strong>{count.toLocaleString('zh-CN')}</strong>
                      </div>
                    ))}
                  </div>
                </div>
                {v.feed.lastError && <p className="guide" role="status">{v.feed.lastError}</p>}
                {!!v.feed.recent.length && (
                  <div className="row">
                    {v.feed.recent
                      .filter((item) => item.at >= Date.now() - (statsRange === '7d' ? 7 : statsRange === '3d' ? 3 : 1) * 24 * 60 * 60 * 1000)
                      .slice(0, 8)
                      .map((item) => (
                      <p className="muted" key={item.id + item.at}>
                        {new Date(item.at).toLocaleString('zh-CN')} · {item.summary} · {item.actions.filter((a) => a.status === 'success').length} 个动作成功
                      </p>
                      ))}
                  </div>
                )}
                <button
                  type="button"
                  disabled={busy || !v.account}
                  onClick={() => setNotice({ kind: 'feedClear', revision: v.revision })}
                >
                  清空刷流记忆
                </button>
              </div>
            </>
          )}
        </SettingsTabs>
      </div>
    </section>
  )
}
interface Client {
  get(name: 'remote.pluginManager'): PluginManager | undefined
  effect(start: () => () => void, label: string): void
  slots: {
    inject(name: string, fn: () => () => void): void
    register<P extends object>(
      opts: { name: string; id: string; order?: number; label?: string },
      component: React.ComponentType<P>,
    ): () => void
  }
}
export const inject = ['slots']
export function apply(ctx: Client) {
  const updates = createUpdates(() => ctx.get('remote.pluginManager'))
  ctx.effect(() => updates.dispose, name + ': updates')
  ctx.slots.inject('settings.section', () =>
    ctx.slots.register({ name: 'settings.section', id: name, order: 65, label: '抖音漫游' }, () => (
      <Panel updates={updates} />
    )),
  )
  ctx.slots.inject('settings.section.icon', () =>
    ctx.slots.register({ name: 'settings.section.icon', id: name }, Icon),
  )
}
