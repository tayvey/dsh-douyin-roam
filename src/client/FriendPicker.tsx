import * as React from 'react'
import { maxFriendSelection, type Contact, type MutualList } from '../shared.js'

interface Props {
  friends: Contact[]
  busy: boolean
  revision: number
  load: () => Promise<MutualList>
  run: (data: object, success?: string) => Promise<boolean>
}

// Mounted only while the verified account is ready and the Friends tab is open.
export function FriendPicker({ friends, busy, revision, load, run }: Props) {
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
          选择互关好友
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
        <strong className="grow">互关好友{list && ' · ' + list.items.length + ' 人'}</strong>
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
          正在从抖音读取互关好友…
        </p>
      )}
      {error && (
        <p className="danger" role="alert">
          {error}
        </p>
      )}
      {list?.partial && (
        <p className="muted" role="status">
          只读到了部分关注列表。找不到好友时，请点击「刷新」重试。
        </p>
      )}
      {list &&
        (!list.items.length ? (
          <p className="muted" role="status">
            当前列表中没有可确认的互关好友。
          </p>
        ) : (
          <>
            <input
              type="search"
              aria-label="搜索互关好友"
              placeholder="搜索昵称或主页尾号"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            <div className="choices" role="group" aria-label="互关好友列表">
              {choices?.map(({ id, name }) => {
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
                      {name} <small>…{id.slice(-6)}</small>
                    </span>
                    {added && <small>已添加</small>}
                  </label>
                )
              })}
              {!choices?.length && <p className="empty muted">没有匹配的好友</p>}
            </div>
            <div className="bar">
              <small className="grow">
                已选 {ids.length} 人{ids.length === maxFriendSelection && ' · 已达单次添加上限'}
              </small>
              <button
                className="main"
                disabled={busy || !ids.length}
                onClick={async () => {
                  if (await run({ op: 'addFriends', ids, revision }, '已添加 ' + ids.length + ' 位好友。'))
                    clear()
                }}
              >
                添加所选好友
              </button>
            </div>
          </>
        ))}
    </div>
  )
}
