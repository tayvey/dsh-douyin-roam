import { strict as assert } from 'node:assert'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { chromium } from 'playwright-core'
import { DouyinBrowser, latest, browserPath } from '../lib/browser.js'

const root = await mkdtemp(join(tmpdir(), 'roam-browser-test-'))
const dir = randomUUID()
const channel = new DouyinBrowser(root)
const launch = chromium.launchPersistentContext.bind(chromium)
let account = 'myaccount',
  mutual = true,
  group = false,
  chatPage,
  context
const uid = 'uid_test123'
const html = (path) =>
  path === '/user/self'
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
chromium.launchPersistentContext = async (profile, settings) => {
  assert.equal(profile, join(root, dir))
  assert.equal(settings.headless, true)
  assert.ok(settings.args.includes('--mute-audio'))
  context = await launch(profile, { ...settings, serviceWorkers: 'block' })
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
  mutual = false
  await assert.rejects(channel.inspect(uid), /互相关注/)
  await channel.erase(dir)
  assert.equal(channel.alive(), false)
  console.log('Passed offline browser checks with all page requests intercepted.')
} finally {
  await channel.close()
  await rm(root, { recursive: true, force: true, maxRetries: 4 })
}
