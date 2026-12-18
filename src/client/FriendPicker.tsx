import * as React from 'react'
import { maxFriendSelection, type Contact, type MutualList } from '../shared.js'

interface Props {
  group?: boolean
  friends: Contact[]
  busy: boolean
  revision: number
  load: () => Promise<MutualList>
  run: (data: object, success?: string) => Promise<boolean>
}

// Mounted only while the verified account is ready and the matching list is open.
export function FriendPicker({ group = false, friends, busy, revision, load, run }: Props) {
  const label = group ? '群聊' : '互关好友'
  const unit = group ? '个群' : '人'
  const [list, setList] = React.useState<MutualList>()
  const [loading, setLoading] = React.useState(false)
  const [error, setError] = React.useState('')
  const [query, setQuery] = React.useState('')
  const [selected, select] = React.useState<string[]>([])
  const request = React.useRef(0)
  const clear = () => {
    request.current++
    setLoading(false)
    setError('')
    setQuery('')
    select([])
    setList(undefined)
  }
  const refresh = async () => {
    clear()
    const current = request.current
    setLoading(true)
    try {
      const result = await load()
      if (current === request.current) setList(result)
    } catch (e) {
      if (current === request.current) setError((e as Error).message)
    } finally {
      if (current === request.current) setLoading(false)
    }
  }
  if (!list && !loading && !error) {
    return (
      <div className="bar">
        <button className="main" disabled={busy} onClick={refresh}>
          选择{label}
        </button>
      </div>
    )
  }
  const existing = new Set(friends.map((f) => f.id))
  const ids = selected.filter((id) => !existing.has(id))
  const search = query.trim().toLowerCase()
  const choices = list?.items.filter(
    (f) => f.name.toLowerCase().includes(search) || f.id.slice(-6).toLowerCase().includes(search),
  )
  return (
    <div className="picker">
      <div className="bar">
        <strong className="grow">
          {label}
          {list && ' · ' + list.items.length + ' ' + unit}
        </strong>
        {!loading && (
          <button className="jump" disabled={busy} onClick={refresh}>
            {error ? '重试' : '刷新'}
          </button>
        )}
        <button className="jump" disabled={busy} onClick={clear}>
          收起
        </button>
      </div>
      {loading && (
        <p className="muted" role="status">
          正在从抖音读取{label}…
        </p>
      )}
      {error && (
        <p className="danger" role="alert">
          {error}
        </p>
      )}
      {list?.partial && (
        <p className="muted" role="status">
          {group
            ? '只读到了部分会话。找不到群聊时，请点击「刷新」重试。'
            : '只读到了部分关注列表。找不到好友时，请点击「刷新」重试。'}
        </p>
      )}
      {list &&
        (!list.items.length ? (
          <p className="muted" role="status">
            当前列表中没有可确认的{label}。
          </p>
        ) : (
          <>
            <input
              type="search"
              aria-label={'搜索' + label}
              placeholder={group ? '搜索群名或群 ID 尾号' : '搜索昵称或主页尾号'}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            <div className="choices" role="group" aria-label={label + '列表'}>
              {choices?.map(({ id, name, members }) => {
                const added = existing.has(id)
                const checked = ids.includes(id)
                return (
                  <label key={id}>
                    <input
                      type="checkbox"
                      disabled={busy || added || (!checked && ids.length >= maxFriendSelection)}
                      checked={added || checked}
                      onChange={() => select(checked ? ids.filter((item) => item !== id) : [...ids, id])}
                    />
                    <span className="grow">
                      {name}{' '}
                      <small>
                        {members ? members + ' 人 · ' : ''}…{id.slice(-6)}
                      </small>
                    </span>
                    {added && <small>已添加</small>}
                  </label>
                )
              })}
              {!choices?.length && <p className="empty muted">没有匹配的{group ? '群聊' : '好友'}</p>}
            </div>
            <div className="bar">
              <small className="grow">
                已选 {ids.length} {unit}
                {ids.length === maxFriendSelection && ' · 已达单次添加上限'}
              </small>
              <button
                className="main"
                disabled={busy || !ids.length}
                onClick={async () => {
                  if (
                    await run(
                      { op: group ? 'addGroups' : 'addFriends', ids, revision },
                      '已添加 ' + ids.length + (group ? ' 个群聊。' : ' 位好友。'),
                    )
                  )
                    clear()
                }}
              >
                添加所选{group ? '群聊' : '好友'}
              </button>
            </div>
          </>
        ))}
    </div>
  )
}
