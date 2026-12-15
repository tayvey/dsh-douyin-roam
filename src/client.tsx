import * as React from 'react'
import { UpdateHeader } from './client/UpdateHeader.js'
import { createUpdates, type PluginManager, type Updates } from './client/updates.js'
import {
  name,
  route,
  defaults,
  assistantLabel,
  firstReplyPrefix,
  formatReply,
  type Choice,
  type Settings,
  type Catalog,
  type View,
  type Draft,
} from './shared.js'

async function call<T>(body?: unknown): Promise<T> {
  const res = await window.fetch(new URL(route.slice(1), document.baseURI), {
    cache: 'no-store',
    mode: 'same-origin',
    ...(body
      ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }
      : {}),
  })
  const data = await res.json()
  if (!res.ok) throw new Error(data.error || '操作失败')
  return data
}
const css = `
.dy-roam{--line:var(--dsw-alias-border-l2,#8893a439);--soft:color-mix(in srgb,currentColor 4%,transparent);--mute:var(--dsw-alias-label-secondary,#828894);--act:var(--dsw-alias-accent-primary,#3569de);font-size:13px;line-height:1.6;max-width:740px;overflow-wrap:anywhere;padding-bottom:30px}
.dy-roam *{box-sizing:border-box}
.dy-roam h2,.dy-roam h3,.dy-roam p{margin:0}
.dy-roam h2{font-size:19px;font-weight:600}.dy-roam h3,.dy-roam summary{font-size:14px;font-weight:600}
.dy-roam .bar{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.dy-roam .grow{flex:1 1 auto;min-width:0}
.dy-roam .box{margin:14px 0;border:1px solid var(--line);border-radius:14px;padding:16px;display:grid;gap:12px}
.dy-roam .grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(200px,100%),1fr));gap:12px}
.dy-roam .row{border-top:1px solid var(--line);padding-top:12px}
.dy-roam .muted,.dy-roam small{font-size:12px;color:var(--mute);font-weight:400}
.dy-roam button,.dy-roam input,.dy-roam textarea,.dy-roam select{color:inherit;font:inherit;background:transparent;border:1px solid var(--line);border-radius:8px;padding:7px 10px;max-width:100%;min-width:0}
.dy-roam label{display:grid;gap:4px;min-width:0}
.dy-roam input:not([type=checkbox]),.dy-roam select,.dy-roam textarea{width:100%;background:var(--soft)}
.dy-roam input[type=checkbox]{accent-color:var(--act);width:16px;height:16px;margin:0}
.dy-roam select option{background:Canvas;color:CanvasText}
.dy-roam button,.dy-roam summary{cursor:pointer}
.dy-roam button:hover:not(:disabled){border-color:var(--act)}
.dy-roam button:disabled{opacity:.48;cursor:default}
.dy-roam .main{background:var(--act);border-color:transparent;color:white;font-weight:500}
.dy-roam .danger{color:#d84c4c}
.dy-roam .tag{display:inline-flex;align-items:center;gap:6px;border-radius:16px;background:var(--soft);padding:3px 10px;font-size:12px}
.dy-roam .tag:before{display:block;content:'';width:7px;height:7px;background:currentColor;border-radius:50%}
.dy-roam .success{color:#13a178}
.dy-roam textarea{resize:vertical;line-height:1.65}
.dy-roam .numbers{display:flex;justify-content:space-between;flex-wrap:wrap;gap:10px;padding:12px 16px;background:var(--soft);border-radius:10px}
.dy-roam .numbers strong{display:block;font-size:17px;font-variant-numeric:tabular-nums}
.dy-roam .bubble{background:var(--soft);padding:10px 14px;border-radius:10px;white-space:pre-wrap;user-select:text}
.dy-roam details[open]>summary{margin-bottom:12px}
.dy-roam .notice{position:sticky;top:0;z-index:1;background:Canvas;color:CanvasText;border:1px solid var(--line);border-radius:9px;margin-top:8px;padding:10px}
.dy-roam .qr{display:block;background:white;border:10px solid white;border-radius:8px;max-width:185px;margin:auto}
.dy-roam .verification{padding:10px 12px;border-left:3px solid #d98c22;border-radius:6px;background:color-mix(in srgb,#d98c22 10%,transparent)}
.dy-roam .updates{display:grid;gap:5px}
.dy-roam .updates button{padding:4px 10px}
.dy-roam .new-release{margin-top:5px}
.dy-roam .updates .notes-toggle{color:var(--act);border:0;padding:0;font-size:12px}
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
function DraftCard({ draft, peer, run, busy }: { draft: Draft; peer: string; run: Run; busy: boolean }) {
  const [text, set] = React.useState(draft.text)
  return (
    <div className="row">
      <strong>{peer}</strong> <small>{time(draft.expires)} 前有效</small>
      <div className="bubble">{draft.input}</div>
      <textarea
        aria-label={'编辑回复给' + peer}
        rows={3}
        value={text}
        maxLength={300}
        onChange={(e) => set(e.target.value)}
      />
      {draft.prefix && text.trim() && (
        <div>
          <small>发送预览</small>
          <div className="bubble" aria-label="发送预览">
            {formatReply(draft.prefix, text.trim())}
          </div>
        </div>
      )}
      <div className="bar">
        <button disabled={busy} onClick={() => run({ op: 'draft', key: draft.id })}>
          丢弃
        </button>
        <button
          disabled={busy || !text.trim()}
          className="main"
          onClick={() => run({ op: 'draft', key: draft.id, text })}
        >
          确认发送给 {peer}
        </button>
      </div>
    </div>
  )
}
export function Panel({ updates }: { updates: Updates }) {
  const updateState = React.useSyncExternalStore(updates.subscribe, updates.getSnapshot)
  const installing = updateState.phase === 'installing'
  const [v, view] = React.useState<View>()
  const [s, edit] = React.useState({ ...defaults })
  const revision = React.useRef(-1)
  const dirty = React.useRef(false)
  const [cat, catalog] = React.useState<Catalog>({ workspaces: [], models: [] })
  const [efforts, setEfforts] = React.useState<Choice[]>([])
  const [error, report] = React.useState('')
  const [message, notify] = React.useState('')
  const [busy, loading] = React.useState(false)
  const [link, setLink] = React.useState('')
  const [input, question] = React.useState('')
  const [answer, reply] = React.useState('')
  React.useEffect(() => reply(''), [s.role, s.markFirstReply])
  const [confirmLogout, confirm] = React.useState(false)
  const [consent, consented] = React.useState(false)
  const sequence = React.useRef(0)
  const accept = (data: View, reset = false) => {
    view(data)
    if (reset || (!dirty.current && revision.current !== data.revision)) {
      dirty.current = false
      edit(data.settings)
      revision.current = data.revision
    }
  }
  const update = <K extends keyof Settings>(k: K, value: Settings[K]) => {
    dirty.current = true
    edit((prev) => ({ ...prev, [k]: value }))
    notify('')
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
  const run: Run = async (data, success = '') => {
    const { op } = data as { op: string }
    sequence.current++
    loading(true)
    report('')
    notify('')
    try {
      const next = await call<View>(data)
      sequence.current++
      accept(next, op === 'configure' || op === 'logout')
      if (op === 'stop' && next.phase !== 'stopped') throw new Error('后台尚未停止，请重试。')
      if (op === 'logout') {
        confirm(false)
        reply('')
        question('')
        consented(false)
      }
      notify(success)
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
    report('')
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
  if (!v) return <div role="status">{error || '正在连接抖音漫游…'}</div>
  const running = v.phase === 'running'
  const ready = v.phase === 'ready'
  const connecting = v.phase === 'starting' || v.phase === 'restoring'
  const active = v.phase === 'manual' || v.phase === 'manualLogin'
  const verifying = v.phase === 'verify'
  const confirming = v.phase === 'confirm'
  const modelIndex = cat.models.findIndex((m) => m.provider === s.provider && m.id === s.model)
  const changed = dirty.current
  const numeric = (
    k: 'history' | 'hourly' | 'daily' | 'takeover' | 'merge',
    label: string,
    min: number,
    max: number,
  ) => (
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
        busy={busy}
        changed={changed}
        stop={() => run({ op: 'stop' })}
      />
      {(error || message || busy) && (
        <div className="notice bar" role={error ? 'alert' : 'status'}>
          <span className={'grow ' + (error ? 'danger' : '')}>{error || (busy ? '正在处理…' : message)}</span>
          {!busy && (
            <button
              onClick={() => {
                report('')
                notify('')
              }}
            >
              关闭
            </button>
          )}
        </div>
      )}
      <div className="box" inert={installing}>
        <div className="bar">
          <h3 className="grow">{v.account || '连接抖音账号'}</h3>
          {v.account && (
            <button disabled={busy} onClick={() => confirm(!confirmLogout)}>
              退出 / 换号
            </button>
          )}
        </div>
        {verifying ? (
          <div role="alert" className="verification">
            <strong>{v.note}</strong>
            <p>验证码只在抖音官方页面输入，插件不会向你索取验证码。</p>
          </div>
        ) : (
          <p role="status">{v.note}</p>
        )}
        {v.phase === 'login' && v.qr && <img className="qr" alt="请用抖音扫码登录" src={v.qr} />}
        {(v.phase === 'login' || confirming) && (
          <small>手机已确认却仍未登录？可能还有短信或安全验证，请打开浏览器接管查看。</small>
        )}
        <div className="bar">
          {running ? (
            <button className="main" onClick={() => run({ op: 'pause' })}>
              立即暂停
            </button>
          ) : connecting ? null : ready ? (
            <button
              className="main"
              disabled={busy || changed || !consent || s.mode === 'off' || !v.friends.some((f) => f.enabled)}
              onClick={() => run({ op: 'start' })}
            >
              {s.mode === 'auto' ? '开始自动回复' : '开始运行'}
            </button>
          ) : verifying || confirming ? (
            <button className="main" disabled={busy} onClick={() => run({ op: 'manual' })}>
              {verifying ? '打开浏览器验证' : '打开浏览器接管'}
            </button>
          ) : active ? (
            <button
              className={v.phase === 'manual' ? 'main' : undefined}
              disabled={busy}
              onClick={() => run({ op: 'connect' })}
            >
              {v.phase === 'manualLogin' ? '手动恢复后台' : '恢复后台'}
            </button>
          ) : (
            <button className="main" disabled={busy} onClick={() => run({ op: 'connect' })}>
              {v.phase === 'unconfirmed'
                ? '重新核对账号'
                : v.phase === 'login'
                  ? '刷新登录'
                  : v.account || v.phase === 'error'
                    ? '连接后台'
                    : '扫码登录'}
            </button>
          )}
          {!active && !verifying && !confirming && !connecting && (
            <button disabled={busy} onClick={() => run({ op: 'manual' })}>
              打开浏览器接管
            </button>
          )}
          {v.phase !== 'stopped' && <button onClick={() => run({ op: 'stop' })}>停止</button>}
        </div>
        {ready && (
          <label className="bar">
            <input type="checkbox" checked={consent} onChange={(e) => consented(e.target.checked)} />
            我同意向所选模型提供方发送指定好友的聊天文本。打开会话可能改变已读状态。
          </label>
        )}
        {confirmLogout && (
          <div className="row">
            <p>将关闭专用浏览器并清除本机登录、好友、设置和记忆，不能撤销。其他设备不受影响。</p>
            <button disabled={busy} className="danger" onClick={() => run({ op: 'logout' })}>
              确认清除并退出
            </button>{' '}
            <button onClick={() => confirm(false)}>取消</button>
          </div>
        )}
        <div className="numbers">
          {[
            ['今日收到', v.stats.received],
            ['已回复', v.stats.sent],
            ['模型调用', v.stats.calls],
            ['Token', v.stats.tokens],
          ].map(([label, n]) => (
            <div key={label}>
              <small>{label}</small>
              <strong>{n}</strong>
            </div>
          ))}
        </div>
        <small>
          独立浏览器 · 后台静音 · {v.checked ? '上次检查 ' + time(v.checked) : '尚未确认登录'}
          。仅在符合平台规则并获得授权时启用。
        </small>
      </div>
      {!!v.drafts.length && (
        <div className="box" inert={installing}>
          <h3>待确认回复 · {v.drafts.length}</h3>
          {v.drafts.map((d) => (
            <DraftCard
              key={d.id}
              draft={d}
              peer={v.friends.find((f) => f.id === d.peer)?.name ?? ''}
              run={run}
              busy={busy}
            />
          ))}
        </div>
      )}
      <div className="box" inert={installing}>
        <h3>指定好友 · {v.friends.filter((f) => f.enabled).length} 人启用</h3>
        <p className="muted">
          暂停状态下粘贴互关好友的网页版主页链接，验证后再启用。只处理新文字私信，跳过群聊和陌生人。
        </p>
        <div className="bar" style={{ flexWrap: 'nowrap' }}>
          <input
            className="grow"
            placeholder="https://www.douyin.com/user/…"
            aria-label="好友主页链接"
            value={link}
            onChange={(e) => setLink(e.target.value)}
          />
          <button
            style={{ flexShrink: 0 }}
            disabled={busy || !ready || !link.trim()}
            onClick={async () => {
              if (await run({ op: 'add', link })) setLink('')
            }}
          >
            验证并添加
          </button>
        </div>
        {v.friends.map((f) => {
          const action = (action: string) => run({ op: 'friend', id: f.id, action })
          const pending = v.uncertain.includes(f.id)
          return (
            <div className="bar row" key={f.id}>
              <div className="grow">
                <strong>{f.name}</strong> <small>…{f.id.slice(-6)}</small>
                <p className="muted">
                  {pending
                    ? '发送结果不明，请先在抖音核对'
                    : f.until > Date.now() && f.enabled
                      ? '本人接管至 ' + time(f.until)
                      : f.enabled
                        ? '已启用'
                        : '已暂停'}
                </p>
              </div>
              {pending ? (
                <button disabled={busy} onClick={() => action('resolve')}>
                  我已核对，保持暂停
                </button>
              ) : (
                <button
                  disabled={busy}
                  onClick={() => action(f.enabled && f.until <= Date.now() ? 'disable' : 'enable')}
                >
                  {f.enabled && f.until <= Date.now() ? '暂停' : '启用'}
                </button>
              )}
              <button disabled={busy} onClick={() => action('forget')}>
                清空记忆
              </button>
              <button disabled={busy || pending} onClick={() => action('remove')}>
                移除
              </button>
            </div>
          )
        })}
      </div>
      <div className="box" inert={installing}>
        <div className="bar">
          <h3 className="grow">运行配置</h3>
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
                consented(false)
              }}
            >
              <option value={-1}>选择模型</option>
              {cat.models.map((m, i) => (
                <option key={i} value={i}>
                  {m.providerName} / {m.name}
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
        <small>只使用模型聊天能力，不向好友开放工作区文件、命令、技能或其他会话。</small>
        <label>
          账号角色
          <select
            value={s.role}
            disabled={busy}
            onChange={(e) => {
              update('role', e.target.value as Settings['role'])
              consented(false)
            }}
          >
            <option value="owner">账号主人 · AI 专用小号</option>
            <option value="assistant">AI 助手 · 本人常用号</option>
          </select>
        </label>
        {s.role === 'assistant' ? (
          <>
            <small>AI 帮你代回消息。好友问起身份时，会说明自己是你的 AI 助手。</small>
            <label className="bar">
              <input
                type="checkbox"
                checked={s.markFirstReply}
                disabled={busy}
                onChange={(e) => update('markFirstReply', e.target.checked)}
              />
              首次回复每位好友时，在开头加上「{assistantLabel}」
            </label>
          </>
        ) : (
          <small>AI 把这个账号当作自己的，用设定的名字和性格聊天。回复不加助手前缀。</small>
        )}
        {s.role !== v.settings.role && <small>保存新角色后，会清空原角色的对话记忆和待发回复。</small>}
        <label>
          回复方式
          <select
            value={s.mode}
            onChange={(e) => {
              update('mode', e.target.value as Settings['mode'])
              consented(false)
            }}
          >
            <option value="off">关闭</option>
            <option value="draft">仅生成草稿 · 发送前确认</option>
            <option value="auto">自动回复 · 无需逐条确认</option>
          </select>
        </label>
        <p className="muted">建议先用「仅生成草稿」看看语气是否合适，再开启自动回复。</p>
        <div className="bar row">
          <h3 className="grow">性格与说话习惯</h3>
          <button onClick={() => update('persona', defaults.persona)}>恢复默认</button>
        </div>
        <textarea
          aria-label="性格"
          value={s.persona}
          rows={4}
          maxLength={2000}
          onChange={(e) => update('persona', e.target.value)}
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
            disabled={busy || !input.trim() || modelIndex < 0 || !s.workspace}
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
        <details className="row">
          <summary>高级设置</summary>
          <div className="grid">
            {numeric('history', '每人保留消息数', 0, 40)}
            {numeric('merge', '合并连发（秒）', 0, 12)}
            {numeric('hourly', '每人每小时回复上限', 1, 100)}
            {numeric('daily', '每日总回复上限', 1, 500)}
            {numeric('takeover', '本人接管（分钟）', 1, 1440)}
            <label>
              静默开始
              <input type="time" value={s.quietFrom} onChange={(e) => update('quietFrom', e.target.value)} />
            </label>
            <label>
              静默结束
              <input type="time" value={s.quietTo} onChange={(e) => update('quietTo', e.target.value)} />
            </label>
          </div>
          <label className="bar" style={{ marginTop: 12 }}>
            <input type="checkbox" checked={s.restore} onChange={(e) => update('restore', e.target.checked)} />
            下次启动 DSH 时恢复上次仍在运行的回复任务
          </label>
        </details>
        <div className="bar row">
          <span className="muted grow">
            {changed ? (running ? '保存后会暂停并清除待发内容' : '有未保存的修改') : '设置已同步'}
          </span>
          {changed && <button onClick={() => accept(v, true)}>放弃更改</button>}
          <button
            className="main"
            disabled={!changed || busy}
            onClick={() => run({ op: 'configure', settings: s, revision: revision.current }, '设置已保存')}
          >
            保存设置
          </button>
        </div>
      </div>
      <div className="box" inert={installing}>
        <div className="bar">
          <h3 className="grow">运行记录</h3>
          <button disabled={busy} onClick={() => run({ op: 'forgetAll' })}>
            清空全部记忆和草稿
          </button>
        </div>
        <small>最近 25 条记录仅保留在本次运行中，不记录聊天正文。</small>
        {v.logs.map((log, i) => (
          <div key={i}>
            <small>{time(log.at)}</small>　{log.message}
          </div>
        ))}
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
