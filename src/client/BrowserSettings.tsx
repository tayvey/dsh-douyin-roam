import * as React from 'react'
import { browserNames, sameBrowser, type BrowserChoice, type View } from '../shared.js'

export type BrowserDraft = { previous: BrowserChoice; browser: BrowserChoice }
const labels = {
  auto: '自动检测',
  edge: browserNames.edge,
  chrome: browserNames.chrome,
  custom: '自定义浏览器路径',
}

export function BrowserSettings({
  view,
  draft,
  edit,
  save,
  busy,
}: {
  view: View
  draft?: BrowserDraft
  edit: (value?: BrowserDraft) => void
  save: (value: BrowserDraft) => void
  busy: boolean
}) {
  const [expanded, expand] = React.useState(!!draft)
  const id = React.useId()
  const choice = draft?.browser ?? view.browser
  const update = (browser: BrowserChoice) => {
    edit(
      sameBrowser(browser, view.browser) ? undefined : { previous: draft?.previous ?? view.browser, browser },
    )
  }
  const current = view.activeBrowser && browserNames[view.activeBrowser]
  return (
    <div className="browser-settings row">
      <button className="bar" aria-expanded={expanded} aria-controls={id} onClick={() => expand(!expanded)}>
        <span>高级设置</span>
        <small className="grow">
          {current ? '当前使用 ' + current : '专用浏览器 · ' + labels[choice.mode]}
          {draft ? ' · 未保存' : view.browserPending ? ' · 下次启动生效' : ''}
        </small>
        <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
          <path
            d={expanded ? 'M3 10l5-5 5 5' : 'M3 6l5 5 5-5'}
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
          />
        </svg>
      </button>
      <div id={id} hidden={!expanded}>
        {expanded && (
          <div className="browser-fields">
            <label>
              专用浏览器
              <select
                value={choice.mode}
                disabled={busy}
                onChange={(e) => {
                  const mode = e.target.value as BrowserChoice['mode']
                  update(
                    mode === 'custom'
                      ? { mode, path: view.browser.mode === 'custom' ? view.browser.path : '' }
                      : { mode },
                  )
                }}
              >
                {Object.entries(labels).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            {choice.mode === 'custom' && (
              <label>
                浏览器可执行文件路径
                <input
                  autoComplete="off"
                  spellCheck={false}
                  disabled={busy}
                  placeholder="填写本机 Edge、Chrome 或 Chromium 的完整路径"
                  value={choice.path}
                  maxLength={4096}
                  onChange={(e) => update({ mode: 'custom', path: e.target.value })}
                />
              </label>
            )}
            <small>
              {choice.mode === 'auto' && '自动查找已安装的 Edge、Chrome 或 Chromium。'}
              {choice.mode === 'custom' &&
                '请选择运行 DSH 的电脑上的浏览器程序，例如 msedge.exe 或 chrome.exe。'}
              不改变系统默认浏览器。切换浏览器后可能需要重新登录原抖音账号。
            </small>
            {(draft || view.browserPending) && current && (
              <p className="guide">
                本次漫游和人工接管继续使用 {current}。新选择将在停止后再次开始漫游或重启 DSH 时生效。
              </p>
            )}
            {draft && (
              <div className="bar">
                <button
                  className="main"
                  disabled={busy || (choice.mode === 'custom' && !choice.path.trim())}
                  onClick={() => save(draft)}
                >
                  保存浏览器设置
                </button>
                <button disabled={busy} onClick={() => edit()}>
                  放弃更改
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
