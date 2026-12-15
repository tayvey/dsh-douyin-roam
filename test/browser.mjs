import { strict as assert } from 'node:assert'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { chromium } from 'playwright-core'
import { DouyinBrowser, latest, browserPath } from '../lib/browser.js'
import { Roam } from '../lib/engine.js'
import { initial } from '../lib/state.js'

const root = await mkdtemp(join(tmpdir(), 'roam-browser-test-'))
const dir = randomUUID()
const channel = new DouyinBrowser(root)
const launch = chromium.launchPersistentContext.bind(chromium)
let account = 'myaccount',
  mutual = true,
  group = false,
  manual = false,
  chatPage,
  context
const uid = 'uid_test123'
const html = (path) => {
  if (path === '/user/self' && account === 'feed')
    return '<header><a data-e2e="top-avatar" href="/user/my_profile?from=header"><img width="32" height="32"></a></header><main>首页</main>'
  if (path === '/user/my_profile')
    return '<section data-e2e="user-detail"><h2>测试账号</h2><p>抖音号：myaccount</p><button>编辑个人信息</button></section>'
  return path === '/user/self'
    ? account === 'captcha'
      ? '<title>验证码中间页</title>'
      : account === 'qr'
        ? '<div class="qrcode"><canvas width="180" height="180"></canvas></div>'
        : `<div data-e2e="user-info"><h1>测试账号</h1><p>抖音号：${account}</p><button>编辑资料</button></div>`
    : `<div data-e2e="user-info"><h1>测试好友</h1><img src="/shared-avatar.png"><button>${mutual ? '互相关注' : '已关注'}</button><button onclick="document.querySelector('main').hidden=false">私信</button></div>
  <main class="chatMain-wrapper" hidden><header><img src="/shared-avatar.png"><a href="/user/${uid}">测试好友</a>${group ? '群聊' : ''}</header>
  <div id="messages"><div data-message-id="msg1" data-direction="in"><span class="textMessage">你好</span></div></div>
  <div class="public-DraftEditor-content" contenteditable="true"></div>
  <button onclick="const el=document.querySelector('[contenteditable]');document.querySelector('#messages').insertAdjacentHTML('beforeend','<div data-message-id=msg2 data-direction=out><span class=textMessage>'+el.innerText+'</span></div>');el.innerText=''">发送</button></main>`
}
chromium.launchPersistentContext = async (profile, settings) => {
  assert.equal(profile, join(root, dir))
  assert.equal(settings.headless, !manual)
  assert.ok(settings.args.includes('--mute-audio'))
  // Check the requested mode, but never open a real desktop window during offline tests.
  context = await launch(profile, { ...settings, headless: true, serviceWorkers: 'block' })
  await context.route('**/*', (route) => {
    const url = new URL(route.request().url())
    if (url.origin !== 'https://www.douyin.com' || route.request().resourceType() !== 'document')
      return route.abort()
    return route.fulfill({
      contentType: 'text/html; charset=utf-8',
      body: '<!doctype html><body>' + html(url.pathname) + '</body>',
    })
  })
  return context
}
try {
  console.log('Using', browserPath())
  await channel.open(dir, false)
  const me = await channel.identity()
  assert.equal(me.kind, 'ready')
  assert(!me.label.includes('myaccount'))
  assert.equal(await channel.inspect(uid), '测试好友')
  const rows = await channel.read(uid)
  assert.equal(rows[0].text, '你好')
  assert.equal(rows[0].side, 'in')
  chatPage = context.pages().find((p) => p.url().endsWith(uid))
  assert.equal(await channel.send(uid, me.id, 'old', '旧草稿', () => true), false)
  const receipt = await channel.send(uid, me.id, latest(rows), '本地回复', () => true)
  const after = await channel.read(uid)
  assert.equal(receipt, latest(after))
  assert.equal(after.at(-1).text, '本地回复')
  assert.equal(after.at(-1).side, 'out')
  const profile = chatPage.locator('header a')
  await profile.evaluate((el) => el.removeAttribute('href'))
  await assert.rejects(channel.read(uid), /单聊/)
  await profile.evaluate((el, id) => (el.href = 'https://example.com/user/' + id), uid)
  await assert.rejects(channel.read(uid), /单聊/)
  await profile.evaluate((el, id) => (el.href = '/user/' + id), uid)
  await chatPage.evaluate(() => (document.body.dataset.conversationType = 'group'))
  await assert.rejects(channel.read(uid), /单聊/)
  await chatPage.evaluate(() => delete document.body.dataset.conversationType)
  await chatPage.evaluate(() =>
    document.querySelector('main').append(document.querySelector('[contenteditable]').cloneNode()),
  )
  await assert.rejects(channel.read(uid), /单聊/)
  await chatPage
    .locator('[contenteditable]')
    .last()
    .evaluate((el) => el.remove())
  assert.equal(latest(await channel.read(uid)), receipt)
  await chatPage.locator('header a').evaluate((el) => (el.href = '/user/someone_else'))
  await assert.rejects(channel.read(uid), /单聊/)
  await channel.release()
  group = true
  await assert.rejects(channel.read(uid), /单聊/)
  await channel.release()
  group = false
  account = 'different'
  await assert.rejects(
    channel.send(uid, me.id, latest(rows), '拒绝', () => true),
    /身份/,
  )
  account = 'captcha'
  assert.equal((await channel.identity(true)).kind, 'verify')
  account = 'qr'
  await channel.open(dir, false)
  assert.match((await channel.identity()).qr, /^data:image\/png/)
  const login = context.pages()[0]
  const alternateLogin = `<button>短信验证码登录</button><input placeholder="请输入手机号">
    <input placeholder="请输入验证码"><button>获取验证码</button>
    <div hidden>短信验证</div><iframe hidden srcdoc="<p>手机验证</p>"></iframe>`
  await login.evaluate((form) => document.body.insertAdjacentHTML('beforeend', form), alternateLogin)
  assert.match((await channel.identity()).qr, /^data:image\/png/)
  const [popup] = await Promise.all([
    login.waitForEvent('popup'),
    login.evaluate(() => {
      window.open('about:blank')
    }),
  ])
  await popup.setContent('<title>短信验证</title><p>请输入短信验证码</p>')
  assert.deepEqual(await channel.identity(), { kind: 'verify', method: 'sms' })
  await popup.close()
  await login.evaluate(() =>
    document.body.insertAdjacentHTML('afterbegin', '<p>扫码成功，请在手机上确认登录</p>'),
  )
  assert.deepEqual(await channel.identity(), { kind: 'confirm', mobile: true })
  await login.setContent('<main>正在登录</main>')
  assert.deepEqual(await channel.identity(), { kind: 'confirm', mobile: false })
  assert.equal(await login.locator('main').textContent(), '正在登录')
  await login.setContent(
    `<div role="dialog"><h2>短信验证</h2>验证码已发送至 138****1234
    <input autocomplete="one-time-code" value="012345"></div>` + html('/user/self'),
  )
  assert.deepEqual(await channel.identity(), { kind: 'verify', method: 'sms' })
  await login.setContent(
    '<iframe srcdoc="<p>请验证绑定手机号</p><input placeholder=请输入短信验证码>"></iframe>',
  )
  assert.deepEqual(await channel.identity(), { kind: 'verify', method: 'sms' })
  await login.setContent('<input placeholder="请输入验证码"><button>重新发送</button>')
  assert.deepEqual(await channel.identity(), { kind: 'verify', method: 'sms' })
  await login.setContent('<h2>请选择验证方式</h2>')
  assert.equal((await channel.identity()).kind, 'verify')
  await login.setContent('<p>请拖动滑块完成验证</p>')
  assert.equal((await channel.identity()).kind, 'verify')
  await login.setContent('<main>首页</main>')
  account = 'myaccount'
  await new Promise((resolve) => setTimeout(resolve, 6100))
  assert.deepEqual(await channel.identity(), me)
  assert.equal(await login.locator('main').textContent(), '首页')
  assert.equal(context.pages().length, 1)
  mutual = false
  await assert.rejects(channel.inspect(uid), /互相关注/)

  // The original QR can stay on screen after the session has authenticated.
  account = 'qr'
  await channel.open(dir, false)
  const stale = context.pages()[0]
  assert.match((await channel.identity()).qr, /^data:image\/png/)
  assert.match((await channel.identity()).qr, /^data:image\/png/)
  account = 'myaccount'
  await new Promise((resolve) => setTimeout(resolve, 6100))
  assert.deepEqual(await channel.identity(), me)
  assert.equal(await stale.locator('canvas').count(), 1)
  assert.equal(context.pages().length, 1)

  // Rehearse a login in a dedicated window, including a challenge over a signed-in page.
  const engine = new Roam({ ...initial(), directory: dir }, async () => {}, channel, {})
  account = 'qr'
  manual = true
  await engine.control('manual')
  const visible = context.pages()[0]
  await visible.evaluate(() =>
    document.body.insertAdjacentHTML('afterbegin', '<button onclick="this.remove()">登录</button>'),
  )
  await engine.tick()
  assert.equal(engine.view().phase, 'manualLogin')
  assert.equal(await visible.locator('button').count(), 1)
  assert.equal(engine.view().qr, undefined)
  account = 'myaccount'
  await visible.setContent(html('/user/self') + '<iframe srcdoc="<h2>短信验证</h2>"></iframe>')
  await engine.tick()
  assert.equal(engine.view().phase, 'manualLogin')
  await visible.setContent(html('/user/self') + '<input autocomplete="one-time-code">')
  await engine.tick()
  assert.equal(engine.view().phase, 'manualLogin')
  await visible.setContent(html('/user/self'))
  const [challenge] = await Promise.all([
    visible.waitForEvent('popup'),
    visible.evaluate(() => {
      window.open('about:blank')
    }),
  ])
  await challenge.setContent('<h2>请完成安全验证</h2>')
  await engine.tick()
  assert.equal(engine.view().phase, 'manualLogin')
  await challenge.close()
  assert.equal(await channel.loginComplete(), true)
  await visible.setContent(
    '<main>首页</main><a href="/user/self"><img src="/avatar.png" width=32 height=32></a>',
  )
  manual = false
  await engine.tick()
  assert.equal(visible.isClosed(), true)
  assert.equal(engine.view().phase, 'ready')
  assert.equal(engine.view().account, me.label)
  assert.equal(engine.view().stats.calls, 0)

  // Explicit restore can land on the feed without ever showing a QR in the new browser.
  manual = true
  await engine.control('manual')
  account = 'feed'
  manual = false
  await engine.control('connect')
  assert.equal(engine.view().phase, 'ready')
  assert.equal(engine.view().account, me.label)
  assert.deepEqual(await channel.identity(true), me)
  assert.equal(context.pages().length, 1)

  // A header, an unrelated account, or an empty page cannot prove the account identity.
  const feed = context.pages()[0]
  await feed.setContent(
    '<header><a data-e2e="top-avatar" href="/user/another_user"><img width="32" height="32"></a></header>',
  )
  assert.equal((await channel.identity()).kind, 'unconfirmed')
  await feed.setContent('<main>首页</main>')
  assert.equal((await channel.identity()).kind, 'unconfirmed')
  await feed.setContent('<div data-e2e="user-detail"><p>抖音号：myaccount</p><p>教你编辑个人信息</p></div>')
  assert.equal((await channel.identity()).kind, 'unconfirmed')
  await feed.setContent(
    '<div data-e2e="user-detail"><p>抖音号：myaccount</p><button aria-label="编辑资料">✎</button></div>',
  )
  assert.deepEqual(await channel.identity(), { ...me, label: '抖音号 · 尾号 ount' })
  await feed.setContent('<button>登录</button>')
  assert.equal((await channel.identity()).kind, 'login')
  await engine.dispose()
  await channel.erase(dir)
  assert.equal(channel.alive(), false)
  console.log('Passed offline browser checks with all page requests intercepted.')
} finally {
  await channel.close()
  await rm(root, { recursive: true, force: true, maxRetries: 4 })
}
