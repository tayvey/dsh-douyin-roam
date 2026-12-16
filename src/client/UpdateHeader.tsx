import * as React from 'react'
import { states, type Phase } from '../shared.js'
import {
  currentVersion,
  type ReleaseNotes,
  type ReleaseTag,
  type Updates,
  type UpdateState,
} from './updates.js'

function Notes({ tags, updates }: { tags: ReleaseTag[]; updates: Updates }) {
  const id = React.useId()
  const [open, setOpen] = React.useState(false)
  const [tag, setTag] = React.useState(tags[0]!)
  const [cache, setCache] = React.useState<Record<string, ReleaseNotes | undefined>>({})
  const notes = cache[tag.name]
  React.useEffect(() => {
    if (!open || notes) return
    const request = new AbortController()
    void updates.loadNotes(tag, request.signal).then((result) => {
      if (!request.signal.aborted) setCache((previous) => ({ ...previous, [tag.name]: result }))
    })
    return () => request.abort()
  }, [open, notes, tag, updates])

  return (
    <>
      <button
        type="button"
        className="notes-toggle"
        aria-controls={id}
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        {open ? '收起更新内容' : '查看更新内容'}
      </button>
      <div hidden={!open} id={id} className="release-notes">
        {open && (
          <>
            {tags.length === 1 ? (
              <strong>v{tag.version}</strong>
            ) : (
              <select
                aria-label="更新内容版本"
                value={tag.name}
                onChange={(e) => setTag(tags[e.currentTarget.selectedIndex]!)}
              >
                {tags.map((item) => (
                  <option key={item.name} value={item.name}>
                    v{item.version}
                    {item.version === currentVersion ? '（当前）' : item === tags[0] ? '（最新）' : ''}
                  </option>
                ))}
              </select>
            )}
            <div role="status">
              {!notes ? (
                '正在读取更新内容…'
              ) : 'error' in notes ? (
                <>
                  {notes.error}{' '}
                  <button type="button" onClick={() => setCache({ ...cache, [tag.name]: undefined })}>
                    重试
                  </button>
                </>
              ) : (
                notes.text || '此版本暂无更新说明。'
              )}
            </div>
          </>
        )}
      </div>
    </>
  )
}

interface HeaderProps {
  updates: Updates
  state: UpdateState
  phase: Phase
  autoReply: boolean
  busy: boolean
  changed: boolean
  stop: () => Promise<boolean>
}

export function UpdateHeader({ updates, state, phase, autoReply, busy, changed, stop }: HeaderProps) {
  const [copyStatus, setCopyStatus] = React.useState('')
  const checking = state.phase === 'checking' || state.phase === 'installing'
  React.useEffect(() => {
    void updates.check()
  }, [updates])
  const check = () => {
    setCopyStatus('')
    void updates.check()
  }
  const copy = async (spec: string) => {
    try {
      await window.navigator.clipboard.writeText(spec)
      setCopyStatus('已复制')
    } catch {
      setCopyStatus('请手动复制下方地址')
    }
  }
  return (
    <header className="updates">
      <div className="bar">
        <h2>抖音漫游</h2>
        <small className="grow" aria-label={'当前版本 ' + currentVersion}>
          v{currentVersion}
        </small>
        <span
          className={
            'tag ' + (phase === 'running' ? 'success' : ['verify', 'error'].includes(phase) ? 'danger' : '')
          }
        >
          {phase === 'ready' && autoReply ? '自动回复待恢复' : states[phase]}
        </span>
        <button type="button" disabled={checking} onClick={check}>
          检查更新
        </button>
      </div>
      {(state.phase === 'available' || state.phase === 'manual') && (
        <div className="bar new-release">
          <strong className="grow" role="status">
            发现新版本 v{state.release.version} · {state.release.source}
          </strong>
          {state.phase === 'available' ? (
            <button
              type="button"
              className="main"
              disabled={busy || changed}
              onClick={() => void updates.install(phase === 'stopped' ? undefined : stop)}
            >
              更新至 v{state.release.version}
            </button>
          ) : (
            <button type="button" onClick={() => void copy(state.release.spec)}>
              {copyStatus || '复制安装地址'}
            </button>
          )}
        </div>
      )}
      <div className="bar">
        <small role="status">{state.message}</small>
        {'release' in state && state.release.tags.length > 0 && (
          <Notes key={state.release.spec} tags={state.release.tags} updates={updates} />
        )}
      </div>
      {state.phase === 'available' && changed && <p>请先保存设置或放弃更改，再安装更新。</p>}
      {state.phase === 'available' && phase !== 'stopped' && (
        <p>更新会关闭专用浏览器并清除未发回复，保留本机登录。重新加载后按原来的开关状态恢复。</p>
      )}
      {state.phase === 'manual' && <code>{state.release.spec}</code>}
    </header>
  )
}
