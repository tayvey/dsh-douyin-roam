import * as React from 'react'

const tabs = [
  [
    'account',
    '账号登录',
    'M16 21v-2a5 5 0 0 0-5-5H8a5 5 0 0 0-5 5v2M13.5 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0ZM16 11l2 2 4-5',
  ],
  [
    'config',
    '运行配置',
    'M3 7h4m4 0h10M3 17h10m4 0h4M11 7a2 2 0 1 1-4 0 2 2 0 1 1 4 0Zm6 10a2 2 0 1 1-4 0 2 2 0 1 1 4 0Z',
  ],
  [
    'friends',
    '指定好友',
    'M15 20v-1a5 5 0 0 0-5-5H7a5 5 0 0 0-5 5v1M12 7.5a3.5 3.5 0 1 1-7 0 3.5 3.5 0 0 1 7 0ZM16 4.2a3.5 3.5 0 0 1 0 6.6M18 14.3a5 5 0 0 1 4 4.7v1',
  ],
  ['groups', '指定群聊', 'M3 4h14v11H8l-5 4V4ZM7 9h.1M10 9h.1M13 9h.1M20 8h1v13l-4-3h-6'],
  ['reply', '自动回复', 'M21 12a9 9 0 0 1-9 9H3l1.6-4A9 9 0 1 1 21 12ZM11 8l-3 3 3 3m-3-3h5a3 3 0 0 1 3 3v1'],
  ['feed', '自动刷流', 'M4 5h16v14H4zM8 9h8M8 13h5M8 17h3'],
  ['logs', '统计', 'M3 11a9 9 0 1 1 2 7M3 5v6h6m3-4v5l3 2'],
] as const

export type Tab = (typeof tabs)[number][0]

interface Props {
  current: Tab
  onSelect: (tab: Tab) => void
  dirty: ReadonlySet<Tab>
  children: React.ReactNode
}

export function SettingsTabs({ current, onSelect, dirty, children }: Props) {
  const id = React.useId()
  const navigate = (event: React.KeyboardEvent<HTMLButtonElement>, index: number) => {
    let next: number
    switch (event.key) {
      case 'ArrowLeft':
        next = (index + tabs.length - 1) % tabs.length
        break
      case 'ArrowRight':
        next = (index + 1) % tabs.length
        break
      case 'Home':
        next = 0
        break
      case 'End':
        next = tabs.length - 1
        break
      default:
        return
    }
    event.preventDefault()
    const tab = tabs[next]![0]
    onSelect(tab)
    document.getElementById(id + tab)?.focus()
  }

  return (
    <>
      <div role="tablist" aria-label="抖音漫游设置">
        {tabs.map(([tab, label, icon], i) => (
          <button
            type="button"
            key={tab}
            role="tab"
            id={id + tab}
            aria-controls={id + '-panel-' + tab}
            aria-selected={tab === current}
            tabIndex={tab === current ? 0 : -1}
            title={dirty.has(tab) ? '有未保存的修改' : undefined}
            onClick={() => onSelect(tab)}
            onKeyDown={(e) => navigate(e, i)}
          >
            <svg
              aria-hidden="true"
              width="17"
              height="17"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d={icon} />
            </svg>
            {label}
          </button>
        ))}
      </div>
      {tabs.map(([tab]) => (
        <div
          key={tab}
          role="tabpanel"
          id={id + '-panel-' + tab}
          aria-labelledby={id + tab}
          hidden={tab !== current}
          tabIndex={0}
        >
          {tab === current && children}
        </div>
      ))}
    </>
  )
}
