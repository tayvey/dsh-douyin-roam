import { strict as assert } from 'node:assert'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright-core'
import { browserPath, DouyinBrowser } from '../lib/browser.js'

const root = await mkdtemp(join(tmpdir(), 'douyin-feed-browser-test-'))
const directory = 'feed-browser-profile'
const executable = process.env.DSH_ROAM_BROWSER
  ? browserPath({ mode: 'custom', path: process.env.DSH_ROAM_BROWSER })
  : browserPath()
const launch = chromium.launchPersistentContext.bind(chromium)
let context
let feedKind = 'ad'
const initialId = '9900000000000000000'
const html = (url) => {
  if (url.pathname === '/user/self')
    return '<div data-e2e="user-info"><h1>测试账号</h1><p>抖音号：feed-test-account</p><button>编辑资料</button></div>'
  if (url.pathname === '/' && url.searchParams.has('recommend'))
    return '<main data-e2e="curated-grid">精选网格</main>'
  if (url.pathname === '/')
    return `<nav><a href="/">推荐</a></nav><main id="surface"></main>
    <script>
      window.feedKind=${JSON.stringify(feedKind)}
      window.recommendClicks=0
      window.renderFeed=()=>{
        document.querySelector('#surface').innerHTML='<main class="recommend-slidelist"><article data-e2e="feed-item"><div data-e2e="feed-active-video" data-e2e-vid="${initialId}"><video muted></video><div data-e2e="recommend-guide-mask"><p>滚动鼠标或点按键盘上下键查看更多推荐视频</p><button>我知道了</button></div><span></span></div></article></main>'
        const card=document.querySelector('[data-e2e="feed-active-video"]')
        const update=()=>{const id=card.getAttribute('data-e2e-vid');card.querySelector('span').textContent=window.feedKind==='live'?'直播中':window.feedKind==='ad'?'广告':'普通作品';card.__reactFiber$fixture={memoizedProps:{awemeInfo:{awemeId:id,isAds:window.feedKind==='ad',cellRoom:window.feedKind==='live'?{roomId:'live-room'}:undefined,desc:'测试作品'}}}}
        window.setFeedKind=value=>{window.feedKind=value;update()}
        update()
        document.querySelector('[data-e2e="recommend-guide-mask"] button').onclick=()=>document.querySelector('[data-e2e="recommend-guide-mask"]').remove()
        window.addEventListener('keydown',event=>{if(event.key==='ArrowDown'){card.setAttribute('data-e2e-vid',String(BigInt(card.getAttribute('data-e2e-vid'))+1n));update()}})
      }
      document.querySelector('a').addEventListener('click',event=>{event.preventDefault();window.recommendClicks++;history.replaceState({},'', '/');window.renderFeed()})
    </script>`
  if (url.pathname === '/jingxuan') return '<main data-e2e="curated-grid">精选网格</main>'
  return '<main>fixture page</main>'
}

chromium.launchPersistentContext = async (profile, options) => {
  context = await launch(profile, { ...options, headless: true, serviceWorkers: 'block' })
  await context.route('**/*', (route) => {
    const url = new URL(route.request().url())
    if (url.origin !== 'https://www.douyin.com' || route.request().resourceType() !== 'document')
      return route.abort()
    return route.fulfill({ contentType: 'text/html; charset=utf-8', body: '<!doctype html>' + html(url) })
  })
  return context
}

const browser = new DouyinBrowser(root)
try {
  await browser.open(directory, false, { mode: 'custom', path: executable })
  await context.addCookies([
    {
      name: 'sessionid',
      value: 'offline-feed-test-session',
      domain: '.douyin.com',
      path: '/',
      httpOnly: true,
      secure: true,
      expires: Math.floor(Date.now() / 1000) + 3600,
    },
  ])
  const first = await browser.feedRead(new AbortController().signal, false)
  assert.equal(first.id, initialId)
  assert.equal(first.advertisement, true)
  const feed = context.pages().find((page) => new URL(page.url()).pathname === '/')
  assert.ok(feed)
  assert.equal(await feed.evaluate(() => window.recommendClicks), 1)
  assert.equal(await feed.locator('[data-e2e="recommend-guide-mask"]').count(), 0)

  await browser.feedNext(new AbortController().signal)
  await feed.evaluate(() => window.setFeedKind('live'))
  const second = await browser.feedRead(new AbortController().signal, false)
  assert.equal(second.id, '9900000000000000001')
  assert.equal(second.livestream, true)
  await browser.feedNext(new AbortController().signal)
  assert.equal(
    await feed.locator('[data-e2e="feed-active-video"]').getAttribute('data-e2e-vid'),
    '9900000000000000002',
  )
  assert.equal(await feed.evaluate(() => window.recommendClicks), 1)
  console.log(
    'Passed offline recommendation route, tutorial dismissal, ad/live detection, and keyboard navigation.',
  )
} finally {
  await browser.close()
  await rm(root, { recursive: true, force: true, maxRetries: 4 })
}
