import { setTimeout as wait } from 'node:timers/promises'
import type { Page } from 'playwright-core'
import { sharePage, videoText } from './audience.js'

export type ShareStats = Partial<Record<'点赞' | '评论' | '收藏' | '分享', number>>
export type SummaryIssue = 'page' | 'entry' | 'timeout' | 'unusable' | 'ambiguous'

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
    const detail = url.pathname === '/video/' + item && ids.length === 0
    return (
      url.origin === 'https://www.douyin.com' &&
      (detail || (ids.length === 1 && ids[0] === item && !url.pathname.startsWith('/video/')))
    )
  }
  const active = () => {
    if (!validUrl()) return
    const url = new URL(location.href)
    if (url.pathname === '/video/' + item) {
      const details = [
        ...document.querySelectorAll<HTMLElement>('.video-detail-container.video_' + item),
      ].filter((el) => el.getClientRects().length)
      return details.length === 1 ? details[0] : undefined
    }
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
    if (new URL(location.href).pathname === '/video/' + item) {
      const details = [...document.querySelectorAll<HTMLElement>(selector)].filter((el) => {
        if (!el.getClientRects().length) return false
        const detail = el.closest('.video-detail-container')
        const feed = el.closest('[data-e2e-vid]')
        return detail === root || (!detail && !feed)
      })
      if (details.length === 1) return details[0]
    }
    return els.length === 1 ? els[0] : undefined
  }
  const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
  const answer = '.flower-chat-panel .round-answer'
  const aiTab =
    '[role="tab"][id="semiTabai_card"], [role="tab"][data-tabkey="semiTabai_card"], [role="tab"][data-tabkey="ai_card"]'
  const commentsTab = '[role="tab"][id="semiTabcomment"]'
  const video = unique('video')
  if (video instanceof HTMLVideoElement) video.muted = true
  const work = (node: HTMLElement) => {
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
  // Controls can remount as the sidebar opens. Reject conflicting identities.
  const current = () => {
    if (active() !== root) return
    const entry = unique('.ai-douyin-entry')
    const slide = work(root)
    const button = entry && work(entry)
    for (const node of [unique(aiTab), unique(answer)]) {
      const bound = node && work(node)
      if (bound && bound.awemeId !== item) return
    }
    if ((slide && slide.awemeId !== item) || (button && button.awemeId !== item)) return
    return button ?? slide
  }
  const started = Date.now()
  let deadline = started + 5500
  let opened = 0,
    commentsOpened = false,
    triedTab = false,
    triedEntry = false
  let previous = ''
  let blocks: string[] = []
  let issue: SummaryIssue = 'entry'
  while (Date.now() < deadline) {
    if (!current()) return
    const tab = unique(aiTab)
    const entry = unique('.ai-douyin-entry')
    const round = unique(answer)
    const selected = tab?.getAttribute('aria-selected') === 'true'
    // Only reuse a pre-opened platform summary, never prior Q&A.
    if (round && !round.matches('.flower-selection-answer') && (!opened || selected)) {
      issue = 'ambiguous'
      break
    }
    if (!opened && (round || selected || tab || entry)) {
      opened = Date.now()
      deadline = opened + 14000
      issue = 'timeout'
      if (!round && !selected && !unique('.flower-chat-panel')) {
        // The toolbar is tied to the active player. Sidebar tab order varies.
        if (entry) {
          entry.click()
          triedEntry = true
        } else if (tab) {
          tab.click()
          triedTab = true
        }
      }
    }
    if (round && round.querySelector('.a2ui-reference-notice')) {
      const body = [...round.querySelectorAll<HTMLElement>('.summary-paragraph, .chat-markdown-assistant')]
        .filter((el) => el.getClientRects().length && el.closest('.round-answer') === round)
        .slice(0, 8)
        .map((el) => el.innerText.trim().slice(0, 4096))
        .filter(Boolean)
      const text = body.join('\n')
      if (text && text === previous) {
        blocks = body
        issue = 'unusable'
        break
      }
      previous = text
    } else previous = ''
    // The toolbar may appear before it accepts clicks. The comment sidebar
    // also exposes an explicit AI tab, even when the toolbar is missing.
    if (!round && !selected && !unique('.flower-chat-panel')) {
      if (opened && tab && !triedTab && Date.now() - opened >= 1200) {
        tab.click()
        triedTab = true
      } else if (opened && entry && !triedEntry && Date.now() - opened >= 1200) {
        entry.click()
        triedEntry = true
      } else if (!commentsOpened && !tab && Date.now() - (opened || started) >= 2300) {
        const comments = unique('[data-e2e="feed-comment-icon"]')
        if (comments && !unique(commentsTab)) {
          comments.click()
          commentsOpened = true
        }
      }
    }
    await delay(opened ? 250 : 140)
  }
  const info = current()
  if (!info) return
  // Let the page request the first comment list normally, without scrolling.
  const comments = unique(commentsTab)
  if (comments) {
    if (comments.getAttribute('aria-selected') === 'false') comments.click()
  } else if (!commentsOpened) unique('[data-e2e="feed-comment-icon"]')?.click()
  const { diggCount, commentCount, collectCount, shareCount } = info.stats ?? {}
  return { blocks, issue, stats: { diggCount, commentCount, collectCount, shareCount }, caption: info.desc }
}

export async function readSharePanel(page: Page, item: string, signal: AbortSignal) {
  const end = Date.now() + (new URL(page.url()).pathname === '/video/' + item ? 3500 : 8000)
  do {
    signal.throwIfAborted()
    const result = await page.evaluate(panel, item).catch(() => undefined)
    if (result && sharePage(new URL(page.url()), item)) {
      const aiSummary = summaryText(result.blocks)
      const stats = shareStats(result.stats)
      const caption = videoText(result.caption, 360, true)
      return {
        aiSummary,
        ...(!aiSummary && { summaryIssue: result.issue }),
        ...(stats && { stats }),
        ...(caption && { caption }),
      }
    }
    await wait(180, undefined, { signal })
  } while (Date.now() < end)
}
