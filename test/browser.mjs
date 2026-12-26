import { strict as assert } from 'node:assert'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { chromium } from 'playwright-core'
import {
  DouyinBrowser,
  latest,
  browserPath,
  SendSkipped,
  SendUnconfirmed,
  FriendUnavailable,
  LoginRequired,
} from '../lib/browser.js'
import { Roam } from '../lib/engine.js'
import { ChatMemory } from '../lib/memory.js'
import { initial } from '../lib/state.js'
import { checkGroupBrowser } from './group-browser.mjs'
import { checkMedia } from './media-browser.mjs'

const root = await mkdtemp(join(tmpdir(), 'roam-browser-test-'))
const dir = randomUUID()
const channel = new DouyinBrowser(root)
const testBinary = browserPath()
const launch = chromium.launchPersistentContext.bind(chromium)
let account = 'myaccount',
  mutual = true,
  group = false,
  manual = false,
  initialProfileApi = true,
  chatPage,
  context
const uid = 'uid_test123'
// Synthetic cookies in an isolated offline profile. The fixture cannot reach Douyin.
const cookie = {
  name: 'sessionid',
  value: 'offline-test-session',
  domain: '.douyin.com',
  path: '/',
  httpOnly: true,
  secure: true,
  expires: Math.floor(Date.now() / 1000) + 3600,
}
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
  assert.equal(settings.executablePath, testBinary)
  assert.ok(settings.args.includes('--mute-audio'))
  // Check the requested mode, but never open a real desktop window during offline tests.
  context = await launch(profile, { ...settings, headless: true, serviceWorkers: 'block' })
  await context.route('**/*', (route) => {
    const url = new URL(route.request().url())
    if (!initialProfileApi) return route.fallback()
    if (
      initialProfileApi &&
      url.origin === 'https://www.douyin.com' &&
      url.pathname === '/aweme/v1/web/user/profile/self/'
    ) {
      return route.fulfill({
        json: {
          status_code: 0,
          user: {
            uid: '9007199254740992',
            sec_uid: 'self_test',
            unique_id: account,
            nickname: '测试账号',
            follow_status: 2,
            follower_status: 1,
          },
        },
      })
    }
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
  assert.equal(await channel.hasSession(), false)
  assert.deepEqual(await channel.identity(), { kind: 'login' })
  assert.equal(await channel.loginComplete(), false)
  await context.addCookies([
    { ...cookie, name: 'ttwid' },
    { ...cookie, name: 'LOGIN_STATUS', value: '1' },
    { ...cookie, domain: '.example.com' },
    { ...cookie, name: 'sessionid_ss', value: '' },
    { ...cookie, path: '/other' },
    { ...cookie, expires: Math.floor(Date.now() / 1000) - 60 },
  ])
  assert.equal(await channel.hasSession(), false)
  await context.addCookies([{ ...cookie, name: 'sessionid_ss', expires: -1 }])
  assert.equal(await channel.hasSession(), true)
  await context.clearCookies()
  await context.addCookies([cookie])
  assert.equal(await channel.hasSession(), true)
  const me = await channel.identity()
  assert.equal(me.kind, 'ready')
  assert(!me.label.includes('myaccount'))
  assert.equal(await channel.inspect(uid), '测试好友')
  const rows = await channel.read(uid)
  assert.equal(rows[0].text, '你好')
  assert.equal(rows[0].side, 'in')
  chatPage = context.pages().find((p) => p.url().endsWith(uid))
  assert.equal(
    await channel.send(
      uid,
      me.id,
      'old',
      '旧草稿',
      () => true,
      async () => {},
    ),
    false,
  )
  const receipt = await channel.send(
    uid,
    me.id,
    latest(rows),
    '本地回复',
    () => true,
    async () => {},
  )
  const after = await channel.read(uid)
  assert.equal(receipt, latest(after))
  assert.equal(after.at(-1).text, '本地回复')
  assert.equal(after.at(-1).side, 'out')
  // Expire the synthetic session between filling the editor and clicking Send.
  const editor = chatPage.locator('[contenteditable]')
  const hasSession = channel.hasSession.bind(channel)
  channel.hasSession = async () => {
    if ((await editor.innerText()) === '取消这条') await context.clearCookies()
    return hasSession()
  }
  await assert.rejects(
    channel.send(
      uid,
      me.id,
      receipt,
      '取消这条',
      () => true,
      async () => {},
    ),
    (e) => e instanceof LoginRequired && e.kind === 'login',
  )
  delete channel.hasSession
  assert.equal(await channel.hasSession(), false)
  assert.equal((await editor.innerText()).trim(), '')
  await context.addCookies([cookie])
  assert.equal(latest(await channel.read(uid)), receipt)
  // Message times are scoped to individual bubbles. Never parse the text the friend typed.
  const first = chatPage.locator('[data-message-id=msg1]')
  const timestamp = Date.UTC(2026, 11, 16, 10, 20)
  for (const [attr, value] of [
    ['data-timestamp', timestamp / 1000],
    ['data-send-time', timestamp],
    ['data-create-time', new Date(timestamp).toISOString()],
  ]) {
    await first.evaluate((el, [name, value]) => el.setAttribute(name, value), [attr, String(value)])
    assert.equal((await channel.read(uid))[0].time, timestamp)
    await first.evaluate((el, name) => el.removeAttribute(name), attr)
  }
  await first.evaluate(
    (el, time) => el.insertAdjacentHTML('afterbegin', '<time datetime="' + time + '"></time>'),
    new Date(timestamp).toISOString(),
  )
  assert.equal((await channel.read(uid))[0].time, timestamp)
  await first.locator('time').evaluate((el) => el.remove())
  assert.equal((await channel.read(uid))[0].time, undefined)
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
    channel.send(
      uid,
      me.id,
      latest(rows),
      '拒绝',
      () => true,
      async () => {},
    ),
    /身份/,
  )
  account = 'captcha'
  assert.equal((await channel.identity(true)).kind, 'verify')
  account = 'qr'
  await context.clearCookies()
  await channel.open(dir, false)
  assert.deepEqual(await channel.identity(), { kind: 'login' })
  const login = context.pages()[0]
  await context.addCookies([cookie])
  await login.setContent('<button onclick="this.remove()">登录</button>')
  assert.deepEqual(await channel.identity(), { kind: 'login' })
  assert.equal(await login.locator('button').count(), 1)
  assert.equal(context.pages().length, 1)
  await login.setContent('<main>首页</main>')
  account = 'myaccount'
  assert.deepEqual(await channel.identity(), { kind: 'unconfirmed' })
  await new Promise((resolve) => setTimeout(resolve, 6100))
  assert.deepEqual(await channel.identity(), me)
  assert.equal(await login.locator('main').textContent(), '首页')
  assert.equal(context.pages().length, 1)
  mutual = false
  await assert.rejects(channel.inspect(uid), /互相关注/)

  // Rehearse a login in a dedicated window, including a challenge over a signed-in page.
  await context.clearCookies()
  let now = Date.now()
  const requests = []
  const engine = new Roam(
    { ...initial(), directory: dir },
    async () => {},
    channel,
    {
      check: async () => {},
      contextWindow: async () => 8192,
      async reply(_, history, input) {
        requests.push({ history, input })
        return { action: 'skip' }
      },
    },
    () => now,
    new ChatMemory(join(root, 'memory.sqlite')),
  )
  account = 'qr'
  manual = true
  // The saved custom option must drive login, handoff and background startup by itself.
  await engine.configureBrowser({ mode: 'custom', path: testBinary }, { mode: 'auto' })
  delete process.env.DSH_ROAM_BROWSER
  await engine.control('manual')
  assert.deepEqual(engine.view().browser, { mode: 'custom', path: testBinary })
  assert.ok(engine.view().activeBrowser)
  const visible = context.pages()[0]
  await visible.evaluate(() =>
    document.body.insertAdjacentHTML('afterbegin', '<button onclick="this.remove()">登录</button>'),
  )
  await engine.tick()
  assert.equal(engine.view().phase, 'manualLogin')
  assert.equal(await visible.locator('button').count(), 1)
  assert.equal(await visible.locator('canvas').count(), 1)
  assert.equal('qr' in engine.view(), false)
  account = 'myaccount'
  await visible.setContent(html('/user/self'))
  await engine.tick()
  assert.equal(engine.view().phase, 'manualLogin')
  assert.equal(await channel.loginComplete(), false)
  await context.addCookies([cookie])
  // Verification or an unfamiliar modal must keep the window open, even over a signed-in profile.
  for (const step of [
    '<p>扫码成功，请在手机上确认登录</p>',
    '<button>短信验证码登录</button><input placeholder="请输入手机号"><input placeholder="请输入验证码">',
    '<div role="dialog"><h2>短信验证</h2>验证码已发送至 138****1234<input autocomplete="one-time-code" value="012345"></div>',
    '<iframe srcdoc="<p>请验证绑定手机号</p><input placeholder=请输入短信验证码>"></iframe>',
    '<input placeholder="请输入验证码"><button>重新发送</button>',
    '<input type="password">',
    '<input autocomplete="one-time-code">',
    '<h2>请选择验证方式</h2>',
    '<p>请拖动滑块完成验证</p>',
    '<div role="dialog">继续完成操作</div>',
  ]) {
    await visible.setContent(html('/user/self') + step)
    now += 210000
    assert.equal(await channel.loginComplete(), false, step)
    await engine.tick()
    assert.equal(engine.view().phase, 'manualLogin', step)
    assert.equal(context.pages().length, 1)
    assert.equal(visible.isClosed(), false)
    assert.doesNotMatch(JSON.stringify(engine.view()), /012345|138\*|base64/)
  }
  await visible.setContent(html('/user/self'))
  const [challenge] = await Promise.all([
    visible.waitForEvent('popup'),
    visible.evaluate(() => {
      window.open('about:blank')
    }),
  ])
  await challenge.goto('https://www.douyin.com/user/self')
  await challenge.setContent('<h2>请完成安全验证</h2>')
  await engine.tick()
  assert.equal(engine.view().phase, 'manualLogin')
  await challenge.close()
  assert.equal(await channel.loginComplete(), true)
  await visible.setContent('<main>首页，没有头像和个人资料</main>')
  assert.equal(await channel.loginComplete(), true)
  await engine.tick()
  assert.equal(engine.view().phase, 'manualLogin')
  assert.equal(visible.isClosed(), false)
  await engine.tick()
  assert.equal(engine.view().phase, 'manual')
  assert.match(engine.view().note, /已检测到登录/)
  now += 600000
  await engine.tick()
  assert.equal(visible.isClosed(), false)
  assert.equal(context.pages().length, 1)
  assert.equal(await visible.locator('main').textContent(), '首页，没有头像和个人资料')
  await visible.close()
  // On restart, a stale login page can survive until the first profile reload.
  account = 'qr'
  manual = false
  await engine.tick()
  assert.equal(visible.isClosed(), true)
  assert.equal(engine.view().phase, 'restoring')
  account = 'myaccount'
  now += 6100
  await engine.tick()
  assert.equal(engine.view().phase, 'ready')
  assert.equal(engine.view().account, me.label)
  assert.doesNotMatch(JSON.stringify(engine.view()), /offline-test-session|sessionid/)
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

  // Closing the last page of an active takeover must resume the original task without a UI click.
  account = 'myaccount'
  mutual = true
  const { settings, revision } = engine.view()
  await engine.configure(
    { ...settings, workspace: 'test', model: 'offline', provider: 'test', merge: 0 },
    revision,
  )
  await engine.addFriends([uid], engine.view().revision)
  assert.equal(engine.view().autoReply, false)
  await engine.control('start')
  await engine.tick()
  assert.equal(engine.view().phase, 'running')
  manual = true
  await engine.control('manual')
  await engine.tick()
  assert.equal(engine.view().phase, 'manual')
  assert.equal(engine.view().resumeAfterTakeover, true)
  await context.pages()[0].close()
  manual = false
  await engine.tick()
  assert.equal(engine.view().phase, 'running')
  assert.equal('mode' in engine.view().settings, false)
  await engine.tick()
  assert.equal(engine.view().stats.calls, 0)
  // A later manual reply is older than the live 60-bubble window but still rendered on the page.
  const inbox = context
    .pages()
    .find((page) => page.url().endsWith(uid))
    .locator('#messages')
  const append = (id, side, text, timestamp) =>
    inbox.evaluate(
      (el, data) => {
        const item = document.createElement('div')
        item.dataset.messageId = data.id
        item.dataset.direction = data.side
        item.dataset.timestamp = String(data.timestamp)
        const span = document.createElement('span')
        span.className = 'textMessage'
        span.textContent = data.text
        item.append(span)
        el.append(item)
      },
      { id, side, text, timestamp },
    )
  const minute = 60000
  await append('manual1', 'out', '开会中', now)
  await engine.tick()
  assert.equal(engine.view().friends[0].until, now + 30 * minute)
  await append('manual2', 'out', '稍后聊', now + 20 * minute)
  await inbox.evaluate((el) => {
    for (let i = 0; i < 61; i++)
      el.insertAdjacentHTML(
        'beforeend',
        '<div data-message-id="media' + i + '" data-direction="in"><video></video></div>',
      )
  })
  await append('during', 'in', '好的', now + 22 * minute)
  now += 30 * minute
  await engine.tick()
  assert.equal(engine.view().friends[0].until, now + 20 * minute)
  now += 20 * minute
  await engine.tick()
  assert.equal(engine.view().friends[0].until, 0)
  assert.equal(requests.length, 0)
  await append('new', 'in', '忙完了吗', now)
  await engine.tick()
  assert.deepEqual(
    requests.map(({ history, input }) => [history.map((x) => x.text), input]),
    [[['开会中', '稍后聊', '好的'], '忙完了吗']],
  )
  await engine.control('pause')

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
  account = 'myaccount'
  await feed.setContent(html('/user/self'))
  await context.clearCookies()
  assert.equal((await channel.identity()).kind, 'login')
  await engine.tick()
  assert.equal(engine.view().phase, 'login')
  assert.equal(channel.alive(), false)
  await engine.dispose()
  process.env.DSH_ROAM_BROWSER = testBinary
  // Use the same navigation, IM object binding, newest-first list and editor as the web client.
  // This fixture has no "edit profile" button, chat profile link or readable message text in the DOM.
  await channel.open(dir, false)
  await context.addCookies([cookie])
  const ownerUid = '9007199254740992',
    friendUid = '9007199254740993'
  const profileBase = '/aweme/v1/web/user/profile/'
  const following = '/aweme/v1/web/user/following/list/'
  const followed = (id, follow = 2, follower = 1) => ({
    sec_uid: id,
    nickname: '同名好友',
    follow_status: follow,
    follower_status: follower,
    unrelated: '不应返回',
  })
  const followingPages = [
    {
      status_code: 0,
      has_more: true,
      followings: [
        followed(uid),
        followed('self_test'),
        followed('one-way', 1, 0),
        followed('inconsistent', 2, 0),
      ],
    },
    { status_code: 0, has_more: false, followings: [followed(uid), followed('second-peer')] },
  ]
  const pagesRead = []
  let challengeList = false
  let profileFromPage = false
  initialProfileApi = false
  const conversation = '0:1:' + ownerUid + ':' + friendUid
  const calls = []
  await context.route('**/*', async (route) => {
    const url = new URL(route.request().url())
    if (url.origin !== 'https://www.douyin.com') return route.abort()
    if (url.pathname === following) {
      if (url.searchParams.has('frame'))
        return route.fulfill({
          json: { status_code: 0, has_more: false, followings: [followed('wrong-frame')] },
        })
      const page = Number(url.searchParams.get('page'))
      pagesRead.push(page)
      return route.fulfill({ json: followingPages[page] })
    }
    if (url.pathname.startsWith(profileBase)) {
      const own = url.pathname.endsWith('/self/')
      calls.push(own ? 'self' : 'other')
      if (own && profileFromPage) return route.fulfill({ json: { status_code: 1 } })
      return route.fulfill({
        json: {
          status_code: 0,
          user: {
            uid: own ? ownerUid : friendUid,
            sec_uid: own ? 'self_test' : uid,
            unique_id: own ? 'myaccount' : 'testfriend',
            nickname: own ? '测试账号' : '接口好友',
            follow_status: mutual ? 2 : 1,
            follower_status: 1,
          },
        },
      })
    }
    if (route.request().resourceType() !== 'document') return route.abort()
    const self = url.pathname === '/user/self'
    const response = profileBase + (self ? 'self/' : 'other/?sec_user_id=' + uid)
    const page = self
      ? `<div data-e2e="user-info"><h1>当前用户</h1>
          ${profileFromPage ? '<p>抖音号：myaccount</p><button>编辑资料</button>' : ''}
          <button data-e2e="user-info-follow">关注 5</button>
         </div>
         <iframe srcdoc="<script>fetch('${following}?frame=1')<\/script>" hidden></iframe>
         <script>
           document.querySelector('[data-e2e="user-info-follow"]').onclick=async()=>{
             history.replaceState(null, '', '?show=following')
             const frame = document.querySelector('iframe')
             await frame.contentWindow.fetch('${following}?frame=1')
             if (${challengeList}) document.body.insertAdjacentHTML('beforeend','<p>请完成安全验证</p>')
             await fetch('${following}?page=0')
             const el = document.createElement('div')
             el.dataset.e2e = 'user-fans-container'
             el.style = 'height:80px;overflow-y:scroll'
             el.innerHTML = '<div style="height:360px">关注</div>'
             el.addEventListener('scroll',()=>fetch('${following}?page=1'),{once:true})
             document.body.append(el)
           }
         </script>`
      : `
      <button>互相关注</button>
      <button onclick="document.querySelector('main').hidden=false">私信</button>
      <main class="imContainer" hidden>
        <h2 class="StackLayoutStackChatHeadertitle">测试好友</h2>
        <section class="componentsRightPanelwrapper">
          <div contenteditable="true" class="messageEditorinputArea">&#8203;</div>
          <button class="messageMsgInputpublishBtn">发出</button>
        </section>
      </main>
      <script>
        const panel=document.querySelector('section')
        const box=panel.querySelector('[contenteditable]')
        // A real background page can render messages before the header's friend profile.
        // Start that delay on the first check so the popup timeout cannot mask the race.
        const props={curConversation:{id:'${conversation}',type:1}}
        let requested=false,recipient
        Object.defineProperty(props,'opponentUserProfile',{get(){
          if(!requested){
            requested=true
            setTimeout(()=>{recipient={uid:'${friendUid}',sec_uid:'${uid}'}},350)
          }
          return recipient
        }})
        document.querySelector('h2').__reactFiber$mock={return:{memoizedProps:props}}
        function add(n,text,isFromMe,isStrangerMessage=false){
          const serverId=String(9200000000000000000n+BigInt(n))
          const message={
            serverId, indexInConversation:serverId,conversationId:'${conversation}',conversationType:1,
            type:7,isNormalMsg:true,isStrangerMessage,isRecalled:false,serverStatus:0,
            sender:isFromMe?'${ownerUid}':'${friendUid}',secSender:isFromMe?'self_test':'${uid}',isFromMe,
            createdAt:new Date(1700000000000+n),content:JSON.stringify({text})
          }
          const row=document.createElement('div')
          row.dataset.messageServerId=serverId
          row.__reactFiber$mock={return:{memoizedProps:{message}}}
          row.innerText='仅按接口读取'
          panel.prepend(row)
        }
        add(0,'互关前的来信',false,true)
        add(1,'第一条',true)
        add(2,'新来信',false)
        panel.querySelector('button').onclick=()=>{add(3,box.innerText,true);box.innerText=''}
      </script>`
    return route.fulfill({
      contentType: 'text/html; charset=utf-8',
      body: '<!doctype html><body>' + page + '<script>fetch("' + response + '")</script></body>',
    })
  })
  assert.deepEqual(await channel.identity(true), me)
  await assert.rejects(
    channel.mutuals('not-me', () => true),
    /登录账号/,
  )
  assert.deepEqual(pagesRead, [])
  assert.deepEqual(await channel.mutuals(me.id, () => true), {
    items: [uid, 'second-peer'].map((id) => ({ id, name: '同名好友' })),
    partial: false,
  })
  assert.deepEqual(pagesRead, [0, 1])
  assert.equal(context.pages().length, 1)
  followingPages[1] = { status_code: 1, followings: [], has_more: false }
  assert.deepEqual(await channel.mutuals(me.id, () => true), {
    items: [{ id: uid, name: '同名好友' }],
    partial: true,
  })
  followingPages[0] = {
    status_code: 0,
    has_more: false,
    followings: [followed('../bad'), followed('bad-status', '2'), {}],
  }
  assert.deepEqual(await channel.mutuals(me.id, () => true), { items: [], partial: true })
  followingPages[0] = { status_code: 0, has_more: false, followings: [] }
  assert.deepEqual(await channel.mutuals(me.id, () => true), { items: [], partial: false })
  followingPages[0] = { status_code: 1, has_more: false, followings: [] }
  await assert.rejects(
    channel.mutuals(me.id, () => true),
    /未能读取关注列表/,
  )
  challengeList = true
  await assert.rejects(
    channel.mutuals(me.id, () => true),
    /人工接管.*验证/,
  )
  challengeList = false
  assert.equal(context.pages().length, 1)
  assert.equal(calls.includes('other'), false)
  assert.equal(await channel.inspect(uid), '接口好友')
  const current = await channel.read(uid, true)
  assert.deepEqual(
    current.map((r) => [r.side, r.text, r.time]),
    [
      ['in', '', 1700000000000],
      ['out', '第一条', 1700000000001],
      ['in', '新来信', 1700000000002],
    ],
  )
  // The picker can verify the account from the page alone. Its missing UID must not invalidate the open IM.
  profileFromPage = true
  followingPages[0] = { status_code: 0, has_more: false, followings: [followed(uid)] }
  assert.deepEqual(await channel.mutuals(me.id, () => true), {
    items: [{ id: uid, name: '同名好友' }],
    partial: false,
  })
  profileFromPage = false
  assert.equal(context.pages().length, 2)
  assert.deepEqual(await channel.read(uid), current)
  const confirmed = await channel.send(
    uid,
    me.id,
    latest(current),
    '测试回执',
    () => true,
    async () => {},
  )
  assert.ok(confirmed)
  assert.equal(latest(await channel.read(uid)), confirmed)
  // Even a filtered message must invalidate a reply prepared against an earlier position.
  const modern = context.pages().find((p) => p.url().endsWith(uid))
  // The stale chat still has a cached mutual button. It cannot authorize a read or a send.
  mutual = false
  channel.chats.get(uid).opened = Date.now() - 181000
  await assert.rejects(channel.read(uid), FriendUnavailable)
  await assert.rejects(channel.read(uid, true, true), FriendUnavailable)
  assert.equal(context.pages().length, 2)
  mutual = true
  assert.equal(latest(await channel.read(uid, true, true)), confirmed)
  const messageNode = modern.locator('[data-message-server-id]').first()
  await messageNode.evaluate((node) => {
    node.innerText = '请完成安全验证'
  })
  assert.equal(latest(await channel.read(uid)), confirmed)
  await modern.evaluate(() =>
    document.body.insertAdjacentHTML('beforeend', '<div id="captcha_container">请完成安全验证</div>'),
  )
  await assert.rejects(channel.read(uid), (e) => e instanceof LoginRequired && e.kind === 'verify')
  await modern.locator('#captcha_container').evaluate((el) => el.remove())
  await modern.locator('[contenteditable]').fill('自己的草稿')
  assert.equal(await channel.reopenIfEmpty(uid), false)
  assert.equal(await modern.locator('[contenteditable]').innerText(), '自己的草稿')
  await modern.locator('[contenteditable]').fill('')
  await modern.evaluate(() => window.add(4, '不能触发回复', false, true))
  const skipped = await channel.read(uid)
  assert.equal(skipped.at(-1).text, '')
  assert.notEqual(latest(skipped), confirmed)
  assert.equal(
    await channel.send(
      uid,
      me.id,
      confirmed,
      '已过期',
      () => true,
      async () => {},
    ),
    false,
  )
  assert.equal(latest(await channel.read(uid)), latest(skipped))
  // The second send temporarily has no server ID. The friend replies before our next poll.
  await modern.evaluate(() => {
    window.add(5, '第二次来信', false)
    window.clicks = 0
    const panel = document.querySelector('section')
    const box = panel.querySelector('[contenteditable]')
    panel.querySelector('button').onclick = () => {
      window.clicks++
      window.add(6, box.innerText, true)
      box.innerText = ''
      const node = panel.firstElementChild
      const { message } = node.__reactFiber$mock.return.memoizedProps
      const serverId = message.serverId
      node.dataset.messageServerId = message.serverId = '0'
      setTimeout(() => {
        node.dataset.messageServerId = message.serverId = serverId
        window.add(7, '收到啦', false)
      }, 3300)
    }
  })
  let reservations = 0
  const sendTest = async (
    text,
    prepare = async () => {
      reservations++
    },
  ) => channel.send(uid, me.id, latest(await channel.read(uid)), text, () => true, prepare)
  const second = await sendTest('测试回执')
  const received = await channel.read(uid)
  assert.ok(second && second !== confirmed)
  assert.equal(second, received.at(-2).id)
  assert.equal(received.at(-1).text, '收到啦')
  assert.equal(reservations, 1)
  assert.equal(await modern.evaluate(() => window.clicks), 1)
  // An ambiguous control must never lead to a click or leave our own draft behind.
  const button = modern.locator('section button')
  await button.evaluate((el) => el.after(el.cloneNode(true)))
  await assert.rejects(sendTest('不应发送'), SendSkipped)
  assert.equal(reservations, 1)
  await button.last().evaluate((el) => el.remove())
  // Change the chat or draft during the durable write. Never overwrite a user's draft.
  assert.equal(await sendTest('旧回复', () => modern.evaluate(() => window.add(8, '更晚的消息', false))), false)
  const modernEditor = modern.locator('[contenteditable]')
  assert.equal((await modernEditor.innerText()).trim(), '')
  assert.equal(await sendTest('放弃', () => modernEditor.fill('保留我的草稿')), false)
  assert.equal(await modernEditor.innerText(), '保留我的草稿')
  await modernEditor.fill('')
  assert.equal(await modern.evaluate(() => window.clicks), 1)
  // A missing receipt cannot be confirmed by old identical text or trigger a second click.
  await button.evaluate((el) => {
    el.onclick = () => {
      window.clicks++
      document.querySelector('[contenteditable]').innerText = ''
    }
  })
  await assert.rejects(sendTest('测试回执'), (e) => e instanceof SendUnconfirmed && /超时/.test(e.message))
  assert.equal(await modern.evaluate(() => window.clicks), 2)
  // Make the button inaccessible only after the trial click and the durable write.
  await assert.rejects(
    sendTest('点击超时留下的草稿', () =>
      button.evaluate((el) => {
        el.disabled = true
      }),
    ),
    (e) => e instanceof SendUnconfirmed && /提交发送操作时未收到确认/.test(e.message),
  )
  await button.evaluate((el) => {
    el.disabled = false
  })
  assert.equal((await modernEditor.innerText()).trim(), '')
  assert.equal(await modern.evaluate(() => window.clicks), 2)
  assert.equal((await channel.read(uid)).at(-1).text, '更晚的消息')
  // A receipt can arrive while the editor still shows the submitted text.
  // Confirm the outgoing bubble first, then clear only our unchanged draft.
  await button.evaluate((el) => {
    el.onclick = () => {
      const editor = document.querySelector('[contenteditable]')
      window.add(10, editor.innerText, true)
      window.clicks++
    }
  })
  const residualDraftReceipt = await sendTest('确认后清理残留草稿')
  assert.ok(residualDraftReceipt)
  assert.equal((await modernEditor.innerText()).trim(), '')
  assert.equal(await modern.evaluate(() => window.clicks), 3)
  await button.evaluate((el) => {
    el.onclick = () => {
      const editor = document.querySelector('[contenteditable]')
      window.add(11, editor.innerText.replaceAll('\n', '\r\n'), true)
      editor.innerText = ''
      window.clicks++
    }
  })
  const summary = '1.  画面\r\n\r\n  2.\t结尾\u200b有彩蛋😃'
  assert.ok(await sendTest(summary))
  assert.equal((await channel.read(uid)).at(-1).text.replaceAll('\r', ''), '1. 画面\n2. 结尾有彩蛋😃')
  assert.equal(await modern.evaluate(() => window.clicks), 4)
  await assert.rejects(
    sendTest(summary, () => modernEditor.fill('')),
    SendSkipped,
  )
  assert.equal(await sendTest(summary, () => modernEditor.fill('本人正在写')), false)
  assert.equal(await modernEditor.innerText(), '本人正在写')
  await modernEditor.fill('')
  assert.equal(await modern.evaluate(() => window.clicks), 4)
  // A temporary loss of the header blocks cleanup. Recheck the same field
  // after recovery, even when a person has replaced it with identical text.
  const title = modern.locator('h2')
  for (const edited of [false, true]) {
    await assert.rejects(
      sendTest('暂存的回复', async () => {
        await title.evaluate((el) => {
          el.hidden = true
        })
        throw new SendSkipped('提交前页面尚未就绪')
      }),
      SendSkipped,
    )
    assert.equal(await modernEditor.innerText(), '暂存的回复')
    if (edited) await modernEditor.fill('暂存的回复')
    await title.evaluate((el) => {
      el.hidden = false
    })
    if (edited) {
      await assert.rejects(channel.read(uid), /未发送的输入内容/)
      assert.equal(await modernEditor.innerText(), '暂存的回复')
      await modernEditor.fill('')
    } else {
      await channel.read(uid)
      assert.equal((await modernEditor.innerText()).trim(), '')
    }
  }
  await checkGroupBrowser(channel, context, me.id, ownerUid, friendUid, profileBase)
  await checkMedia(channel, modern, uid, me.id)
  mutual = false
  await assert.rejects(
    channel.send(
      uid,
      me.id,
      confirmed,
      '取消互关后禁止发送',
      () => true,
      async () => {},
    ),
    /互相关注/,
  )
  assert.ok(calls.includes('self') && calls.includes('other'))
  await channel.close()
  await channel.erase(dir)
  assert.equal(channel.alive(), false)
  console.log('Passed offline browser checks with all page requests intercepted.')
} finally {
  await channel.close()
  await rm(root, { recursive: true, force: true, maxRetries: 4 })
}
