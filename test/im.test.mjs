import { test } from 'node:test'
import { strict as assert } from 'node:assert'
import { JSDOM } from 'jsdom'
import { ChatLoading, webProfile, imSnapshot } from '../lib/im.js'
import { receipt } from '../lib/browser.js'
import { Notice } from '../lib/state.js'

const origin = 'https://www.douyin.com'
const peer = { id: 'sec_test_friend', uid: '9007199254740993' }
const owner = '9007199254740992'
const thread = '0:1:' + owner + ':' + peer.uid
const endpoint = '/aweme/v1/web/user/profile/'
const api = (self = false) => origin + endpoint + (self ? 'self/' : 'other/?sec_user_id=' + peer.id)
const user = {
  nickname: '好友',
  uid: peer.uid,
  sec_uid: peer.id,
  follow_status: 2,
  follower_status: 1,
  unique_id: 'name01',
  short_id: '00123',
}
function mockPage(url, body, iframe = false) {
  const main = {}
  return {
    mainFrame: () => main,
    async waitForResponse(filter) {
      const response = {
        url: () => url,
        ok: () => true,
        frame: () => (iframe ? {} : main),
        json: async () => body,
      }
      if (!filter(response)) throw new Error('timeout')
      return response
    },
  }
}

test('web profile matches the exact endpoint, target and mutual relationship', async () => {
  const parse = (u) => webProfile(mockPage(api(), { status_code: 0, user: u }), peer.id)
  assert.deepEqual(await parse(user), {
    uid: peer.uid,
    sec: peer.id,
    name: '好友',
    number: 'name01',
    mutual: true,
  })
  for (const change of [{ follow_status: 1 }, { follower_status: 0 }, { follow_status: undefined }])
    assert.equal((await parse({ ...user, ...change })).mutual, false)
  assert.equal(await parse({ ...user, uid: Number(peer.uid) }), undefined)
  assert.equal(await parse({ ...user, sec_uid: 'different' }), undefined)
  assert.equal(
    (await webProfile(mockPage(api(true), { status_code: 0, user: { ...user, unique_id: '' } }))).number,
    user.short_id,
  )
  for (const url of [
    api(true),
    api().replace(peer.id, 'another'),
    api().replace(origin, 'https://example.com'),
    api() + 'x',
  ])
    assert.equal(await webProfile(mockPage(url, { status_code: 0, user }), peer.id), undefined)
  assert.equal(await webProfile(mockPage(api(), { status_code: 0, user }, true), peer.id), undefined)
  assert.equal(await webProfile(mockPage(api(), { status_code: 1, user }), peer.id), undefined)
})

function fixture(t) {
  const dom = new JSDOM(
    `<div class="imContainer">
 <h2 class="StackLayoutStackChatHeadertitle">同名</h2>
 <div class="componentsRightPanelwrapper">
 <div class="messageEditorinputArea" contenteditable="true"></div>
 </div></div>`,
    { url: origin, runScripts: 'outside-only' },
  )
  t.after(() => dom.window.close())
  const { window } = dom
  window.Element.prototype.getClientRects = () => [{}]
  const doc = window.document
  const panel = doc.querySelector('.componentsRightPanelwrapper')
  const header = doc.querySelector('h2')
  const editor = panel.firstElementChild
  editor.innerText = '\u200b'
  const props = { curConversation: { id: thread }, opponentUserProfile: { uid: peer.uid, sec_uid: peer.id } }
  const fiber = '__reactFiber$offline'
  header[fiber] = { return: { memoizedProps: props } }
  const page = { evaluate: (fn, args) => window.eval('(' + fn.toString() + ')')(args) }
  const add = (n, extra = {}) => {
    const row = doc.createElement('div')
    const num = String(9223372036854700000n + BigInt(n))
    const message = {
      serverId: num,
      conversationType: 1,
      conversationId: thread,
      sender: peer.uid,
      secSender: peer.id,
      isFromMe: false,
      isNormalMsg: true,
      isStrangerMessage: false,
      isRecalled: false,
      type: 7,
      serverStatus: 0,
      content: JSON.stringify({ text: '消息' + n, quotedText: '忽略引用' }),
      createdAt: new window.Date(1700000000000 + n),
      indexInConversation: num,
      ...extra,
    }
    row.dataset.messageServerId = message.serverId
    row.innerText = '不使用页面文字'
    row[fiber] = { return: { memoizedProps: { message } } }
    panel.prepend(row)
    return { row, message }
  }
  return { page, editor, props, add, read: (catchUp = false) => imSnapshot(page, peer, owner, catchUp) }
}

test('use decoded IM time and text, order by the full 64-bit sequence, preserve manual direction', async (t) => {
  const { add, read, editor } = fixture(t)
  add(1)
  add(2, { isFromMe: true, sender: owner, secSender: 'self' })
  add(3)
  const data = await read()
  assert.deepEqual(
    Array.from(data.rows, (r) => [r.side, r.text, r.time]),
    [
      ['in', '消息1', 1700000000001],
      ['out', '消息2', 1700000000002],
      ['in', '消息3', 1700000000003],
    ],
  )
  assert.equal(data.draft, '')
  editor.innerText = '手动输入'
  assert.equal((await read()).draft, '手动输入')
  assert.doesNotMatch(JSON.stringify(data), /sec_test_friend|忽略引用|不使用页面文字/)
  for (let n = 4; n <= 75; n++) add(n)
  assert.equal((await read()).rows.length, 60)
  assert.equal((await read(true)).rows.length, 75)
})

test('a partially loaded chat cannot fall back, read text or establish an empty history', async (t) => {
  const { props, add, read } = fixture(t)
  const refused = (e) => e instanceof Notice && !(e instanceof ChatLoading)
  await assert.rejects(read(), ChatLoading)
  const { message } = add(1)
  let accessed = false
  Object.defineProperty(message, 'content', {
    get() {
      accessed = true
      return '{"text":"已核对"}'
    },
  })
  const profile = props.opponentUserProfile
  delete props.opponentUserProfile
  await assert.rejects(read(), ChatLoading)
  props.curConversation.id = '0:1:1:2'
  await assert.rejects(read(), refused)
  props.curConversation.id = thread
  props.curConversation.type = 2
  await assert.rejects(read(), refused)
  props.curConversation.type = 1
  props.opponentUserProfile = { uid: peer.uid }
  await assert.rejects(read(), ChatLoading)
  props.opponentUserProfile = { sec_uid: 'different' }
  await assert.rejects(read(), refused)
  assert.equal(accessed, false)
  props.opponentUserProfile = profile
  assert.equal((await read()).rows[0].text, '已核对')
})

test('an unverified recipient, group, ambiguous ID or sender cannot use the fallback reader', async (t) => {
  const { page, add, read, props } = fixture(t)
  const { row, message } = add(1)
  await assert.rejects(imSnapshot(page, peer, undefined, true), /单聊/)
  for (const change of [
    { conversationType: 2 },
    { conversationId: '0:1:1:2' },
    { sender: owner },
    { isFromMe: true },
    { secSender: 'other' },
    { isStrangerMessage: undefined },
    { isStrangerMessage: 'false' },
    { serverId: '11' },
    { indexInConversation: null },
  ]) {
    const original = { ...message }
    Object.assign(message, change)
    await assert.rejects(read(), /单聊/)
    Object.assign(message, original)
  }
  props.opponentUserProfile.sec_uid = 'other'
  await assert.rejects(read(), /单聊/)
  props.opponentUserProfile.sec_uid = peer.id
  props.curConversation.id = 'other'
  await assert.rejects(read(), /单聊/)
  props.curConversation.id = thread
  const second = add(2, { indexInConversation: message.indexInConversation })
  await assert.rejects(read(), /单聊/)
  second.row.remove()
  add(1)
  await assert.rejects(read(), /单聊/)
  row.remove()
  assert.equal((await read()).rows.length, 1)
})

test('outgoing placeholders wait for confirmed metadata and cannot hide identity conflicts', async (t) => {
  const { add, read } = fixture(t)
  const { message: incoming } = add(1)
  const { row, message } = add(2, { isFromMe: true, sender: owner, secSender: 'self' })
  const original = { ...message }
  message.serverId = row.dataset.messageServerId = '0'
  await assert.rejects(read(), ChatLoading)
  incoming.sender = owner
  const unsafe = (e) => e instanceof Notice && !(e instanceof ChatLoading)
  await assert.rejects(read(), unsafe)
  incoming.sender = peer.uid
  message.conversationId = '0:1:1:2'
  await assert.rejects(read(), unsafe)
  Object.assign(message, original)
  await assert.rejects(read(), unsafe)
  row.dataset.messageServerId = message.serverId
  message.indexInConversation = null
  await assert.rejects(read(), ChatLoading)
  message.indexInConversation = original.indexInConversation
  assert.equal((await read()).rows.length, 2)
})

test('a receipt must be a single new outgoing message after the original anchor', () => {
  const old = { id: 'old', side: 'out', text: '相同回复' }
  const anchor = { id: 'anchor', side: 'in', text: '来信' }
  const reply = { ...old, id: 'reply' }
  const follow = { ...anchor, id: 'follow' }
  const confirm = (...rows) => receipt([old, anchor], rows, old.text)
  assert.equal(confirm(old, anchor, reply, follow), reply.id)
  assert.equal(confirm(anchor, reply), reply.id)
  for (const rows of [
    [old, anchor],
    [old, reply],
    [anchor, old],
    [reply, anchor],
    [anchor, follow],
    [anchor, reply, { ...reply, id: 'copy' }],
    [anchor, reply, { ...follow, side: 'unknown' }],
    [anchor, { ...reply, text: '' }],
    [anchor, anchor, reply],
  ])
    assert.equal(confirm(...rows), undefined)
})

test('a verified mutual chat can contain stranger-marked rows without exposing their text', async (t) => {
  const { add, read } = fixture(t)
  const { message } = add(1, { isStrangerMessage: true })
  Object.defineProperty(message, 'content', {
    get() {
      assert.fail('must never access stranger message content')
    },
  })
  const [cursor] = (await read()).rows
  assert.equal(cursor.raw, message.serverId)
  assert.equal(cursor.text, '')
  add(2, { type: 8 })
  add(3, { type: 25 })
  add(4)
  for (const catchUp of [true, false]) {
    const { rows } = await read(catchUp)
    assert.deepEqual(
      Array.from(rows, (row) => row.text),
      ['', '', '', '消息4'],
    )
    assert.equal(rows[0].raw, cursor.raw)
  }
  for (const change of [
    { sender: owner },
    { secSender: 'another' },
    { conversationId: '0:1:1:2' },
    { conversationType: 2 },
  ]) {
    const key = Object.keys(change)[0]
    const original = message[key]
    Object.assign(message, change)
    await assert.rejects(read(), /单聊/)
    message[key] = original
  }
})

test('recalled, unsupported, unconfirmed and malformed messages cannot turn into chat text', async (t) => {
  const { add, read } = fixture(t)
  for (const [i, change] of [
    { isRecalled: true },
    { type: 8 },
    { isNormalMsg: false },
    { serverStatus: 1 },
    { content: 'raw' },
    { content: '{"text":12}' },
    { content: '{"quotedText":"test"}' },
  ].entries())
    add(i, change)
  assert.ok((await read()).rows.every((x) => x.text === ''))
})

test('only verified incoming media produces a reference, never a URL, caption, key or filename', async (t) => {
  const { add, read } = fixture(t)
  const content = JSON.stringify({
    itemId: '1234567890123456789',
    name: 'private.webp',
    skey: 'private',
    url: 'https://example.org',
  })
  const photo = add(1, { type: 27, content })
  add(2, { type: 30, content, clientId: 'video-client' })
  add(3, { type: 8, content })
  add(4, { type: 150, content })
  for (const [i, change] of [
    { isStrangerMessage: true },
    { isRecalled: true },
    { serverStatus: 1 },
    { isNormalMsg: false },
    { isFromMe: true, sender: owner },
    { type: 8, content: '{"itemId":"../other"}' },
    { type: 150, content: '{"name":"private.exe"}' },
  ].entries())
    add(5 + i, { type: 27, content, ...change })
  const { rows } = await read()
  assert.deepEqual(
    Array.from(rows.slice(0, 4), (r) => r.media.kind),
    ['image', 'video', 'share', 'file'],
  )
  assert.equal(rows[0].media.message, photo.message.serverId)
  assert.equal(rows[1].media.client, 'video-client')
  assert.equal(rows[2].media.item, '1234567890123456789')
  assert.ok(rows.slice(4).every((r) => !r.media))
  assert.doesNotMatch(JSON.stringify(rows), /private|https|skey|webp/)
})

test('a voice bubble needs no player, transcript or audio data and only incoming voice is eligible', async (t) => {
  const { add, read } = fixture(t)
  const { row, message } = add(1, { type: 17 })
  row.innerHTML =
    '<div class="MessageItemAudioaudioBoxWrapper"><div class="MessageItemAudioaudioBox"></div></div>'
  Object.defineProperty(message, 'content', {
    get() {
      assert.fail('must not open audio data')
    },
  })
  add(2, { type: 150, content: '{"name":"private.M4A"}' })
  add(3, { type: 17, isFromMe: true, sender: owner })
  add(4, { type: 17, isRecalled: true })
  add(5, { type: 17, isStrangerMessage: true })
  const { rows } = await read()
  assert.deepEqual(
    Array.from(rows, (r) => r.media?.kind),
    ['audio', 'audio', undefined, undefined, undefined],
  )
  assert.doesNotMatch(JSON.stringify(rows), /private|M4A/)
})

test('use the API timestamp before the bubble metadata and never parse dates in the text', async (t) => {
  const { add, read } = fixture(t)
  const { row, message } = add(1, { content: '{"text":"2025-01-01T09:00:00Z"}' })
  row.dataset.timestamp = '1600000000'
  assert.equal((await read()).rows[0].time, 1700000000001)
  message.createdAt = null
  assert.equal((await read()).rows[0].time, 1600000000000)
  delete row.dataset.timestamp
  assert.equal((await read()).rows[0].time, undefined)
})
