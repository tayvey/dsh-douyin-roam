import { existsSync } from 'node:fs'
import { mkdir, rm } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { chromium, type BrowserContext, type Frame, type Page } from 'playwright-core'
import { digest, Notice, profileId } from './state.js'

type LoginStep = { kind: 'confirm'; mobile: boolean } | { kind: 'verify'; method?: 'sms' }
export type Identity =
  | { kind: 'ready'; id: string; label: string }
  | { kind: 'login'; qr?: string }
  | { kind: 'unconfirmed' }
  | LoginStep
export type Bubble = { id: string; side: 'in' | 'out' | 'unknown'; text: string; time?: number }
export interface Channel {
  open(directory: string, manual: boolean): Promise<void>
  close(): Promise<void>
  erase(directory: string): Promise<void>
  identity(refresh?: boolean): Promise<Identity>
  loginComplete(): Promise<boolean>
  inspect(id: string): Promise<string>
  read(id: string): Promise<Bubble[]>
  send(
    id: string,
    account: string,
    expected: string,
    text: string,
    valid: () => boolean,
  ): Promise<string | false>
  release(id?: string): Promise<void>
  alive(): boolean
}
export function peerId(link: string) {
  let uid = ''
  try {
    const url = new URL(link.trim())
    if (url.origin === 'https://www.douyin.com') uid = url.pathname.match(/^\/user\/([^/]+)\/?$/)?.[1] ?? ''
  } catch {}
  if (!profileId.safeParse(uid).success)
    throw new Notice('请粘贴好友的网页版主页地址，例如 https://www.douyin.com/user/…')
  return uid
}
export function browserPath() {
  const candidates = [
    process.env.DSH_ROAM_BROWSER,
    ...[process.env['ProgramFiles(x86)'], process.env.ProgramFiles, process.env.LOCALAPPDATA]
      .filter((p): p is string => Boolean(p))
      .flatMap((p) => [
        join(p, 'Microsoft/Edge/Application/msedge.exe'),
        join(p, 'Google/Chrome/Application/chrome.exe'),
      ]),
    '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/usr/bin/microsoft-edge',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    chromium.executablePath(),
  ]
  const path = candidates.find((p): p is string => !!p && existsSync(p))
  if (!path)
    throw new Notice('没有找到 Edge 或 Chrome。请安装浏览器，或设置 DSH_ROAM_BROWSER 为其可执行文件路径。')
  return path
}
const base = 'https://www.douyin.com'
const editor =
  '[class*="chatMain"] [contenteditable="true"], [class*="inputArea"] [contenteditable="true"], [data-e2e="chat-input"], .public-DraftEditor-content[contenteditable="true"], .ProseMirror[contenteditable="true"]'
const verifyText = /验证码中间页|完成安全验证|请完成.{0,6}验证|拖动.{0,8}滑块|环境存在风险/
const smsText =
  /^(?:短信验证|手机(?:号|短信)?验证|验证(?:绑定)?手机(?:号)?|短信验证码验证)$|请(?:使用|通过|完成|进行)?(?:绑定)?(?:手机(?:号|短信)?|短信)验证(?!码)|请验证(?:绑定的?)?手机号|验证码已发送|已(?:向|给).{1,30}发送.{0,6}验证码|请输入.{0,10}收到的.{0,4}验证码/
const challengeText =
  /^(?:安全验证|身份验证|身份核验|验证身份|选择验证方式|账号验证)$|请选择验证方式|为保障.{0,12}安全.{0,16}验证/
const confirmText = /扫码成功|已扫码|请在.{0,12}(?:手机|抖音|App).{0,10}确认(?:登录)?$/i
const loginButton = '[data-e2e="top-login-button"],button:text-is("登录"), [role="button"]:text-is("登录")'
const qrImage =
  '[class*="qrcode" i] canvas, [class*="qrcode" i] img, [class*="qr-code" i] img, img[alt*="二维码"]'
const userInfo = '[data-e2e="user-info"], [data-e2e="user-detail"], [class*="userInfo"]'
const sendButton =
  'button:text-is("发送"), [role="button"]:text-is("发送"), [class*="sendButton"]:text-is("发送"), [data-e2e="chat-send"]'
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))
export const latest = (messages: Bubble[]) => messages.at(-1)?.id ?? 'empty'

async function blocked(p: Page) {
  if (new URL(p.url()).origin !== base || verifyText.test(await p.title())) return true
  return (
    (await p
      .locator('iframe[src*="captcha"], #captcha_container, [id*="captcha-verify"]')
      .filter({ visible: true })
      .first()
      .isVisible()) || (await p.getByText(verifyText).filter({ visible: true }).first().isVisible())
  )
}

// A login page may offer SMS sign-in next to a perfectly valid QR code.
// Check the active challenge without extracting any phone numbers or codes.
async function loginStep(frame: Frame, afterQR: boolean): Promise<LoginStep | undefined> {
  const shows = (text: RegExp) => frame.getByText(text).filter({ visible: true }).first().isVisible()
  const title = await frame.title()
  if (smsText.test(title) || (await shows(smsText))) return { kind: 'verify', method: 'sms' }
  if (afterQR) {
    const has = (selector: string) => frame.locator(selector).filter({ visible: true }).first().isVisible()
    if (
      (await has('input[autocomplete="one-time-code"],input[placeholder*="验证码"]')) &&
      !(await has('input[placeholder*="手机号"],input[autocomplete="tel"]')) &&
      (await shows(/重新发送|重新获取|秒后重发|发送短信|获取验证码|发送验证码/))
    )
      return { kind: 'verify', method: 'sms' }
  }
  if (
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
      const step = await loginStep(child, afterQR)
      if (step) return step
    } catch (error) {
      if (!child.isDetached()) throw error
    } finally {
      await el.dispose()
    }
  }
  if (await shows(confirmText)) return { kind: 'confirm', mobile: true }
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

type Peer = Awaited<ReturnType<typeof profile>> & { id: string }
type Chat = { page: Page; peer: Peer; opened: number }

// All selectors operate on the rendered page. No cookies, private APIs or chat traffic are read.
async function snapshot(p: Page, peer: Peer) {
  const result = await p.evaluate(
    ({ peer, editor, base }) => {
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
        peer.avatar.length > 10 &&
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
        .slice(-60)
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
        const time = Number(el.dataset.timestamp || 0)
        return { raw, side, text, time: time > 0 ? (time < 1e12 ? time * 1000 : time) : undefined }
      })
      return {
        rows,
        empty: !!pick(root, '[data-e2e="empty-chat"],[class*="emptyChat"]'),
        draft: (box.innerText || box.getAttribute('value') || '').trim(),
      }
    },
    { peer, editor, base },
  )
  if (!result || (!result.rows.length && !result.empty))
    throw new Notice('无法可靠确认单聊对象或消息列表，已暂停。请打开浏览器核对页面。')
  const messages = result.rows.map((r, i) => {
    // With no exposed message ID, require overlapping history on the next read.
    const key =
      r.raw || JSON.stringify(result.rows.slice(Math.max(0, i - 3), i + 1).map((m) => [m.side, m.text, m.time]))
    return { id: digest(peer.id, key, r.side, r.text), side: r.side, text: r.text, time: r.time }
  })
  return { messages, draft: result.draft }
}

export class DouyinBrowser implements Channel {
  private context?: BrowserContext
  private home?: Page
  private chats = new Map<string, Chat>()
  private authAt = 0
  private prompted = false
  private hadQR = false
  private probeAt = 0
  constructor(
    private root = join(process.env.DSH_HOME?.trim() || join(homedir(), '.dsh'), 'data', 'douyin-roam'),
  ) {}
  alive() {
    return !!this.context && !!this.context.pages().length
  }
  async open(directory: string, manual: boolean) {
    await this.close()
    const executablePath = browserPath()
    const path = join(this.root, directory)
    await mkdir(path, { recursive: true, mode: 0o700 })
    try {
      const ctx = await chromium.launchPersistentContext(path, {
        executablePath,
        headless: !manual,
        acceptDownloads: false,
        viewport: { width: 1320, height: 840 },
        args: ['--mute-audio', '--disable-notifications', '--no-first-run', '--disable-session-crashed-bubble'],
        ignoreDefaultArgs: manual ? ['--mute-audio'] : [],
        timeout: 20000,
      })
      this.context = ctx
      ctx.setDefaultTimeout(4500)
      ctx.setDefaultNavigationTimeout(20000)
      ctx.on('close', () => {
        if (this.context === ctx) this.context = undefined
      })
      const page = ctx.pages()[0] ?? (await ctx.newPage())
      for (const extra of ctx.pages().slice(1)) await extra.close()
      this.home = page
      this.prompted = false
      this.hadQR = false
      this.probeAt = 0
      this.authAt = 0
      await page.goto(base + '/user/self', { waitUntil: 'domcontentloaded' })
    } catch {
      await this.close()
      throw new Notice('浏览器启动或加载失败，请检查网络和浏览器，确认专用目录未被占用。')
    }
  }
  async close() {
    const ctx = this.context
    this.context = undefined
    this.chats.clear()
    this.home = undefined
    if (ctx) await ctx.close()
  }
  async erase(directory: string) {
    if (!/^[0-9a-f-]{36}$/.test(directory)) throw new Notice('登录目录无效。')
    await this.close()
    await rm(join(this.root, directory), { recursive: true, force: true, maxRetries: 3 })
  }
  private async visitSelf(p: Page, probePath?: string) {
    await p.goto(base + (probePath ?? '/user/self'), { waitUntil: 'domcontentloaded' })
    await p
      .locator(userInfo + ',h1' + (probePath ? ', ' + qrImage : ''))
      .filter({ visible: true })
      .first()
      .waitFor({ timeout: 5000 })
      .catch(() => {})
  }
  private async checkPage(p: Page, manual = false): Promise<Identity | undefined> {
    const step = await loginStep(p.mainFrame(), manual || this.hadQR)
    if (step && (manual || step.kind === 'verify')) return step
    if (await blocked(p)) return { kind: 'verify' }
    const self = await profile(p)
    if (self.self && self.number && new URL(p.url()).pathname.startsWith('/user/')) {
      this.authAt = Date.now()
      this.hadQR = false
      this.probeAt = 0
      return {
        kind: 'ready',
        id: digest(self.number),
        label: (self.name || '抖音号') + ' · 尾号 ' + self.number.slice(-4),
      }
    }
    return step
  }
  // Never navigate, click or capture the window where the user is entering a code.
  // A signed-in header on the feed is only a cue to recheck /user/self in the background.
  async loginComplete() {
    let signedIn = false
    try {
      for (const page of this.context?.pages() ?? []) {
        const visible = (selector: string) =>
          page.locator(selector).filter({ visible: true }).first().isVisible()
        if (await visible('input[autocomplete="one-time-code"], input[placeholder*="验证码"]')) return false
        const result = await this.checkPage(page, true)
        if (result?.kind === 'verify' || result?.kind === 'confirm') return false
        if (result?.kind === 'ready') signedIn = true
        else {
          if (await visible(loginButton + ', ' + qrImage)) return false
          if (
            await visible(
              '[data-e2e="top-avatar"] img, img[data-e2e="top-avatar"], a[href^="/user/self"] img, button:text-is("退出登录")',
            )
          )
            signedIn = true
        }
      }
    } catch {
      // A redirect or closing popup can destroy the execution context mid-check.
      return false
    }
    return signedIn
  }
  private async probeLogin(path = '/user/self', immediate = false) {
    // A cached QR or confirmation can outlive the login. Only probe from headless
    // mode, and keep the original tab intact in case it still needs verification.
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
    if (!p || p.isClosed()) throw new Notice('浏览器已关闭，请重新连接。')
    if (refresh || (Date.now() - this.authAt > 180000 && this.authAt !== 0)) {
      this.probeAt = 0
      await this.visitSelf(p)
    }
    if (this.hadQR) {
      for (const popup of p.context().pages()) {
        if (popup === p || (await popup.opener()) !== p) continue
        const step = await loginStep(popup.mainFrame(), true).catch((error) => {
          if (!popup.isClosed()) throw error
        })
        if (step?.kind === 'verify') return step
      }
    }
    const result = await this.checkPage(p)
    if (result?.kind !== 'ready') this.authAt = 0
    if (result) {
      if (result.kind === 'confirm') {
        this.hadQR = true
        return (await this.probeLogin()) ?? result
      }
      return result
    }
    if (this.hadQR) {
      const check = await this.probeLogin(await accountPath(p))
      if (check) return check
    }
    // The web login dialog also uses generated class names. Only consider
    // square images in the nearest QR panel, never screenshot the whole page.
    const panel = p
      .getByText('扫码登录', { exact: true })
      .filter({ visible: true })
      .locator('xpath=ancestor::*[.//img or .//canvas][1]')
    const qr = panel.locator('img,canvas').or(p.locator(qrImage))
    for (const image of (await qr.all()).slice(0, 10)) {
      const rect = await image.boundingBox()
      if (
        rect &&
        rect.width > 110 &&
        Math.abs(rect.width - rect.height) < 12 &&
        rect.width < 410 &&
        (await image.evaluate(
          (el) => !(el instanceof HTMLImageElement) || (el.complete && el.naturalWidth > 100),
        ))
      ) {
        const png = await image.screenshot({ type: 'png', timeout: 1800 }).catch(() => null)
        if (png) {
          this.hadQR = true
          if (!this.probeAt) this.probeAt = Date.now() + 6000
          return { kind: 'login', qr: 'data:image/png;base64,' + png.toString('base64') }
        }
      }
    }
    if (this.hadQR) return { kind: 'confirm', mobile: false }
    const login = p.locator(loginButton).filter({ visible: true }).first()
    if (await login.isVisible()) {
      if (!this.prompted) {
        this.prompted = true
        await login.click({ timeout: 1500 }).catch(() => {})
      }
      return { kind: 'login' }
    }
    if (await p.getByText('扫码登录', { exact: true }).filter({ visible: true }).first().isVisible())
      return { kind: 'login' }
    const path = await accountPath(p)
    return (await this.probeLogin(path, !!path || refresh)) ?? { kind: 'unconfirmed' }
  }
  private async verified(p: Page, id: string): Promise<Peer> {
    profileId.parse(id)
    await p.goto(base + '/user/' + id, { waitUntil: 'domcontentloaded' })
    await p
      .getByText(/^(互相关注|相互关注|互关)$/)
      .first()
      .waitFor({ timeout: 6000 })
      .catch(() => {})
    if (await blocked(p)) throw new Notice('抖音要求安全验证，请打开浏览器接管。')
    const data = await profile(p)
    if (new URL(p.url()).pathname.split('/')[2] !== id || !data.mutual || !data.name || data.self)
      throw new Notice('未能从好友主页确认互相关注，请核对账号、好友关系和页面。')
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
  async release(id?: string) {
    for (const [uid, chat] of this.chats)
      if (!id || id === uid) {
        this.chats.delete(uid)
        await chat.page.close().catch(() => {})
      }
  }
  private async chat(id: string) {
    const existing = this.chats.get(id)
    if (existing) {
      if (existing.page.isClosed() || (await blocked(existing.page)))
        throw new Notice('会话断开或需要验证，请重新登录。')
      if (Date.now() - existing.opened > 180000) {
        existing.peer = await this.temporary((p) => this.verified(p, id))
        existing.opened = Date.now()
      }
      return existing
    }
    if (!this.context) throw new Notice('请先连接浏览器。')
    const p = await this.context.newPage()
    let page = p
    try {
      const peer = await this.verified(p, id)
      const action = p.getByText(/^私信$/).filter({ visible: true })
      if ((await action.count()) !== 1) throw new Notice('未找到唯一的私信入口，已暂停。')
      const popup = p.waitForEvent('popup', { timeout: 1800 }).catch(() => null)
      await action.click()
      page = (await popup) ?? p
      if (page !== p) await p.close()
      await page.locator(editor).filter({ visible: true }).first().waitFor({ timeout: 9000 })
      if (await blocked(page)) throw new Notice('需要验证后才能查看私信。')
      await wait(700)
      const chat = { page, peer, opened: Date.now() }
      this.chats.set(id, chat)
      return chat
    } catch (e) {
      await page.close().catch(() => {})
      throw e
    }
  }
  async read(id: string) {
    const { page, peer } = await this.chat(id)
    const v = await snapshot(page, peer)
    if (v.draft) throw new Notice('检测到未发送的输入内容，已暂停以便本人处理。')
    return v.messages
  }
  async send(id: string, account: string, expected: string, text: string, valid: () => boolean) {
    const who = await this.identity(true)
    if (who.kind !== 'ready' || who.id !== account) throw new Notice('账号身份变化，停止发送。')
    const peer = await this.temporary((p) => this.verified(p, id))
    const { page } = await this.chat(id)
    const before = await snapshot(page, peer)
    if (!valid() || latest(before.messages) !== expected || before.draft) return false
    const input = page.locator(editor).filter({ visible: true })
    if ((await input.count()) !== 1) return false
    await input.fill(text)
    const check = await snapshot(page, peer)
    if (!valid() || latest(check.messages) !== expected || check.draft !== text) {
      if (check.draft === text) await input.fill('')
      return false
    }
    const send = page.locator(sendButton).filter({ visible: true })
    const count = await send.count()
    const final = await snapshot(page, peer)
    if (!valid() || latest(final.messages) !== expected || final.draft !== text) {
      if (final.draft === text) await input.fill('')
      return false
    }
    if (count === 1) await send.click({ timeout: 1500 })
    else if (count === 0) await input.press('Enter', { timeout: 1500 })
    else throw new Notice('发送按钮不唯一，请人工核对。')
    for (let i = 0; i < 8; i++) {
      await wait(350)
      const after = await snapshot(page, peer)
      const last = after.messages.at(-1)
      if (!after.draft && last?.side === 'out' && last.text === text && last.id !== expected) return last.id
    }
    throw new Notice('未确认发送结果。')
  }
}
