import { rm } from 'node:fs/promises'
import { join } from 'node:path'
import { chromium, type BrowserContext, type Frame, type Locator, type Page } from 'playwright-core'
import { profilePath, resolveBrowser } from './browser-choice.js'
import { groupList, groupEditor, selectReply, clearReply } from './groups.js'
import { isGroup } from './shared.js'
import { readMutuals } from './friends.js'
import {
  ChatLoading,
  FriendUnavailable,
  imSnapshot,
  messageTime,
  webProfile,
  type Quote,
  type GroupInfo,
  type WebProfile,
} from './im.js'
import { MediaChanged, readVisual, type MediaRef, type MediaPart, type Visual, type Voice } from './media.js'
import { readVoice } from './voice.js'
import { readClip, type VideoPart } from './video.js'
import type { BrowserChoice, BrowserKind, MutualList } from './shared.js'
import { dataRoot, digest, Notice, profileId } from './state.js'

export { FriendUnavailable }

type LoginStep = { kind: 'login' } | { kind: 'verify' }
type FeedIdentity = { id: string; title?: string; advertisement: boolean; livestream: boolean }

type WindowsWindowApi = {
  findWindowEx: (parent: bigint | null, childAfter: bigint | null, className: string, title: string | null) => bigint | null
  isWindow: (window: bigint) => number
  isWindowVisible: (window: bigint) => number
  showWindow: (window: bigint, command: number) => number
}

let windowsApi: Promise<WindowsWindowApi> | undefined
function getWindowsWindowApi() {
  if (process.platform !== 'win32') return
  return (windowsApi ??= import('koffi').then(({ default: koffi }) => {
    const user32 = koffi.load('user32.dll')
    return {
      findWindowEx: user32.func(
        'void * __stdcall FindWindowExW(void *parent, void *childAfter, const char16_t *className, const char16_t *title)',
      ),
      isWindow: user32.func('int __stdcall IsWindow(void *window)'),
      isWindowVisible: user32.func('int __stdcall IsWindowVisible(void *window)'),
      showWindow: user32.func('int __stdcall ShowWindow(void *window, int command)'),
    }
  }))
}

async function listBrowserWindows() {
  const api = await getWindowsWindowApi()
  if (!api) return []
  const result: bigint[] = []
  let childAfter: bigint | null = null
  while (true) {
    const window = api.findWindowEx(null, childAfter, 'Chrome_WidgetWin_1', null) as bigint | null
    if (!window) return result
    result.push(window)
    childAfter = window
  }
}

async function findNewBrowserWindows(previous: Set<bigint>) {
  if (process.platform !== 'win32') return []
  for (let attempt = 0; attempt < 20; attempt++) {
    const windows = (await listBrowserWindows()).filter((window) => !previous.has(window))
    if (windows.length) return windows
    await new Promise((resolve) => setTimeout(resolve, 100))
  }
  return []
}

async function setBrowserWindowsVisible(windows: bigint[], visible: boolean) {
  const api = await getWindowsWindowApi()
  if (process.platform !== 'win32') return true
  if (!api || !windows.length) return false
  for (const window of windows) {
    if (!api.isWindow(window)) return false
    api.showWindow(window, visible ? 9 : 0)
    if (Boolean(api.isWindowVisible(window)) !== visible) return false
  }
  return true
}

async function browserWindowHandle(page: Page) {
  const context = page.context()
  if (typeof context.newCDPSession !== 'function' || page.isClosed()) return
  const session = await context.newCDPSession(page).catch(() => undefined)
  if (!session) return
  try {
    const result = await session.send('Browser.getWindowForTarget')
    const id = Number((result as { windowId?: unknown }).windowId)
    return Number.isSafeInteger(id) && id > 0 ? BigInt(id) : undefined
  } catch {
    return
  } finally {
    await session.detach().catch(() => {})
  }
}

export type Identity = { kind: 'ready'; id: string; label: string } | { kind: 'unconfirmed' } | LoginStep
export type FeedItem = {
  id: string
  title?: string
  advertisement?: boolean
  livestream?: boolean
  video?: VideoPart
}
export type FeedAction = 'like' | 'favorite' | 'comment' | 'share'
export type FeedActionResult = { status: 'success' | 'skipped' | 'failed'; note?: string }
export type Bubble = {
  id: string
  side: 'in' | 'out' | 'unknown'
  text: string
  ignored?: boolean
  time?: number
  media?: MediaRef
  quote?: Quote
  group?: GroupInfo
}
export const quoteKey = (row: Bubble) => row.quote && digest(row.id, JSON.stringify(row.quote))
export type GroupReceipt = { id: string; messages: Bubble[] }
export type GroupTarget = {
  sender: string
  signature: string
  knownOutgoing: string[]
  related?: { id: string; signature: string }[]
}
export function groupSignature(row: Bubble) {
  return digest(row.id, JSON.stringify([row.group, row.text, row.quote, row.media]))
}
export function matchesGroupTarget(rows: Bubble[], anchor: string, target: GroupTarget) {
  const index = rows.findIndex((r) => r.id === anchor)
  const row = rows[index]
  return (
    !!row &&
    row.side === 'in' &&
    !row.ignored &&
    row.group?.sender === target.sender &&
    groupSignature(row) === target.signature &&
    (!target.related ||
      target.related.every(({ id, signature }) =>
        rows.some(
          (r) =>
            r.id === id &&
            r.side === 'in' &&
            !r.ignored &&
            r.group?.sender === target.sender &&
            !!r.media &&
            !r.quote &&
            groupSignature(r) === signature,
        ),
      )) &&
    !rows
      .slice(index + 1)
      .some(
        (r) =>
          possibleOutgoing(r) &&
          (!target.knownOutgoing.includes(r.id) ||
            (r.quote && r.quote !== 'unavailable' && r.quote.original === anchor)),
      )
  )
}
export interface Channel {
  open(directory: string, manual: boolean, choice: BrowserChoice): Promise<BrowserKind>
  close(): Promise<void>
  erase(directory: string): Promise<void>
  hasSession(): Promise<boolean>
  identity(refresh?: boolean): Promise<Identity>
  loginComplete(): Promise<boolean>
  groups(account: string, valid: () => boolean): Promise<MutualList>
  mutuals(account: string, valid: () => boolean): Promise<MutualList>
  inspect(id: string): Promise<string>
  prepareChat?(id: string, refresh?: boolean): Promise<void>
  read(id: string, catchUp?: boolean, refresh?: boolean): Promise<Bubble[]>
  media(
    id: string,
    ref: MediaRef,
    anchor: string,
    signal: AbortSignal,
    vision?: boolean,
    target?: GroupTarget,
  ): Promise<Visual | Voice | undefined>
  send(
    id: string,
    account: string,
    expected: string,
    text: string,
    valid: () => boolean,
    prepare: () => Promise<void>,
    media?: MediaRef[],
    quotes?: string[],
    target?: GroupTarget,
    mentions?: string[],
  ): Promise<string | GroupReceipt | false>
  closeFeedTab?(): Promise<void>
  release(id?: string): Promise<void>
  reopenIfEmpty(id: string): Promise<boolean>
  feedRead(signal: AbortSignal, vision?: boolean): Promise<FeedItem>
  feedNext(signal: AbortSignal): Promise<void>
  feedAction(
    action: FeedAction,
    payload: { comment?: string; target?: string },
    signal: AbortSignal,
  ): Promise<FeedActionResult>
  alive(): boolean
}
export function browserPath(choice?: BrowserChoice) {
  return resolveBrowser(choice).path
}
const base = 'https://www.douyin.com'
const editor =
  '.messageEditorinputArea[contenteditable="true"], [class*="chatMain"] [contenteditable="true"], [class*="inputArea"] [contenteditable="true"], [data-e2e="chat-input"], .public-DraftEditor-content[contenteditable="true"], .ProseMirror[contenteditable="true"]'
const verifyText = /验证码中间页|完成安全验证|请完成.{0,6}验证|拖动.{0,8}滑块|环境存在风险/
const smsText =
  /^(?:短信验证|手机(?:号|短信)?验证|验证(?:绑定)?手机(?:号)?|短信验证码验证)$|请(?:使用|通过|完成|进行)?(?:绑定)?(?:手机(?:号|短信)?|短信)验证(?!码)|请验证(?:绑定的?)?手机号|验证码已发送|已(?:向|给).{1,30}发送.{0,6}验证码|请输入.{0,10}收到的.{0,4}验证码/
const challengeText =
  /^(?:安全验证|身份验证|身份核验|验证身份|选择验证方式|账号验证)$|请选择验证方式|为保障.{0,12}安全.{0,16}验证/
const confirmText = /扫码成功|已扫码|请在.{0,12}(?:手机|抖音|App).{0,10}确认(?:登录)?$/i
const loginButton = '[data-e2e="top-login-button"],button:text-is("登录"), [role="button"]:text-is("登录")'
const userInfo = '[data-e2e="user-info"], [data-e2e="user-detail"], [class*="userInfo"]'
const sendButton =
  '.componentsRightPanelwrapper .messageMsgInputpublishBtn, button:text-is("发送"), [role="button"]:text-is("发送"), [class*="sendButton"]:text-is("发送"), [data-e2e="chat-send"]'
const mentionItem = '.messageMsgInputmentionContainer .MentionMentionItemcontainer'
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))
const lastMessage = (messages: Bubble[]) => messages.findLast((m) => !m.ignored)
export const latest = (messages: Bubble[]) => lastMessage(messages)?.id ?? 'empty'
export const possibleOutgoing = (m: Bubble) => !m.ignored && m.side !== 'in'
const feedRootSelector = '[data-e2e="feed-active-video"][data-e2e-vid], [data-e2e-vid]'
const feedActionLabels: Record<FeedAction, string[]> = {
  like: ['点赞', '取消点赞'],
  favorite: ['收藏', '取消收藏'],
  comment: ['评论'],
  share: ['分享'],
}
async function feedIdentity(page: Page): Promise<FeedIdentity | undefined> {
  return page.evaluate((selector) => {
    const visible = (el: Element) => !!el.getClientRects().length
    const roots = [...document.querySelectorAll<HTMLElement>(selector)].filter(visible)
    const root =
      roots.find((el) => el.matches('[data-e2e="feed-active-video"]')) ??
      roots.find((el) => el.querySelector('video'))
    if (!root) return
    const id = root.getAttribute('data-e2e-vid')
    if (!id || !/^\d{6,22}$/.test(id)) return
    const key = Object.keys(root).find((item) => item.startsWith('__reactFiber$'))
    type Work = {
      awemeId?: string
      desc?: string
      stats?: Record<string, unknown>
      isAds?: boolean
      rawAdData?: unknown
      cellRoom?: unknown
      liveRoom?: unknown
      liveRoomId?: unknown
    }
    type Fiber = { return?: Fiber; memoizedProps?: { awemeInfo?: Work; item?: Work } }
    let fiber = key ? (root as unknown as Record<string, Fiber>)[key] : undefined
    let work: Work | undefined
    for (let i = 0; fiber && i < 16; i++, fiber = fiber.return) {
      work = fiber.memoizedProps?.awemeInfo ?? fiber.memoizedProps?.item
      if (work?.awemeId) break
    }
    const text = root.innerText?.slice(0, 1200) || ''
    const visibleText = (selector: string, pattern: RegExp) =>
      [...root.querySelectorAll<HTMLElement>(selector)].some(
        (el) => visible(el) && pattern.test((el.innerText || el.textContent || '').trim()),
      )
    const advertisement = work?.isAds === true || !!work?.rawAdData || visibleText('span,div', /^广告$/)
    const livestream =
      !!work?.cellRoom ||
      !!work?.liveRoom ||
      !!work?.liveRoomId ||
      visibleText('span,div', /^(?:直播中|正在直播|进入直播间|直播回放)$/)
    return {
      id,
      title: typeof work?.desc === 'string' ? work.desc.slice(0, 360) : undefined,
      advertisement,
      livestream,
    }
  }, feedRootSelector)
}

type FeedNavigationProbe = {
  path: string
  readyState: string
  navigationRoots: number
  recommendationLabels: number
  feedRoots: number
  loginPrompt: boolean
  verificationPrompt: boolean
  clicked: boolean
  httpStatus?: number
  pageErrors?: number
  failedRequests?: number
  bodyChildren: number
  bodyTextLength: number
  appMounts: number
  iframeCount: number
  failedRequestsByType?: Record<string, number>
  httpErrorsByType?: Record<string, number>
}

async function probeRecommendationNavigation(page: Page, click: boolean): Promise<FeedNavigationProbe> {
  return page.evaluate((shouldClick) => {
    const visible = (element: Element) => element.getClientRects().length > 0
    const roots = [...document.querySelectorAll('nav, header, aside, [role="navigation"]')].filter(visible)
    const matches = new Set<HTMLElement>()
    const scoped = new Set<HTMLElement>()
    for (const root of roots) {
      for (const element of root.querySelectorAll<HTMLElement>('*')) scoped.add(element)
    }
    for (const element of document.querySelectorAll<HTMLElement>(
      'a, button, [role="link"], [role="button"], [role="tab"]',
    )) {
      scoped.add(element)
    }
    for (const element of scoped) {
      const text = (element.innerText || element.textContent || '').replace(/\s+/g, '').trim()
      if (
        visible(element) &&
        (text === '推荐' || element.getAttribute('aria-label')?.replace(/\s+/g, '').trim() === '推荐')
      )
        matches.add(element)
    }
    const leaves = [...matches].filter(
      (element) => ![...element.querySelectorAll<HTMLElement>('*')].some((child) => matches.has(child)),
    )
    const exactButtonText = (selector: string, label: string) =>
      [...document.querySelectorAll<HTMLElement>(selector)].some(
        (element) => visible(element) && (element.innerText || element.textContent || '').trim() === label,
      )
    const feedRoots = [...document.querySelectorAll('.recommend-slidelist')].filter(visible).length
    const clicked = shouldClick && leaves.length === 1 ? (leaves[0]!.click(), true) : false
    return {
      path: location.pathname,
      readyState: document.readyState,
      navigationRoots: roots.length,
      recommendationLabels: leaves.length,
      feedRoots,
      loginPrompt: exactButtonText('button, a, [role="button"]', '登录'),
      verificationPrompt: /验证码|安全验证|滑动验证/.test(document.body?.innerText || ''),
      bodyChildren: document.body?.children.length ?? 0,
      bodyTextLength: document.body?.innerText?.length ?? 0,
      appMounts: [...document.querySelectorAll('#root, #app, #__next, main')].filter(visible).length,
      iframeCount: document.querySelectorAll('iframe').length,
      clicked,
    }
  }, click)
}

function describeFeedNavigation(probe: FeedNavigationProbe) {
  const counts = (values?: Record<string, number>) => {
    const entries = Object.entries(values ?? {}).sort(([a], [b]) => a.localeCompare(b))
    return entries.length ? entries.map(([key, count]) => `${key}=${count}`).join(',') : '0'
  }
  return `路径 ${probe.path}，文档 ${probe.readyState}，首页 HTTP ${probe.httpStatus ?? '未知'}，导航区 ${probe.navigationRoots}，推荐文本项 ${probe.recommendationLabels}，推荐流 ${probe.feedRoots}，登录提示 ${probe.loginPrompt ? '有' : '无'}，验证提示 ${probe.verificationPrompt ? '有' : '无'}，页面根元素 ${probe.bodyChildren}，可见文字长度 ${probe.bodyTextLength}，应用挂载点 ${probe.appMounts}，iframe ${probe.iframeCount}，页面脚本错误 ${probe.pageErrors ?? 0}，请求失败 ${counts(probe.failedRequestsByType)}，HTTP错误 ${counts(probe.httpErrorsByType)}`
}

// The send action has not been attempted. The caller can safely release any reservation.
export class SendSkipped extends Notice {}
export class SendUnconfirmed extends Notice {}
export class DraftPresent extends Notice {}
export class LoginRequired extends Notice {
  constructor(readonly kind: 'login' | 'verify') {
    super(kind === 'verify' ? '抖音需要安全验证，请在专用浏览器中完成验证。' : '登录已失效，请重新登录。')
  }
}
export class AccountUnavailable extends Notice {}

async function sendCheck<T>(stage: string, check: () => Promise<T>) {
  try {
    return await check()
  } catch (e) {
    if (e instanceof Notice) throw e
    throw new SendSkipped(stage + '失败')
  }
}

// Empty contenteditable paragraphs can round-trip as extra line breaks.
// Write a stable layout and use the same representation for server echoes.
export function replyText(text: string) {
  return text
    .replace(/[\u200b\ufeff]/g, '')
    .replace(/[\t \u00a0]+/g, ' ')
    .replace(/(?: *[\r\n]+ *)+/g, '\n')
    .trim()
}

export function receipt(before: Bubble[], after: Bubble[], text: string, mentions: string[] = []) {
  if (!before.length) return
  const anchor = latest(before)
  const i = after.findIndex((m) => m.id === anchor)
  if (i < 0 || after.findLastIndex((m) => m.id === anchor) !== i) return
  const outgoing = after.slice(i + 1).filter(possibleOutgoing)
  const reply = outgoing[0]
  const expectedMentions = new Set(mentions)
  const actualMentions = new Set(reply?.group?.mentionedUsers ?? [])
  const textMatches =
    !!reply &&
    (replyText(reply.text) === replyText(text) ||
      (!!mentions.length && replyText(reply.text).endsWith(replyText(text))))
  if (
    outgoing.length === 1 &&
    reply?.side === 'out' &&
    textMatches &&
    [...expectedMentions].every((uid) => actualMentions.has(uid)) &&
    !before.some((m) => m.id === reply.id) &&
    !after.slice(0, i).some((m) => m.id === reply.id)
  )
    return reply.id
}

async function insertMentions(page: Page, field: Locator, mentions: string[]) {
  for (const uid of mentions) {
    await field.press('End')
    await field.type('@')
    const candidates = page.locator(mentionItem).filter({ visible: true })
    await candidates.first().waitFor({ timeout: 2200 }).catch(() => {})
    const selected = await page.evaluate((target) => {
      const visible = (el: Element) => !!el.getClientRects().length
      const nodes = [...document.querySelectorAll<HTMLElement>('.messageMsgInputmentionContainer .MentionMentionItemcontainer')]
        .filter(visible)
      for (const node of nodes) {
        const roots = [node, ...node.querySelectorAll<HTMLElement>('*')]
        for (const root of roots) {
          const key = Object.keys(root).find((name) => name.startsWith('__reactFiber$'))
          type Fiber = { return?: Fiber; memoizedProps?: { mentionItemInfo?: { uid?: unknown } } }
          let fiber = key ? (root as unknown as Record<string, Fiber>)[key] : undefined
          for (let depth = 0; fiber && depth < 8; depth++, fiber = fiber.return) {
            const candidate =
              fiber.memoizedProps?.mentionItemInfo?.uid ?? fiber.return?.memoizedProps?.mentionItemInfo?.uid
            if (String(candidate) === target) {
              node.click()
              return true
            }
          }
        }
      }
      return false
    }, uid)
    if (!selected) return false
    await wait(120)
  }
  return true
}

async function blocked(p: Page) {
  if (new URL(p.url()).origin !== base) throw new AccountUnavailable('抖音页面加载异常。')
  if (verifyText.test(await p.title())) return true
  return (
    (await p
      .locator('iframe[src*="captcha"], #captcha_container, [id*="captcha-verify"]')
      .filter({ visible: true })
      .first()
      .isVisible()) ||
    (await p
      .getByText(verifyText)
      .filter({ visible: true })
      .evaluateAll((els) =>
        els.some(
          (el) => !el.closest('.imContainer, [data-message-id], [data-message-server-id], [contenteditable]'),
        ),
      ))
  )
}

// Only detect whether the user still has a login or verification step to complete.
async function loginStep(frame: Frame): Promise<LoginStep | undefined> {
  const shows = (text: RegExp) => frame.getByText(text).filter({ visible: true }).first().isVisible()
  const title = await frame.title()
  const has = (selector: string) => frame.locator(selector).filter({ visible: true }).first().isVisible()
  const code = await has('input[autocomplete="one-time-code"],input[placeholder*="验证码"]')
  if (
    smsText.test(title) ||
    (await shows(smsText)) ||
    (code && !(await has('input[placeholder*="手机号"],input[autocomplete="tel"]'))) ||
    challengeText.test(title) ||
    verifyText.test(title) ||
    (await shows(challengeText)) ||
    (await shows(verifyText))
  )
    return { kind: 'verify' }
  for (const child of frame.childFrames()) {
    const el = await child.frameElement().catch(() => null)
    if (!el) continue
    try {
      if (!(await el.isVisible())) continue
      const step = await loginStep(child)
      if (step) return step
    } catch (error) {
      if (!child.isDetached()) throw error
    } finally {
      await el.dispose()
    }
  }
  if (
    code ||
    (await shows(confirmText)) ||
    (await shows(/^扫码登录$/)) ||
    (await has(loginButton + ', input[type=password]'))
  )
    return { kind: 'login' }
}

async function profile(p: Page) {
  return p.evaluate((selector) => {
    const visible = (el: Element) => el.getClientRects().length > 0
    const info = Array.from(document.querySelectorAll(selector)).find(visible)
    const names = '[data-e2e="user-info-name"], [data-e2e="user-name"], h1'
    const nickname =
      Array.from(info?.querySelectorAll(names + ', h2') ?? []).find(visible) ??
      Array.from(document.querySelectorAll(names)).find(visible)
    const root = nickname?.closest(selector) ?? info ?? nickname?.parentElement?.parentElement
    const text = (root as HTMLElement)?.innerText ?? ''
    const name = nickname?.textContent?.trim().slice(0, 80) ?? ''
    const number =
      (text + '\n' + document.body.innerText.slice(0, 1500))
        .replace(/[\u200b-\u200d\ufeff]/g, '')
        .match(/抖音号[：:\s]+([a-zA-Z0-9_.-]+)/)?.[1] ?? ''
    const edit = /^(?:编辑(?:个人)?(?:资料|主页|信息)|修改个人资料)$/
    const self = Array.from(
      document.querySelectorAll('button, [role=button], a, [title], [aria-label], span, div'),
    ).some((el) => {
      if (el.childElementCount > 2) return false
      const label = el.getAttribute('aria-label') || el.getAttribute('title') || el.textContent?.trim() || ''
      return edit.test(label) && visible(el) && (!!root?.contains(el) || el.matches('button, [role=button], a'))
    })
    const avatar = (root?.querySelector('img') as HTMLImageElement | null)?.src
    const relation = Array.from(document.querySelectorAll('button, [role=button],span,div')).some(
      (el) =>
        el.childElementCount <= 1 &&
        /^(互相关注|相互关注|互关)$/.test(el.textContent?.trim() ?? '') &&
        visible(el) &&
        (!!root?.contains(el) ||
          (!!nickname &&
            !!el.closest('button,[role=button]') &&
            Math.abs(nickname.getBoundingClientRect().top - el.getBoundingClientRect().top) < 160)),
    )
    return {
      name,
      number,
      avatar: avatar?.split('?')[0]?.split('/').at(-1)?.split('~')[0] ?? '',
      mutual: relation,
      self,
    }
  }, userInfo)
}

// The feed can replace /user/self on startup. Only follow the account navigation,
// never author links in videos or arbitrary redirects. The destination must still
// identify itself as the owner's profile before it can be used.
async function accountPath(p: Page) {
  return p.evaluate((origin) => {
    for (const item of document.querySelectorAll('[data-e2e="top-avatar"], nav a, aside a')) {
      if (!item.getClientRects().length) continue
      if (!item.matches('[data-e2e="top-avatar"]') && !/^(我|个人主页)$/.test(item.textContent?.trim() ?? ''))
        continue
      const link = item.closest('a') ?? item.querySelector('a')
      if (link?.origin === origin && /^\/user\/[a-zA-Z0-9_-]{5,200}\/?$/.test(link.pathname))
        return link.pathname
    }
  }, base)
}

type Peer = { id: string; uid?: string; name: string; avatar?: string }
type Chat = {
  page: Page
  peer: Peer
  opened: number
  reading?: Promise<void>
  checkedQuote?: string
  cleanup?: () => Promise<boolean>
}

function hasMedia(messages: Bubble[], ref: MediaRef) {
  return messages.some(
    ({ side, media }) =>
      side === 'in' &&
      media?.message === ref.message &&
      media.quoted === ref.quoted &&
      media.kind === ref.kind &&
      (ref.kind !== 'sticker' || (media.kind === 'sticker' && media.name === ref.name)) &&
      (ref.kind !== 'audio' || (media.kind === 'audio' && media.file === ref.file)) &&
      (ref.kind !== 'share' ||
        (media.kind === 'share' && media.item === ref.item && media.title === ref.title)) &&
      (ref.kind !== 'video' || (media.kind === 'video' && media.client === ref.client)),
  )
}

// Older layouts can only be used when the header links unambiguously identify this friend.
async function renderedSnapshot(p: Page, peer: Peer, catchUp: boolean) {
  const data = await p.evaluate(
    ({ peer, editor, base, catchUp }) => {
      if (location.origin !== base) return null
      const visible = (el: Element) => el.getClientRects().length > 0
      const pick = (root: Element | Document, s: string) =>
        Array.from(root.querySelectorAll<HTMLElement>(s)).find(visible)
      const boxes = Array.from(document.querySelectorAll<HTMLElement>(editor)).filter(visible)
      if (boxes.length !== 1) return null
      const box = boxes[0]!
      const headerSelector =
        '[class*="chatHeader"],[class*="chat-header"],[class*="chatMainHeader"],[class*="ChatHeader"],[data-e2e="chat-header"],header'
      let root = box.parentElement
      while (root && root !== document.body && !pick(root, headerSelector)) root = root.parentElement
      if (!root || root === document.body) return null
      const head = pick(root, headerSelector)
      if (
        !head ||
        /群聊|群成员|群公告|群设置|[（(]\s*\d+\s*人?\s*[）)]/.test(head.innerText) ||
        box.closest('[data-type="group"],[data-conversation-type="group"],[data-conversation-type="2"]')
      )
        return null
      // Names and avatars can be shared by different accounts.
      const links = Array.from(head.querySelectorAll<HTMLAnchorElement>('a[href*="/user/"]'))
      if (
        !links.length ||
        links.some((link) => link.origin !== base || link.pathname.replace(/\/$/, '') !== '/user/' + peer.id)
      )
        return null
      const avatarMatch = (el: Element | null | undefined) =>
        (peer.avatar?.length ?? 0) > 10 &&
        Array.from(el?.querySelectorAll('img') ?? []).some(
          (i) => i.src.split('?')[0]?.split('/').at(-1)?.split('~')[0] === peer.avatar,
        )
      const items = Array.from(
        root.querySelectorAll<HTMLElement>(
          '[data-message-id], [data-msg-id], [data-e2e="chat-message"], [class*="message-item-wrapper"], [class*="messageItem-wrapper"], [class*="messageItemWrapper"], [class*="messageMessageItem"], [class*="message-item-container"]',
        ),
      ).filter(visible)
      const itemSet = new Set(items)
      const outer = items
        .filter((el) => {
          for (let node = el.parentElement; node && node !== root; node = node.parentElement)
            if (itemSet.has(node)) return false
          return true
        })
        .slice(catchUp ? 0 : -60)
      const rows = outer.map((el) => {
        const attr = el.dataset.direction ?? ''
        const cls = el.className
        const icon = pick(el, '[class*="avatar"] img, img[class*="avatar"],[class*="Avatar"] img')
        const content = pick(
          el,
          '[data-e2e="message-text"],[class*="textMessage"],[class*="messageText"],[class*="text-message"],[class*="message-text"],[class*="text-content"],[class*="textContent"]',
        )
        const outgoing =
          attr === 'out' || /\b(self|outgoing|is-me|is-self|right)\b|isSelf|fromSelf|isMine/.test(cls)
        const incoming =
          attr === 'in' ||
          /\b(incoming|received|left)\b|fromOther/.test(cls) ||
          avatarMatch(icon?.parentElement)
        const side =
          outgoing === incoming ? ('unknown' as const) : outgoing ? ('out' as const) : ('in' as const)
        const unsupported = el.querySelector(
          'video,audio,[class*="shareCard"],[class*="videoCard"],[class*="sticker"],[class*="recall"],[class*="withdraw"]',
        )
        const text = unsupported ? '' : (content?.innerText ?? '').trim()
        const raw = el.dataset.messageId || el.dataset.msgId || el.getAttribute('data-client-message-id') || ''
        // Use the message's own metadata, never dates typed into the chat body.
        const stamp =
          el.dataset.timestamp ||
          el.dataset.sendTime ||
          el.dataset.createTime ||
          el.dataset.time ||
          el.querySelector('time[datetime]')?.getAttribute('datetime') ||
          ''
        return { raw, side, text, stamp }
      })
      return {
        rows,
        empty: !!pick(root, '[data-e2e="empty-chat"],[class*="emptyChat"]'),
        draft: (box.innerText || box.getAttribute('value') || '').trim(),
      }
    },
    { peer: { id: peer.id, avatar: peer.avatar }, editor, base, catchUp },
  )
  if (!data) return
  return {
    ...data,
    rows: data.rows.map(({ stamp, ...row }) => ({
      ...row,
      ignored: false,
      media: undefined,
      quote: undefined,
      time: messageTime(stamp),
    })),
  }
}

async function snapshot(p: Page, peer: Peer, owner?: string, catchUp = false) {
  const im = await imSnapshot(p, peer, owner, catchUp)
  if (isGroup(peer.id)) {
    if (!im) throw new FriendUnavailable('无法核对指定群聊')
    return { messages: im.rows.map(({ raw, ...line }): Bubble => ({ id: raw, ...line })), draft: im.draft }
  }
  const result = im ?? (await renderedSnapshot(p, peer, catchUp))
  if (!result || (!result.rows.length && !result.empty))
    throw new FriendUnavailable('无法可靠确认单聊对象或消息列表')
  const messages = result.rows.map((r, i) => {
    // With no exposed message ID, require overlapping history on the next read.
    const key =
      r.raw || JSON.stringify(result.rows.slice(Math.max(0, i - 3), i + 1).map((m) => [m.side, m.text, m.time]))
    const media = r.media
    // The reply is still the same incoming message if its quote loads or disappears later.
    // Preserve the existing cursor for stickers that older versions read as empty rows.
    const id =
      media && !media.quoted && media.kind !== 'sticker'
        ? digest(peer.id, key, r.side, media.kind, media.kind === 'share' ? media.item : '')
        : digest(peer.id, key, r.side, r.text)
    return { id, side: r.side, text: r.text, time: r.time, media, quote: r.quote, ignored: r.ignored }
  })
  return { messages, draft: result.draft }
}

// Wait only for missing data, never for an identity mismatch to go away.
async function readySnapshot(page: Page, peer: Peer, owner?: string, catchUp = false) {
  const deadline = Date.now() + 1500
  for (;;) {
    try {
      return await snapshot(page, peer, owner, catchUp)
    } catch (e) {
      if (!(e instanceof ChatLoading) || Date.now() >= deadline) throw e
      await wait(150)
    }
  }
}

export class DouyinBrowser implements Channel {
  private context?: BrowserContext
  private home?: Page
  private feed?: Page
  private feedReady = false
  private manual = false
  private kind?: BrowserKind
  private nativeWindowHandles: bigint[] = []
  private feedDiagnostics = new WeakMap<
    Page,
    {
      pageErrors: number
      failedRequests: number
      failedRequestsByType: Record<string, number>
      httpErrorsByType: Record<string, number>
    }
  >()
  private chats = new Map<string, Chat>()
  private owner?: string
  private selfData = new WeakMap<Page, Promise<WebProfile | undefined>>()
  private authAt = 0
  private probeAt = 0
  constructor(private root = dataRoot()) {}
  private async foreground(page: Page) {
    const context = this.context
    if (!context || page.isClosed()) return
    await this.setWindowVisible(true)
    const session =
      typeof context.newCDPSession === 'function'
        ? await context.newCDPSession(page).catch(() => undefined)
        : undefined
    if (session) {
      try {
        const { windowId } = await session.send('Browser.getWindowForTarget')
        await session.send('Browser.setWindowBounds', { windowId, bounds: { windowState: 'normal' } })
      } catch {
        // Some Chromium builds do not expose window bounds, tab activation still helps.
      } finally {
        await session.detach().catch(() => {})
      }
    }
    if (!page.isClosed()) await page.bringToFront()
  }
  private async setWindowVisible(visible: boolean) {
    if (process.platform !== 'win32') return
    const page = this.feed && !this.feed.isClosed() ? this.feed : this.home
    const refreshHandle = async () => {
      if (!page || page.isClosed()) return false
      const handle = await browserWindowHandle(page)
      if (!handle) return false
      this.nativeWindowHandles = [handle]
      return true
    }
    if (!this.nativeWindowHandles.length) await refreshHandle()
    if (!(await setBrowserWindowsVisible(this.nativeWindowHandles, visible))) {
      if (!(await refreshHandle()) || !(await setBrowserWindowsVisible(this.nativeWindowHandles, visible))) {
        throw new Notice(
          visible ? '无法显示专用浏览器窗口，请重新接管。' : '无法隐藏专用浏览器窗口，后台运行已停止。',
        )
      }
    }
  }
  private observeFeedPage(page: Page) {
    let diagnostics = this.feedDiagnostics.get(page)
    if (!diagnostics) {
      diagnostics = {
        pageErrors: 0,
        failedRequests: 0,
        failedRequestsByType: {},
        httpErrorsByType: {},
      }
      this.feedDiagnostics.set(page, diagnostics)
      if (typeof page.on === 'function') {
        page.on('pageerror', () => diagnostics!.pageErrors++)
        page.on('requestfailed', (request) => {
          const type = request.resourceType()
          if (type === 'document' || type === 'script' || type === 'xhr' || type === 'fetch') {
            diagnostics!.failedRequests++
            diagnostics!.failedRequestsByType[type] = (diagnostics!.failedRequestsByType[type] ?? 0) + 1
          }
        })
        page.on('response', (response) => {
          if (response.status() < 400) return
          const type = response.request().resourceType()
          if (type === 'document' || type === 'script' || type === 'xhr' || type === 'fetch')
            diagnostics!.httpErrorsByType[type] = (diagnostics!.httpErrorsByType[type] ?? 0) + 1
        })
      }
    }
    return diagnostics
  }
  alive() {
    return !!this.context && !!this.context.pages().length
  }
  async open(directory: string, manual: boolean, choice: BrowserChoice = { mode: 'auto' }) {
    if (process.platform === 'win32' && this.context && this.context.pages().length) {
      this.manual = manual
      if (manual) {
        const page = this.feed && !this.feed.isClosed() ? this.feed : this.home
        if (page && !page.isClosed()) await this.foreground(page)
      } else {
        await this.setWindowVisible(false)
      }
      if (this.kind) return this.kind
    }
    await this.close()
    const { path: executablePath, kind } = resolveBrowser(choice)
    try {
      const path = await profilePath(join(this.root, directory), kind)
      const previousWindows = new Set(await listBrowserWindows())
      const ctx = await chromium.launchPersistentContext(path, {
        executablePath,
        headless: process.platform !== 'win32' && !manual,
        acceptDownloads: false,
        viewport: { width: 1320, height: 840 },
        args: [
          '--mute-audio',
          '--disable-notifications',
          '--no-first-run',
          '--disable-session-crashed-bubble',
          ...(process.platform === 'win32' ? ['--start-minimized'] : []),
        ],
        ignoreDefaultArgs: manual ? ['--mute-audio'] : [],
        timeout: 20000,
      })
      this.context = ctx
      this.manual = manual
      this.kind = kind
      const discoveredWindows = await findNewBrowserWindows(previousWindows)
      ctx.setDefaultTimeout(4500)
      ctx.setDefaultNavigationTimeout(20000)
      ctx.on('close', () => {
        if (this.context === ctx) {
          this.context = undefined
          this.nativeWindowHandles = []
        }
      })
      const page = ctx.pages()[0] ?? (await ctx.newPage())
      for (const extra of ctx.pages().slice(1)) await extra.close()
      this.home = page
      const windowHandle = process.platform === 'win32' ? await browserWindowHandle(page) : undefined
      this.nativeWindowHandles = windowHandle ? [windowHandle] : discoveredWindows
      this.probeAt = 0
      this.authAt = 0
      if (!manual) await this.setWindowVisible(false)
      if (!manual) this.selfData.set(page, webProfile(page))
      await page.goto(base + '/user/self', { waitUntil: 'domcontentloaded' })
      if (manual) await this.foreground(page)
      else await this.setWindowVisible(false)
      return kind
    } catch (error) {
      await this.close()
      if (error instanceof Notice) throw error
      throw new Notice('浏览器启动或加载失败，请检查网络和浏览器，确认专用目录未被占用。')
    }
  }
  async close() {
    const ctx = this.context
    this.context = undefined
    this.selfData = new WeakMap()
    this.owner = undefined
    this.chats.clear()
    this.feed = undefined
    this.feedReady = false
    this.manual = false
    this.kind = undefined
    this.nativeWindowHandles = []
    this.home = undefined
    if (ctx) await ctx.close()
  }
  async erase(directory: string) {
    if (!/^[0-9a-f-]{36}$/.test(directory)) throw new Notice('登录目录无效。')
    await this.close()
    await rm(join(this.root, directory), { recursive: true, force: true, maxRetries: 3 })
  }
  private async visitSelf(p: Page, probePath?: string) {
    this.selfData.set(p, webProfile(p))
    await p.goto(base + (probePath ?? '/user/self'), { waitUntil: 'domcontentloaded' })
    await p
      .locator(userInfo + ', h1')
      .filter({ visible: true })
      .first()
      .waitFor({ timeout: 5000 })
      .catch(() => {})
  }
  private async checkPage(p: Page, remember = true): Promise<Identity | undefined> {
    if (await blocked(p)) return { kind: 'verify' }
    const step = await loginStep(p.mainFrame())
    if (step) return step
    const dom = await profile(p)
    const response = this.selfData.get(p)
    const api =
      dom.self && !this.owner ? await Promise.race([response, wait(500).then(() => undefined)]) : await response
    if (api && this.owner && this.owner !== api.uid)
      throw new AccountUnavailable('账号身份变化，等待核对原账号。')
    if (api && (await blocked(p))) return { kind: 'verify' }
    if (api?.number && dom.self && dom.number && dom.number !== api.number) return { kind: 'unconfirmed' }
    const self = api?.number ? api : dom
    if ((api?.number || (dom.self && new URL(p.url()).pathname.startsWith('/user/'))) && self.number) {
      if (remember) {
        this.owner = api?.uid
        this.authAt = Date.now()
        this.probeAt = 0
      }
      return {
        kind: 'ready',
        id: digest(self.number),
        label: (self.name || '抖音号') + ' · 尾号 ' + self.number.slice(-4),
      }
    }
  }
  // Keep cookie data local to this check. Callers only receive a boolean.
  async hasSession() {
    if (!this.context) return false
    const now = Date.now() / 1000
    return (await this.context.cookies(base + '/')).some(
      ({ name, value, expires, partitionKey }) =>
        (name === 'sessionid' || name === 'sessionid_ss') &&
        !partitionKey &&
        value.length > 0 &&
        value !== 'deleted' &&
        (expires === -1 || expires > now),
    )
  }
  // During login only look for blockers. Never navigate, click or capture the user's window.
  async loginComplete() {
    try {
      if (!(await this.hasSession())) return false
      const pages = this.context?.pages() ?? []
      for (const page of pages) {
        if (await blocked(page)) return false
        if (
          await page
            .locator('[role="dialog"], [aria-modal="true"], dialog[open]')
            .filter({ visible: true })
            .first()
            .isVisible()
        )
          return false
        if (await loginStep(page.mainFrame())) return false
      }
      return pages.length > 0
    } catch {
      // A redirect or closing popup can destroy the execution context mid-check.
      return false
    }
  }
  private async probeLogin(path = '/user/self', immediate = false) {
    // Only probe from the background browser when the feed replaces the profile.
    if (!this.probeAt && !immediate) this.probeAt = Date.now() + 6000
    if (Date.now() < this.probeAt) return
    this.probeAt = Date.now() + 30000
    return this.temporary(async (probe) => {
      await this.visitSelf(probe, path)
      const result = await this.checkPage(probe)
      if (result || path !== '/user/self') return result
      const link = await accountPath(probe)
      if (!link) return
      await this.visitSelf(probe, link)
      return this.checkPage(probe)
    }).catch(() => undefined)
  }
  async identity(refresh = false): Promise<Identity> {
    const p = this.home
    if (!p || p.isClosed()) throw new AccountUnavailable('浏览器已关闭。')
    // Check before navigating and again before trusting the result. A redirect
    // can revoke the cookie, and a cached profile can outlive a session.
    if (!(await this.hasSession())) return { kind: 'login' }
    if (refresh || (Date.now() - this.authAt > 180000 && this.authAt !== 0)) {
      this.probeAt = 0
      await this.visitSelf(p)
    }
    let result = await this.checkPage(p)
    if (!result) {
      const path = await accountPath(p)
      result = await this.probeLogin(path, !!path || refresh)
    }
    if (result?.kind !== 'ready') this.authAt = 0
    if (!(await this.hasSession())) return { kind: 'login' }
    return result ?? { kind: 'unconfirmed' }
  }
  private async verified(p: Page, id: string): Promise<Peer> {
    profileId.parse(id)
    const response = webProfile(p, id)
    await p.goto(base + '/user/' + id, { waitUntil: 'domcontentloaded' })
    // Modern pages can display a cached follow button before the relationship response.
    const api = this.owner
      ? await response
      : await Promise.race([
          response,
          p
            .getByText(/^(互相关注|相互关注|互关)$/)
            .first()
            .waitFor({ timeout: 6000 })
            .catch(() => {})
            .then(() => wait(400))
            .then(() => undefined),
        ])
    if (await blocked(p)) throw new LoginRequired('verify')
    if (new URL(p.url()).pathname.replace(/\/$/, '') !== '/user/' + id)
      throw new FriendUnavailable('好友主页发生跳转')
    if (api) {
      if (api.uid === this.owner) throw new FriendUnavailable('好友主页与本人账号相同')
      if (!api.mutual) throw new FriendUnavailable('好友主页返回的关注状态未能确认互相关注')
      return { uid: api.uid, name: api.name, id }
    }
    const data = await profile(p)
    if (this.owner || !data.mutual || !data.name || data.self) {
      const step = await loginStep(p.mainFrame())
      if (step) throw new LoginRequired(step.kind)
      throw new FriendUnavailable('好友主页资料不完整，未能确认互相关注')
    }
    return { ...data, id }
  }
  private async temporary<T>(use: (page: Page) => Promise<T>) {
    if (!this.context) throw new Notice('请先登录。')
    const p = await this.context.newPage()
    try {
      return await use(p)
    } finally {
      await p.close().catch(() => {})
    }
  }
  async inspect(id: string) {
    return this.temporary(async (p) => (await this.verified(p, id)).name)
  }
  async groups(account: string, valid: () => boolean) {
    return this.temporary(async (p) => {
      await this.visitSelf(p)
      const who = await this.checkPage(p, false)
      if (
        !valid() ||
        who?.kind !== 'ready' ||
        who.id !== account ||
        !(await this.selfData.get(p))?.uid ||
        !(await this.hasSession())
      )
        throw new Notice('无法核对当前登录账号，请重新连接。')
      try {
        return await groupList(p, valid)
      } catch {
        throw new Notice('群聊列表尚未就绪，请刷新重试。')
      }
    })
  }
  async mutuals(account: string, valid: () => boolean) {
    return this.temporary(async (p) => {
      await this.visitSelf(p)
      // The picker runs alongside active chats and must never change their verified owner.
      const who = await this.checkPage(p, false)
      if (who?.kind === 'verify') throw new Notice('请先人工接管，在抖音完成验证。')
      if (!valid() || who?.kind !== 'ready' || who.id !== account || !(await this.hasSession()))
        throw new Notice('无法核对当前登录账号，请重新连接。')
      const self = await this.selfData.get(p)
      try {
        return await readMutuals(p, self?.sec, valid)
      } finally {
        // A login prompt or challenge may replace the list instead of returning an error.
        if (valid() && !p.isClosed()) {
          if (await blocked(p)) throw new Notice('请先人工接管，在抖音完成验证。')
          if (!(await this.hasSession())) throw new Notice('登录已失效，请重新登录。')
        }
      }
    })
  }
  async release(id?: string) {
    for (const [uid, chat] of this.chats)
      if (!id || id === uid) {
        this.chats.delete(uid)
        await chat.page.close().catch(() => {})
      }
  }
  async reopenIfEmpty(id: string) {
    const chat = this.chats.get(id)
    if (!chat) return false
    // A missing header can be transient. Never discard a draft to repair it.
    if (!chat.page.isClosed()) {
      if (await blocked(chat.page)) throw new LoginRequired('verify')
      if (isGroup(id) && (await chat.page.locator('.MsgInputReferenceref_box:visible').count())) return false
      const empty = await chat.page
        .locator(editor)
        .evaluateAll((boxes) =>
          boxes.every(
            (el) =>
              !el.querySelector('img,video,audio') &&
              !(
                el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement
                  ? el.value
                  : (el.textContent ?? '')
              )
                .replace(/[\u200b\ufeff]/g, '')
                .trim(),
          ),
        )
      if (!empty) return false
    }
    await this.release(id)
    return true
  }
  async prepareChat(id: string, refresh = false) {
    await this.chat(id, refresh)
  }
  private async chat(id: string, refresh = false, verified?: Peer): Promise<Chat> {
    const existing = this.chats.get(id)
    if (existing) {
      if (existing.page.isClosed()) throw new FriendUnavailable('会话页面已关闭')
      if (await blocked(existing.page)) throw new LoginRequired('verify')
      if (isGroup(id)) return existing
      if (verified || refresh || Date.now() - existing.opened > 180000) {
        const peer = verified ?? (await this.temporary((p) => this.verified(p, id)))
        if (existing.peer.uid && peer.uid !== existing.peer.uid)
          throw new FriendUnavailable('未能重新核对原好友身份')
        existing.peer = peer
        existing.opened = Date.now()
      }
      return existing
    }
    if (!this.context) throw new Notice('请先连接浏览器。')
    const p = await this.context.newPage()
    let page = p
    try {
      if (isGroup(id)) {
        const owner = this.owner
        if (!owner) throw new FriendUnavailable('无法核对群聊所属账号')
        await this.visitSelf(p)
        const who = await this.checkPage(p, false)
        if (who?.kind === 'verify' || who?.kind === 'login') throw new LoginRequired(who.kind)
        if (who?.kind !== 'ready' || (await this.selfData.get(p))?.uid !== owner)
          throw new FriendUnavailable('无法核对群聊所属账号')
        const list = await groupList(p, () => this.owner === owner && !p.isClosed(), id)
        const peer = list.items[0]
        if (peer?.id !== id) throw new FriendUnavailable('未能核对指定群聊')
        const chat = { page: p, peer, opened: Date.now() }
        this.chats.set(id, chat)
        return chat
      }
      const peer = await this.verified(p, id)
      const action = p.getByText(/^私信$/).filter({ visible: true })
      await action
        .first()
        .waitFor({ timeout: 5000 })
        .catch(() => {})
      if ((await action.count()) !== 1) throw new FriendUnavailable('未找到唯一的私信入口')
      const popup = p.waitForEvent('popup', { timeout: 1800 }).catch(() => null)
      await action.click()
      page = (await popup) ?? p
      if (page !== p) await p.close()
      await page.locator(editor).filter({ visible: true }).first().waitFor({ timeout: 9000 })
      if (await blocked(page)) throw new LoginRequired('verify')
      if (!peer.uid) await wait(700)
      const chat = { page, peer, opened: Date.now() }
      this.chats.set(id, chat)
      return chat
    } catch (e) {
      try {
        if (!page.isClosed() && !(e instanceof LoginRequired) && new URL(page.url()).origin === base) {
          if (await blocked(page)) throw new LoginRequired('verify')
          if (!(await this.hasSession())) throw new LoginRequired('login')
        }
      } finally {
        await page.close().catch(() => {})
      }
      throw e
    }
  }
  async read(id: string, catchUp = false, refresh = false) {
    const opening = !this.chats.has(id)
    const chat = await this.chat(id, refresh)
    const { page, peer } = chat
    // On first open, wait briefly for the entire verified snapshot. A visible
    // message alone says nothing about whether the header has finished loading.
    let v = await (opening ? readySnapshot : snapshot)(page, peer, this.owner, catchUp)
    if (chat.cleanup) {
      if (!(await chat.cleanup())) throw new ChatLoading('正在复查上次未清理的回复')
      delete chat.cleanup
      v = await snapshot(page, peer, this.owner, catchUp)
    }
    // The card can mount just after the question. Give it one more render
    // before advancing the cursor, without repeatedly waiting on withdrawn quotes.
    const last = lastMessage(v.messages)
    if (!v.draft && last?.quote === 'unavailable' && chat.checkedQuote !== last.id) {
      chat.checkedQuote = last.id
      await wait(350)
      v = await snapshot(page, peer, this.owner, catchUp)
    }
    if (isGroup(id) && !v.draft) {
      const state = await groupEditor(page)
      if (!state) throw new ChatLoading('群聊输入框尚未就绪')
      if (state.target) throw new DraftPresent('检测到未发送的引用')
    }
    if (v.draft) throw new DraftPresent('检测到未发送的输入内容，已暂停以便本人处理。')
    return v.messages
  }
  async media(
    id: string,
    ref: MediaRef,
    anchor: string,
    signal: AbortSignal,
    vision = true,
    target?: GroupTarget,
  ) {
    const chat = this.chats.get(id)
    if (!chat) throw new MediaChanged()
    const matches = async () => {
      signal.throwIfAborted()
      if (chat !== this.chats.get(id) || !(await this.hasSession()) || (await blocked(chat.page))) return false
      const { messages, draft } = await snapshot(chat.page, chat.peer, this.owner)
      return (
        !draft &&
        (isGroup(id)
          ? target
            ? matchesGroupTarget(messages, anchor, target) &&
              (ref.message === anchor || target.related?.some((r) => r.id === ref.message))
            : messages.some((r) => r.id === anchor && r.side === 'in' && r.media?.message === ref.message)
          : latest(messages) === anchor) &&
        hasMedia(messages, ref)
      )
    }
    // Serialize previews per chat. Other friends and the normal poll keep running.
    const job = (chat.reading ?? Promise.resolve()).then(async () => {
      if (!(await matches().catch(() => false))) throw new MediaChanged()
      const read =
        ref.kind === 'audio' ? readVoice(chat.page, ref, signal) : readVisual(chat.page, ref, signal, vision)
      const part = await read.catch(() => undefined)
      signal.throwIfAborted()
      if (!(await matches().catch(() => false))) throw new MediaChanged()
      return part
    })
    chat.reading = job.then(
      () => {},
      () => {},
    )
    return job
  }
  async send(
    id: string,
    account: string,
    expected: string,
    text: string,
    valid: () => boolean,
    prepare: () => Promise<void>,
    media: MediaRef[] = [],
    quotes: string[] = [],
    target?: GroupTarget,
    mentions: string[] = [],
  ) {
    const who = await sendCheck('核对登录账号', () => this.identity(true))
    if (who.kind === 'login' || who.kind === 'verify') throw new LoginRequired(who.kind)
    if (who.kind !== 'ready' || who.id !== account)
      throw new AccountUnavailable('无法核对原账号身份，停止发送。')
    if (!valid()) return false
    if ((!isGroup(id) && (target || mentions.length)) || (mentions.length && !target)) return false
    if (
      mentions.some((uid) => !/^[1-9]\d{0,19}$/.test(uid) || uid === account) ||
      new Set(mentions).size !== mentions.length
    )
      return false
    const peer =
      target || isGroup(id)
        ? undefined
        : await sendCheck('核对互关关系', () => this.temporary((p) => this.verified(p, id)))
    if (!valid()) return false
    const chat = await sendCheck('打开会话', () => this.chat(id, false, peer))
    if (!target && !isGroup(id) && chat.peer.uid && !peer?.uid)
      throw new SendSkipped('未能重新取得好友身份信息')
    await chat.reading
    if (!valid() || chat !== this.chats.get(id)) return false
    const { page } = chat
    if (await page.locator('.commonFavoriteMediaPreviewpreview:visible').count())
      throw new SendSkipped('媒体预览尚未关闭')
    const read = () => readySnapshot(page, chat.peer, this.owner)
    const current = (rows: Bubble[]) =>
      valid() &&
      (target ? matchesGroupTarget(rows, expected, target) : latest(rows) === expected) &&
      media.every((ref) => hasMedia(rows, ref)) &&
      quotes.every((key) => rows.some((row) => row.quote && quoteKey(row) === key))
    const before = await sendCheck('核对会话', read)
    if (!current(before.messages) || before.draft) return false
    const referenced = async (automatic = false) => {
      if (!target) return true
      const e = await groupEditor(page)
      return (
        e?.target === expected && e.group === id && e.sender === target.sender && (!automatic || e.automatic)
      )
    }
    if (isGroup(id)) {
      const state = await groupEditor(page)
      if (!state) throw new ChatLoading('群聊输入框尚未就绪')
      if (state.target || state.draft) throw new DraftPresent('检测到未发送的群聊内容或引用，请先处理。')
    }
    const input = page.locator(editor).filter({ visible: true })
    const send = page.locator(sendButton).filter({ visible: true })
    if ((await sendCheck('查找输入框', () => input.count())) !== 1) throw new SendSkipped('未找到唯一的输入框')
    text = replyText(text)
    if (!text) return false
    const field = await sendCheck('核对输入框', () => input.elementHandle({ timeout: 1500 }))
    // Bind cleanup to the exact editor and unmodified content. An intervening
    // input event, even one that changes only whitespace, revokes ownership.
    const guard = await sendCheck('核对草稿', () =>
      field.evaluateHandle((el) => {
        let changed = false
        const onInput = () => {
          changed = true
        }
        return {
          watch: () => el.addEventListener('input', onInput, true),
          untouched: () => el.isConnected && !changed && !el.querySelector('img,video,audio'),
          release: () => el.removeEventListener('input', onInput, true),
        }
      }),
    )
    const untouched = () => guard.evaluate((g) => g.untouched()).catch(() => false)
    const release = async () => {
      await guard.evaluate((g) => g.release()).catch(() => {})
      await guard.dispose().catch(() => {})
      await field.dispose().catch(() => {})
    }
    let ownsReference = false
    let expectedDraft = text
    const cleanup = async () => {
      const current = await read().catch(() => undefined)
      if (!current) return false
      const owned = (await untouched()) && (!target || (ownsReference && (await referenced())))
      if (owned && (replyText(current.draft) === text || replyText(current.draft) === replyText(expectedDraft))) {
        try {
          await field.fill('', { timeout: 1500 })
        } catch {
          return false
        }
      }
      if (target && owned) await clearReply(page, id, expected, target.sender).catch(() => false)
      await release()
      return true
    }
    let confirmed = false
    try {
      if (!valid()) return false
      if (target) {
        if (!(await sendCheck('选中群聊原消息', () => selectReply(page, id, expected, target.sender))))
          throw new SendSkipped('未能核对群聊引用')
        ownsReference = true
        if (!valid() || !(await referenced(true)) || !valid()) return false
      }
      if (mentions.length) {
        if (!(await sendCheck('选择群聊@对象', () => insertMentions(page, input, mentions))))
          throw new SendSkipped('未能在群聊候选列表中找到指定的@对象')
        const prefix = await sendCheck('核对群聊@对象', () => input.innerText())
        if (!prefix.trim()) throw new SendSkipped('群聊@对象未插入输入框')
        await sendCheck('填写回复正文', async () => {
          await field.press('End')
          await page.keyboard.insertText(text)
        })
        expectedDraft = await sendCheck('核对回复草稿', () => input.innerText())
      } else {
        await sendCheck('填写回复', () => field.fill(text))
      }
      // One fill can emit several input events for a multiline message.
      await sendCheck('核对输入框', () => guard.evaluate((g) => g.watch()))
      const check = await sendCheck('核对输入内容', read)
      if (!current(check.messages)) return false
      if (!check.draft) throw new SendSkipped('输入框未保留回复')
      if (replyText(check.draft) !== replyText(expectedDraft) || !(await untouched())) return false
      const count = await sendCheck('查找发送按钮', () => send.count())
      if (count > 1) throw new SendSkipped('发送按钮不唯一')
      // Wait out transient overlays or disabled buttons before recording an attempt.
      if (count === 1) await sendCheck('等待发送按钮可用', () => send.click({ trial: true, timeout: 3500 }))
      // Persist the intent late, then recheck the page after the asynchronous write.
      await prepare()
      if (!valid()) return false
      if (!(await sendCheck('复核登录状态', () => this.hasSession()))) throw new LoginRequired('login')
      const final = await sendCheck('复核会话', read)
      if (!current(final.messages) || !(await referenced()) || !valid()) return false
      if (!final.draft) throw new SendSkipped('输入框在提交前已重置')
      if (final.draft !== check.draft || !(await untouched()) || !valid()) return false
      let clickFailed = false
      try {
        if (count === 1) await send.click({ timeout: 1500 })
        else await input.press('Enter', { timeout: 1500 })
      } catch {
        // A browser timeout can happen after the event has already reached the page.
        clickFailed = true
      }
      // Only poll the original chat. Never click again, even if the receipt is late.
      const deadline = Date.now() + 8000
      while (Date.now() < deadline && valid()) {
        await wait(350)
        try {
          const after = await snapshot(page, chat.peer, this.owner)
          const result = receipt(final.messages, after.messages, text, mentions)
          if (result) {
            if (target) {
              const quote = after.messages.find((r) => r.id === result)?.quote
              if (!quote || quote === 'unavailable' || quote.original !== expected) continue
            }
            if (after.draft) await cleanup()
            confirmed = true
            return target ? { id: result, messages: after.messages } : result
          }
          if (after.draft) continue
        } catch (e) {
          if (e instanceof ChatLoading) continue
          throw new SendUnconfirmed('提交后无法核对原会话')
        }
      }
      if (clickFailed) throw new SendUnconfirmed('提交发送操作时未收到确认')
      throw new SendUnconfirmed(valid() ? '等待原会话发送回执超时' : '核对发送回执时运行状态已变更')
    } finally {
      if (confirmed || this.chats.get(id) !== chat) await release()
      else if (!(await cleanup())) chat.cleanup = cleanup
    }
  }
  private async feedPage(signal: AbortSignal) {
    if (!this.context) throw new AccountUnavailable('浏览器已关闭。')
    let page = this.feed
    if (!page || page.isClosed()) {
      page = await this.context.newPage()
      this.feed = page
      this.feedReady = false
    }
    const diagnostics = this.observeFeedPage(page)
    let homeHttpStatus: number | undefined
    const describe = (probe: FeedNavigationProbe) =>
      describeFeedNavigation({
        ...probe,
        httpStatus: homeHttpStatus,
        pageErrors: diagnostics.pageErrors,
        failedRequests: diagnostics.failedRequests,
        failedRequestsByType: diagnostics.failedRequestsByType,
        httpErrorsByType: diagnostics.httpErrorsByType,
      })
    signal.throwIfAborted()
    const url = new URL(page.url())
    if (this.feedReady && (url.origin !== base || url.pathname !== '/')) this.feedReady = false
    if (!this.feedReady) {
      // The old query route now lands on Douyin's curated grid. Start at the
      // site shell and use its actual recommendation navigation entry instead.
      if (url.origin !== base || url.pathname !== '/') {
        const response = await page.goto(base + '/', { waitUntil: 'domcontentloaded' })
        homeHttpStatus = response?.status()
      }
      signal.throwIfAborted()
      if (!(await this.hasSession())) throw new LoginRequired('login')
      const feed = page.locator('.recommend-slidelist')
      if (await feed.isVisible().catch(() => false)) {
        this.feedReady = true
      } else {
        const recommendation = page.getByRole('link', { name: '推荐', exact: true }).filter({ visible: true })
        const waitForFeed = async () => {
          signal.throwIfAborted()
          try {
            await feed.waitFor({ state: 'visible', timeout: 12000 })
            this.feedReady = true
          } catch {
            signal.throwIfAborted()
            throw new ChatLoading('推荐入口已打开，但推荐流列表尚未加载出来')
          }
        }
        const initialNavigation = await probeRecommendationNavigation(page, true)
        if (initialNavigation.clicked) {
          await waitForFeed()
        } else {
          try {
            await recommendation.first().waitFor({ state: 'visible', timeout: 7000 })
          } catch {
            signal.throwIfAborted()
            if (!(await this.hasSession())) throw new LoginRequired('login')
            if (await feed.isVisible().catch(() => false)) {
              this.feedReady = true
            } else {
              const alternate = await probeRecommendationNavigation(page, true)
              if (alternate.clicked) {
                await waitForFeed()
              } else {
                // A timed-out root navigation can leave the SPA at `/` without its
                // navigation shell. Reload the shell once before giving up so the
                // next scheduled retry does not wait forever on the stale document.
                try {
                  const response = await page.goto(base + '/', { waitUntil: 'domcontentloaded' })
                  homeHttpStatus = response?.status()
                } catch {
                  signal.throwIfAborted()
                  throw new ChatLoading('推荐页首页重新加载失败，将自动复查')
                }
                signal.throwIfAborted()
                if (!(await this.hasSession())) throw new LoginRequired('login')
                try {
                  await recommendation.first().waitFor({ state: 'visible', timeout: 12000 })
                } catch {
                  signal.throwIfAborted()
                  if (await feed.isVisible().catch(() => false)) this.feedReady = true
                  else {
                    const fallback = await probeRecommendationNavigation(page, true)
                    if (!fallback.clicked)
                      throw new ChatLoading(
                        '抖音首页未显示推荐入口，已自动重新加载并继续复查（' +
                          describe(fallback) +
                          '）',
                      )
                    await waitForFeed()
                  }
                }
              }
            }
          }
        }
        if (!this.feedReady) {
          if ((await recommendation.count()) === 1) {
            await recommendation.click()
            await waitForFeed()
          } else {
            const alternate = await probeRecommendationNavigation(page, true)
            if (!alternate.clicked)
              throw new ChatLoading('未找到唯一的推荐流入口（' + describe(alternate) + '）')
            await waitForFeed()
          }
        }
      }
    }
    if (!(await this.hasSession())) throw new LoginRequired('login')
    // Do not use the account-wide blocked() detector on the background feed
    // page. Douyin can leave a stale captcha iframe or challenge marker in a
    // feed card even while the visible takeover page is usable. The feed is
    // considered readable only when feedIdentity/feedRead can find a work.
    await this.dismissFeedGuide(page, signal)
    return page
  }
  async closeFeedTab() {
    const page = this.feed
    this.feed = undefined
    this.feedReady = false
    if (page && !page.isClosed()) await page.close()
  }
  private async dismissFeedGuide(page: Page, signal: AbortSignal) {
    signal.throwIfAborted()
    const result = await page.evaluate(() => {
      const visible = (el: Element) => el.getClientRects().length > 0
      const root = document.querySelector('.recommend-slidelist')
      if (!root) return { found: false }
      const masks = [...root.querySelectorAll<HTMLElement>('[data-e2e="recommend-guide-mask"]')].filter(visible)
      if (!masks.length) return { found: false }
      if (masks.length !== 1) return { found: true, dismissed: false }
      const mask = masks[0]!
      const text = (mask.innerText || '').replace(/\s+/g, ' ')
      const buttons = [...mask.querySelectorAll<HTMLButtonElement>('button')].filter(
        (button) => visible(button) && button.innerText.trim() === '我知道了',
      )
      if (
        !text.includes('查看更多推荐视频') ||
        !text.includes('键盘上下键') ||
        buttons.length !== 1 ||
        mask.closest('.componentsRightPanelwrapper, [role="dialog"], [aria-modal="true"]')
      )
        return { found: true, dismissed: false }
      buttons[0]!.click()
      return { found: true, dismissed: true }
    })
    signal.throwIfAborted()
    if (result.found && !result.dismissed) throw new ChatLoading('推荐流的操作引导尚未能安全关闭')
    if (result.dismissed) {
      await page
        .locator('.recommend-slidelist [data-e2e="recommend-guide-mask"]')
        .waitFor({ state: 'detached', timeout: 1500 })
        .catch(() => {})
    }
  }
  async feedRead(signal: AbortSignal, vision = true): Promise<FeedItem> {
    const page = await this.feedPage(signal)
    const deadline = Date.now() + 9000
    let info: Awaited<ReturnType<typeof feedIdentity>>
    while (Date.now() < deadline) {
      signal.throwIfAborted()
      info = await feedIdentity(page)
      if (info) break
      await wait(180)
    }
    if (!info) throw new ChatLoading('推荐流尚未加载出作品')
    if (info.advertisement || info.livestream)
      return {
        id: info.id,
        ...(info.title && { title: info.title }),
        ...(info.advertisement && { advertisement: true }),
        ...(info.livestream && { livestream: true }),
      }
    const root = page.locator('[data-e2e-vid="' + info.id + '"]:visible').first()
    const ref: MediaRef = { kind: 'share', message: 'feed:' + info.id, item: info.id, title: info.title }
    const video = await readClip(page, root, ref, signal, vision)
    if (!video) throw new MediaChanged()
    return { id: info.id, ...(info.title && { title: info.title }), video }
  }
  async feedNext(signal: AbortSignal) {
    const page = await this.feedPage(signal)
    const before = (await feedIdentity(page))?.id
    await page.keyboard.press('ArrowDown')
    const deadline = Date.now() + 8000
    while (Date.now() < deadline) {
      signal.throwIfAborted()
      const after = (await feedIdentity(page))?.id
      if (after && after !== before) return
      await wait(180)
    }
    throw new ChatLoading('推荐流未能切换到下一条作品')
  }
  async feedAction(action: FeedAction, payload: { comment?: string; target?: string }, signal: AbortSignal) {
    const page = await this.feedPage(signal)
    const root = page
      .locator('[data-e2e="feed-active-video"]:visible, [data-e2e-vid]:visible')
      .filter({ has: page.locator('video') })
      .first()
    if ((await root.count()) !== 1) return { status: 'failed' as const, note: '未找到唯一的当前作品' }
    signal.throwIfAborted()
    if (action === 'like' || action === 'favorite') {
      const result = await root.evaluate((element, labels) => {
        const visible = (el: Element) => !!el.getClientRects().length
        const nodes = [
          ...element.querySelectorAll<HTMLElement>('button,[role="button"],[aria-label],[title]'),
        ].filter(visible)
        const wanted = nodes.filter((node) => {
          const text = [node.getAttribute('aria-label'), node.getAttribute('title'), node.innerText]
            .filter(Boolean)
            .join(' ')
          return labels.some((label) => text.includes(label))
        })
        if (wanted.length !== 1) return { found: false, active: false }
        const node = wanted[0]!
        const text = [node.getAttribute('aria-label'), node.getAttribute('title'), node.innerText]
          .filter(Boolean)
          .join(' ')
        const active =
          node.getAttribute('aria-pressed') === 'true' ||
          /取消|已(?:点|收)/.test(text) ||
          /active|selected|liked|collected/i.test(node.className)
        if (!active) node.click()
        return { found: true, active }
      }, feedActionLabels[action])
      if (!result.found)
        return {
          status: 'failed' as const,
          note: '未找到唯一的' + (action === 'like' ? '点赞' : '收藏') + '控件',
        }
      return {
        status: result.active ? ('skipped' as const) : ('success' as const),
        ...(result.active && { note: '当前作品已经执行过该操作' }),
      }
    }
    const labels = feedActionLabels[action]
    const button = page
      .locator('button,[role="button"],[aria-label],[title]')
      .filter({ visible: true })
      .filter({ hasText: new RegExp(labels.join('|')) })
    if ((await button.count()) !== 1)
      return {
        status: 'failed' as const,
        note: '未找到唯一的' + (action === 'comment' ? '评论' : '分享') + '控件',
      }
    await button.click()
    if (action === 'comment') {
      const text = payload.comment?.trim()
      if (!text) return { status: 'skipped' as const, note: '模型没有生成评论' }
      const input = page.locator('textarea:visible,[contenteditable="true"]:visible').last()
      if ((await input.count()) !== 1) return { status: 'failed' as const, note: '未找到评论输入框' }
      await input.fill(text)
      const publish = page
        .locator('button,[role="button"]')
        .filter({ visible: true })
        .filter({ hasText: /发布|发送|评论/ })
      if ((await publish.count()) !== 1) return { status: 'failed' as const, note: '未找到评论发布按钮' }
      await publish.click()
      return { status: 'success' as const }
    }
    const target = payload.target?.trim()
    if (!target) return { status: 'failed' as const, note: '没有分享目标' }
    const recipient = page.getByText(target, { exact: true }).filter({ visible: true })
    if ((await recipient.count()) !== 1) return { status: 'failed' as const, note: '未找到分享目标' }
    await recipient.click()
    const send = page
      .locator('button,[role="button"]')
      .filter({ visible: true })
      .filter({ hasText: /发送|分享/ })
    if ((await send.count()) !== 1) return { status: 'failed' as const, note: '未找到分享发送按钮' }
    await send.click()
    return { status: 'success' as const }
  }
}
