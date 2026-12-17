import { setTimeout as wait } from 'node:timers/promises'
import type { Page } from 'playwright-core'
import { sharePage, videoText } from './audience.js'

export type ShareStats = Partial<Record<'点赞' | '评论' | '收藏' | '分享', number>>

export function shareStats(raw?: Record<string, unknown>) {
  const stats: ShareStats = {}
  const keys = { 点赞: 'diggCount', 评论: 'commentCount', 收藏: 'collectCount', 分享: 'shareCount' } as const
  for (const key of Object.keys(keys) as (keyof ShareStats)[]) {
    const value = raw?.[keys[key]]
    if (typeof value === 'number' && Number.isSafeInteger(value) && value >= 0) stats[key] = value
  }
  if (Object.keys(stats).length) return stats
}

export function summaryText(blocks: string[]) {
  const result = new Set<string>()
  for (const block of blocks) {
    const text = videoText(block, 1200, true)
    if (
      !text ||
      !/\p{L}/u.test(text) ||
      /^(?:正在|暂时|抱歉|对不起|暂不支持|无法|生成失败|网络异常|请稍后|请登录|内容生成中|加载中|思考中)/.test(
        text,
      )
    )
      continue
    result.add(text)
  }
  const summary = [...result].join('\n').slice(0, 1200)
  if (summary.length >= 8) return summary
}

// Serialized into the disposable work tab. Recommendations can have the same
// controls, even while off screen. Never use a global AI button or chat history.
async function panel(item: string) {
  const validUrl = () => {
    const url = new URL(location.href)
    const ids = url.searchParams.getAll('modal_id')
    return (
      url.origin === 'https://www.douyin.com' &&
      ids.length === 1 &&
      ids[0] === item &&
      (!url.pathname.startsWith('/video/') || url.pathname === '/video/' + item)
    )
  }
  const active = () => {
    if (!validUrl()) return
    const roots = document.querySelectorAll<HTMLElement>('[data-e2e="feed-active-video"][data-e2e-vid]')
    const root = roots[0]
    if (roots.length === 1 && root?.dataset.e2eVid === item && root.getClientRects().length) return root
  }
  const root = active()
  if (!root) return
  const unique = (selector: string) => {
    const els = [...root.querySelectorAll<HTMLElement>(selector)].filter(
      (el) => el.getClientRects().length && el.closest('[data-e2e-vid]') === root,
    )
    return els.length === 1 ? els[0] : undefined
  }
  const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
  // The control can mount well after the player and its first frame.
  const ready = Date.now() + 2600
  while (!unique('.ai-douyin-entry') && Date.now() < ready) {
    await delay(120)
    if (active() !== root) return
  }
  const entry = unique('.ai-douyin-entry')
  const video = unique('video')
  if (video instanceof HTMLVideoElement) video.muted = true
  const work = () => {
    const node = entry ?? root
    type Work = { awemeId: string; desc?: string; stats?: Record<string, unknown> }
    type Fiber = { return?: Fiber; memoizedProps?: { awemeInfo?: Work; item?: Work } }
    const key = Object.keys(node).find((k) => k.startsWith('__reactFiber$'))
    let f = key && (node as unknown as Record<string, Fiber>)[key]
    for (let i = 0; f && i < 14; i++, f = f.return) {
      const props = f.memoizedProps
      if (props?.awemeInfo) return props.awemeInfo
      if (props?.item?.awemeId) return props.item
    }
  }
  const same = () => active() === root && work()?.awemeId === item
  if (!same()) return
  let blocks: string[] = []
  const answer = '.flower-chat-panel .round-answer'
  if (entry && !root.querySelector(answer)) {
    entry.click()
    const end = Date.now() + 9500
    let previous = ''
    while (Date.now() < end) {
      await delay(250)
      if (!same()) return
      const round = unique(answer)
      if (!round || !round.querySelector('.a2ui-reference-notice')) continue
      const body = [...round.querySelectorAll<HTMLElement>('.summary-paragraph, .chat-markdown-assistant')]
        .filter((el) => el.getClientRects().length && el.closest('.round-answer') === round)
        .slice(0, 8)
        .map((el) => el.innerText.trim().slice(0, 4096))
        .filter(Boolean)
      const text = body.join('\n')
      if (text && text === previous) {
        blocks = body
        break
      }
      previous = text
    }
  }
  if (!same()) return
  const info = work()!
  // Let the page request the first comment list normally, without scrolling.
  unique('[data-e2e="feed-comment-icon"]')?.click()
  const { diggCount, commentCount, collectCount, shareCount } = info.stats ?? {}
  return { blocks, stats: { diggCount, commentCount, collectCount, shareCount }, caption: info.desc }
}

export async function readSharePanel(page: Page, item: string, signal: AbortSignal) {
  await page.goto('https://www.douyin.com/?modal_id=' + item, { waitUntil: 'domcontentloaded', timeout: 9000 })
  const end = Date.now() + 8000
  do {
    signal.throwIfAborted()
    const result = await page.evaluate(panel, item).catch(() => undefined)
    if (result && sharePage(new URL(page.url()), item)) {
      const aiSummary = summaryText(result.blocks)
      const stats = shareStats(result.stats)
      const caption = videoText(result.caption, 360, true)
      return { ...(aiSummary && { aiSummary }), ...(stats && { stats }), ...(caption && { caption }) }
    }
    await wait(180, undefined, { signal })
  } while (Date.now() < end)
}
