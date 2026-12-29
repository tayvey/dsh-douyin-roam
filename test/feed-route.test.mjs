import { strict as assert } from 'node:assert'
import { chmod, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { JSDOM } from 'jsdom'
import { chromium } from 'playwright-core'
import { DouyinBrowser } from '../lib/browser.js'

class FixtureLocator {
  constructor(page, selector, name) {
    this.page = page
    this.selector = selector
    this.name = name
  }
  filter() {
    return this
  }
  first() {
    return this
  }
  elements() {
    if (!this.page.dom) return []
    if (this.selector === 'text')
      return [...this.page.dom.window.document.querySelectorAll('*')].filter((el) => {
        const text = (el.innerText || el.textContent || '').trim()
        return this.name instanceof RegExp ? this.name.test(text) : text.includes(this.name)
      })
    if (this.selector === 'role:link')
      return [...this.page.dom.window.document.querySelectorAll('a')].filter(
        (el) => (el.innerText || el.textContent || '').trim() === this.name,
      )
    return [...this.page.dom.window.document.querySelectorAll(this.selector)]
  }
  async count() {
    return this.elements().length
  }
  async isVisible() {
    return this.elements().length > 0
  }
  async waitFor({ state = 'visible', timeout = 1000 } = {}) {
    if (this.selector === 'role:link' && this.page.noRecommendation)
      throw new Error('The recommendation link is absent in this fixture')
    const end = Date.now() + timeout
    while (Date.now() < end) {
      const present = this.elements().length > 0
      if ((state === 'detached' && !present) || (state !== 'detached' && present)) return
      await new Promise((resolve) => setTimeout(resolve, 5))
    }
    throw new Error(`Timed out waiting for ${this.selector} to be ${state}`)
  }
  async click() {
    const element = this.elements()[0]
    if (!element) throw new Error(`Missing ${this.selector}`)
    element.dispatchEvent(new this.page.dom.window.MouseEvent('click', { bubbles: true, cancelable: true }))
  }
  async getAttribute(name) {
    return this.elements()[0]?.getAttribute(name) ?? null
  }
  async evaluateAll(fn) {
    return fn(this.elements())
  }
}

class FixturePage {
  constructor(buttonRecommendation = false, noRecommendation = false) {
    this.dom = undefined
    this.buttonRecommendation = buttonRecommendation
    this.noRecommendation = noRecommendation
    this.rootLoads = 0
    this.keyboard = {
      press: async (key) =>
        this.dom?.window.document.dispatchEvent(
          new this.dom.window.KeyboardEvent('keydown', { key, bubbles: true }),
        ),
    }
    this.closed = false
  }
  async goto(url) {
    const target = new URL(url)
    if (target.pathname === '/') this.rootLoads++
    let body
    if (target.pathname === '/' && this.noRecommendation) {
      body = '<main>安全诊断正文不应进入日志</main>'
    } else if (target.pathname === '/' && this.omitRecommendationOnce) {
      this.omitRecommendationOnce = false
      body = '<main>首页入口尚未加载</main>'
    } else if (target.pathname === '/user/self') body = '<div data-e2e="user-info">测试账号</div>'
    else if (target.searchParams.has('recommend')) body = '<main data-e2e="curated-grid">精选网格</main>'
    else
      body = `<nav>${this.buttonRecommendation ? '<button type="button">推荐</button>' : '<a href="/">推荐</a>'}</nav><main id="surface"></main><script>
        window.kind='ad'; window.recommendClicks=0;
        window.renderFeed=()=>{
          document.querySelector('#surface').innerHTML='<main class="recommend-slidelist"><div data-e2e="feed-active-video" data-e2e-vid="9900000000000000000"><video></video><div data-e2e="recommend-guide-mask"><p>查看更多推荐视频，键盘上下键</p><button>我知道了</button></div><span></span></div></main>';
          const card=document.querySelector('[data-e2e="feed-active-video"]');
          const update=()=>{const id=card.getAttribute('data-e2e-vid');card.querySelector('span').textContent=window.kind==='live'?'直播中':'广告';card.__reactFiber$fixture={memoizedProps:{awemeInfo:{awemeId:id,isAds:window.kind==='ad',cellRoom:window.kind==='live'?{roomId:'live'}:undefined,desc:'测试作品'}}}};
          window.setKind=value=>{window.kind=value;update()}; update();
          document.querySelector('[data-e2e="recommend-guide-mask"] button').onclick=()=>document.querySelector('[data-e2e="recommend-guide-mask"]').remove();
          window.onkeydown=event=>{if(event.key==='ArrowDown'){card.setAttribute('data-e2e-vid',String(BigInt(card.getAttribute('data-e2e-vid'))+1n));update()}};
        };
        document.querySelector('nav a, nav button').onclick=event=>{event.preventDefault();window.recommendClicks++;history.replaceState({},'', '/');window.renderFeed()};
      </script>`
    this.dom = new JSDOM(`<!doctype html>${body}`, {
      url: target.href,
      runScripts: 'dangerously',
      pretendToBeVisual: true,
      beforeParse(window) {
        window.HTMLElement.prototype.getClientRects = () => [{ width: 1, height: 1 }]
        window.HTMLMediaElement.prototype.pause = function () {}
        Object.defineProperty(window.HTMLElement.prototype, 'innerText', {
          get() {
            return this.textContent || ''
          },
          set(value) {
            this.textContent = value
          },
        })
      },
    })
  }
  async title() {
    return this.dom?.window.document.title ?? ''
  }
  url() {
    return this.dom?.window.location.href ?? 'about:blank'
  }
  isClosed() {
    return this.closed
  }
  async close() {
    this.closed = true
    this.dom?.window.close()
  }
  async bringToFront() {
    this.broughtToFront = true
  }
  getByRole(role, { name }) {
    if (role !== 'link') throw new Error(`Unsupported role ${role}`)
    return new FixtureLocator(this, 'role:link', name)
  }
  getByText(text) {
    return new FixtureLocator(this, 'text', text)
  }
  locator(selector) {
    return new FixtureLocator(this, selector)
  }
  async evaluate(fn, arg) {
    const source = `(${fn.toString()})(${arg === undefined ? '' : JSON.stringify(arg)})`
    return this.dom.window.eval(source)
  }
}

class FixtureContext {
  constructor() {
    this.openPages = [new FixturePage()]
    this.omitRecommendationOnce = false
    this.noRecommendation = false
  }
  pages() {
    return this.openPages.filter((page) => !page.isClosed())
  }
  async newPage() {
    const page = new FixturePage(this.buttonRecommendation, this.noRecommendation)
    page.omitRecommendationOnce = this.omitRecommendationOnce
    this.omitRecommendationOnce = false
    this.openPages.push(page)
    return page
  }
  async cookies() {
    return [{ name: 'sessionid', value: 'fixture-session', expires: -1 }]
  }
  async addCookies() {}
  setDefaultTimeout() {}
  setDefaultNavigationTimeout() {}
  on() {}
  async close() {
    await Promise.all(this.openPages.map((page) => page.close()))
  }
}

test('background feed is headless and manual takeover restarts a visible browser on the same profile', async () => {
  const root = await mkdtemp(join(tmpdir(), 'douyin-feed-route-test-'))
  const executable = join(root, 'chrome')
  await writeFile(executable, '')
  await chmod(executable, 0o755)
  const launch = chromium.launchPersistentContext
  let context
  let launchOptions
  let launches = 0
  const profiles = []
  chromium.launchPersistentContext = async (_profile, options) => {
    launches++
    launchOptions = options
    profiles.push(_profile)
    return (context = new FixtureContext())
  }
  const browser = new DouyinBrowser(root)
  try {
    await browser.open('fixture-profile', false, { mode: 'custom', path: executable })
    assert.equal(launchOptions.headless, true)
    assert.equal(launchOptions.args.includes('--start-minimized'), false)
    const backgroundContext = context
    backgroundContext.omitRecommendationOnce = true
    const first = await browser.feedRead(new AbortController().signal, false)
    assert.equal(first.advertisement, true)
    const feed = context.pages().find((page) => new URL(page.url()).pathname === '/')
    assert.ok(feed)
    assert.equal(feed.rootLoads, 2)
    const home = context.pages()[0]
    assert.equal(new URL(home.url()).pathname, '/user/self')
    await home.evaluate(() => {
      window.keyCount = 0
      window.onkeydown = () => window.keyCount++
    })
    assert.equal(await feed.evaluate(() => window.recommendClicks), 1)
    assert.equal(await feed.locator('[data-e2e="recommend-guide-mask"]').count(), 0)

    await browser.feedNext(new AbortController().signal)
    assert.equal(await home.evaluate(() => window.keyCount), 0)
    await feed.evaluate(() => window.setKind('live'))
    const second = await browser.feedRead(new AbortController().signal, false)
    assert.equal(second.livestream, true)
    assert.equal(second.id, '9900000000000000001')
    assert.equal(await feed.evaluate(() => window.recommendClicks), 1)
    await browser.closeFeedTab()
    assert.equal(feed.isClosed(), true)
    const restarted = await browser.feedRead(new AbortController().signal, false)
    assert.equal(restarted.id, '9900000000000000000')
    const freshFeed = backgroundContext.pages().find((page) => new URL(page.url()).pathname === '/')
    assert.ok(freshFeed)
    assert.notEqual(freshFeed, feed)
    assert.equal(await freshFeed.evaluate(() => window.recommendClicks), 1)

    backgroundContext.buttonRecommendation = true
    await browser.closeFeedTab()
    const alternate = await browser.feedRead(new AbortController().signal, false)
    assert.equal(alternate.advertisement, true)
    const alternateFeed = backgroundContext
      .pages()
      .find((page) => page !== home && page.url() !== 'about:blank')
    assert.ok(alternateFeed)
    assert.equal(await alternateFeed.evaluate(() => window.recommendClicks), 1)

    backgroundContext.noRecommendation = true
    await browser.closeFeedTab()
    await assert.rejects(browser.feedRead(new AbortController().signal, false), (error) => {
      assert.match(error.message, /导航区 0，推荐文本项 0，推荐流 0/)
      assert.match(error.message, /登录提示 无，验证提示 无/)
      assert.doesNotMatch(error.message, /安全诊断正文/)
      return true
    })

    await browser.open('fixture-profile', true, { mode: 'custom', path: executable })
    assert.equal(launches, 2)
    assert.equal(launchOptions.headless, false)
    assert.equal(feed.isClosed(), true)
    const manualContext = context
    const manualHome = manualContext.pages()[0]
    assert.equal(manualContext.pages().length, 1)
    assert.equal(new URL(manualHome.url()).pathname, '/user/self')

    await browser.open('fixture-profile', false, { mode: 'custom', path: executable })
    assert.equal(launches, 3)
    assert.equal(launchOptions.headless, true)
    assert.equal(manualHome.isClosed(), true)
    assert.equal(new URL(context.pages()[0].url()).pathname, '/user/self')
    assert.ok(profiles.every((profile) => profile === join(root, 'fixture-profile')))
  } finally {
    chromium.launchPersistentContext = launch
    await browser.close()
    await rm(root, { recursive: true, force: true, maxRetries: 4 })
  }
})
