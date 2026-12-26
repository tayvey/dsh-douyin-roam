import { test } from 'node:test'
import assert from 'node:assert/strict'
import { setImmediate as settle } from 'node:timers/promises'
import { defaults } from '../lib/shared.js'
import { Roam } from '../lib/engine.js'
import { controller } from '../lib/index.js'
import { ChatMemory } from '../lib/memory.js'
import { MediaChanged, MediaFailure } from '../lib/media.js'
import { DshModels, decodeSelection, replyRequest } from '../lib/model.js'
import { summaryRequest } from '../lib/compaction.js'
import { digest, initial, schema } from '../lib/state.js'
import { DraftPresent, matchesGroupTarget, receipt, SendSkipped, SendUnconfirmed } from '../lib/browser.js'

const id = 'group:9200000000000000001',
  other = 'group:9200000000000000002'
const members = [id, other].map((id) => ({ id, name: '同名', members: 4 }))
const owner = 'acct'
const me = '987654321012345678'
const alice = '987654321012345679',
  bob = '987654321012345681'
const replyToMe = { original: '1', side: 'out', sender: me, text: '前面说过的' }
const replyToOther = { original: '2', side: 'in', sender: alice, text: '群友说过的' }
const item = (n, text = '消息' + n, mention, sender = alice, extra = {}) => ({
  id: String(n),
  side: sender === me ? 'out' : 'in',
  text,
  ...extra,
  group: { sender, sequence: String(n), mention, ...extra.group },
})
const direct = (n, sender = alice) => item(n, '点名' + n, 'me', sender)

async function setup(t, options = {}) {
  let now = Date.now(),
    open = false
  const state = options.state ?? {
    ...initial(),
    account: owner,
    accountName: '小号',
    groups: members.slice(0, 1).map((x) => ({ ...x, enabled: true, until: 0 })),
  }
  const rows = options.rows ?? { [id]: [item(1, '已有历史', undefined, me)], [other]: [] }
  const memory = options.memory ?? new ChatMemory(':memory:')
  const sends = [],
    calls = [],
    reads = [],
    media = []
  let saved
  const channel = {
    open: async () => {
      open = true
    },
    alive: () => open,
    close: async () => {
      open = false
    },
    hasSession: async () => true,
    identity: async () => ({ kind: 'ready', id: owner, label: '小号' }),
    release: async () => {},
    groups: async () => ({ items: members, partial: false }),
    read: async (id) => {
      reads.push(id)
      return rows[id]
    },
    media: async (id, ref, anchor, signal, vision, target) => {
      media.push(ref.message)
      if (options.media) return options.media(ref, anchor, vision, target)
      return { kind: 'audio', frames: [], transcript: '测试转写' }
    },
    async send(id, account, anchor, text, valid, prepare, refs, quotes, target, mentions) {
      assert.equal(account, owner)
      if (target) assert.ok(matchesGroupTarget(rows[id], anchor, target))
      else assert.equal(rows[id].at(-1)?.id ?? 'empty', anchor)
      if (!valid() || (target && !matchesGroupTarget(rows[id], anchor, target))) return false
      await prepare()
      if (!valid()) return false
      const event = { id, anchor, text, mentions: mentions ?? [] }
      sends.push(event)
      const echo = () => {
        const source = rows[id].find((r) => r.id === anchor)
        const row = item(Number(rows[id].at(-1).id) + 1, text, undefined, me, {
          quote: { original: anchor, side: 'in', sender: source.group.sender, text: source.text },
        })
        rows[id].push(row)
        return { id: row.id, messages: rows[id].slice() }
      }
      if (options.send) return options.send(event, echo)
      if (target) return echo()
      const row = item(Number(rows[id].at(-1).id) + 1, text, undefined, me)
      rows[id].push(row)
      return row.id
    },
  }
  const models = {
    check: async () => {},
    checkVision: options.checkVision ?? (async () => {}),
    contextWindow: async () => options.window ?? 8192,
    summarize: options.summarize,
    async reply(settings, history, input, signal, usage, opts) {
      const call = { history, input, signal, ...opts }
      calls.push(call)
      const result = await options.reply?.(call)
      return result ?? (opts.group === 'select' ? { action: 'skip' } : { action: 'reply', text: '回复' })
    },
  }
  const engine = new Roam(
    state,
    async (s) => {
      saved = s
    },
    channel,
    models,
    () => now,
    memory,
  )
  t.after(() => engine.dispose())
  const tick = async (ms = 0) => {
    now += ms
    await engine.tick()
    await settle()
    await settle()
  }
  if (options.state) await engine.boot()
  else {
    await engine.control('connect')
    await engine.control('start')
    await tick()
  }
  const api = controller(engine, models)
  const post = (body) =>
    api(
      new Request('http://localhost/', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      }),
    )
  return {
    engine,
    state,
    channel,
    rows,
    calls,
    sends,
    reads,
    media,
    memory,
    tick,
    post,
    get saved() {
      return saved
    },
  }
}

test('old state opts into no groups, exact membership is revalidated, and only selected IDs are polled', async (t) => {
  const old = initial()
  delete old.groups
  assert.deepEqual(schema.parse(old).groups, [])
  const h = await setup(t)
  const rev = h.state.revision
  assert.deepEqual(h.reads, [id])
  const add = (ids) => h.post({ op: 'addGroups', ids, revision: rev })
  for (const ids of [[other, 'group:234'], [other, other], ['friend'], [id], []])
    assert.equal((await add(ids)).status, 400)
  assert.equal((await h.post({ op: 'friend', id, action: 'remove' })).status, 400)
  assert.equal((await h.post({ op: 'group', id, action: 'remove', revision: rev + 1 })).status, 400)
  assert.equal((await h.post({ op: 'groups', revision: rev })).status, 200)
  assert.equal((await add([other])).status, 200)
  h.rows[other].push(direct(12))
  h.rows[id].push(direct(12))
  await h.tick()
  assert.deepEqual(
    h.sends.map((e) => e.id),
    [id],
  )
  assert.equal(h.state.autoReply, true)
  assert.equal(h.state.groups.length, 2)
  for (const g of [id, other]) await h.engine.friend(g, 'remove')
  assert.equal(h.engine.view().phase, 'ready')
  assert.equal(h.state.autoReply, true)
  await h.engine.addGroups([id], rev)
  assert.equal(h.engine.view().phase, 'running')
})

test('direct mentions and replies to me outrank talk, interjections cannot cancel them, dual triggers send once', async (t) => {
  const h = await setup(t)
  h.rows[id].push(
    item(2, '路过'),
    item(3, '两个标记', 'me', alice, { quote: replyToMe }),
    item(4, '只引用', undefined, bob, { quote: replyToMe }),
    item(5, '成员互相回复', undefined, bob, { quote: replyToOther }),
    item(6, '只点名别人', 'other'),
  )
  await h.tick()
  await h.tick()
  await h.tick()
  await h.tick(6000)
  await h.tick(6000)
  assert.deepEqual(
    h.sends.map((s) => s.anchor),
    ['3', '4'],
  )
  assert.deepEqual(
    h.calls.map((c) => c.group),
    ['direct', 'direct', 'select'],
  )
  assert.match(h.calls[0].input, /引用本账号/)
  assert.match(h.calls[1].input, /只引用/)
  assert.equal(h.calls[1].history.at(-1).text, '【回复群友' + digest(owner, id, alice).slice(0, 8) + '】回复')
  assert.match(JSON.stringify(h.calls[1].history), /成员互相回复.*只点名别人.*回复/)
  assert.doesNotMatch(JSON.stringify(h.calls), /987654321012345|已有历史/)
  assert.doesNotMatch(JSON.stringify(h.saved), /两个标记|成员互相回复|点名别人|987654321012345/)
  assert.equal(h.state.positions[id].unanswered, undefined)
  assert.equal(h.state.groups[0].until, 0)
})

test('group context names exact @ targets and model-selected mentions stay bound to known member IDs', async (t) => {
  const h = await setup(t, {
    reply: ({ group }) =>
      group === 'direct' ? { action: 'reply', text: '问问她吧', mentions: [1, 1, 99] } : undefined,
  })
  h.rows[id].push(
    item(2, '这个方案怎么样？', 'other', alice, { group: { selfUid: me, mentionedUsers: [bob] } }),
    item(3, '有人熟悉吗？', 'me', bob, { group: { selfUid: me, mentionedUsers: [me] } }),
  )
  await h.tick()
  assert.equal(h.sends.length, 1)
  assert.deepEqual(h.sends[0].mentions, [bob])
  const expectedBob = '群友' + digest(owner, id, bob).slice(0, 8)
  assert.equal(h.calls.at(-1).selfUid, me)
  assert.match(JSON.stringify(h.calls.at(-1).input), /提及本账号/)
  assert.match(JSON.stringify(h.calls.at(-1).history), new RegExp('提及' + expectedBob))
  assert.deepEqual(h.calls.at(-1).mentionCandidates, [
    expectedBob,
    '群友' + digest(owner, id, alice).slice(0, 8),
  ])
  assert.doesNotMatch(JSON.stringify(h.calls), /987654321012345681/)
})

test('group send receipts require the selected @ UID as well as the original reply anchor', () => {
  const anchor = item(1, '请问谁熟悉？')
  const tagged = item(2, '@群友 answer', undefined, me, {
    quote: { original: '1', side: 'in', sender: alice, text: anchor.text },
    group: { mentionedUsers: [bob] },
  })
  assert.equal(receipt([anchor], [anchor, tagged], 'answer', [bob]), '2')
  tagged.group.mentionedUsers = []
  assert.equal(receipt([anchor], [anchor, tagged], 'answer', [bob]), undefined)
})

test('an outgoing spark after a confirmed group reply preserves pending mentions and manual takeover', async (t) => {
  const h = await setup(t)
  h.rows[id].push(direct(2), direct(3))
  await h.tick()
  assert.equal(h.sends.length, 1)
  assert.equal(h.state.positions[id].unanswered.length, 1)
  h.rows[id].push(item(5, '聊天火花', undefined, me, { ignored: true }))
  await h.tick(9000)
  await h.tick(9000)
  assert.equal(h.state.groups[0].until, 0)
  assert.deepEqual(
    h.sends.map((s) => s.anchor),
    ['2', '3'],
  )
  assert.equal(h.state.positions[id].unanswered, undefined)
  assert.doesNotMatch(JSON.stringify(h.memory.range(owner, id, 0, 999, 9999).lines), /聊天火花/)
  h.rows[id].push(direct(7), item(8, '', undefined, me))
  await h.tick()
  assert.ok(h.state.groups[0].until > 0)
  assert.equal(h.sends.length, 2)
})

test('ordinary messages wait six seconds, may be skipped and only the chosen media is opened', async (t) => {
  const h = await setup(t, {
    reply: ({ group }) => (group === 'select' ? { action: 'select', target: 2 } : undefined),
  })
  h.rows[id].push(item(2, '', 'all', alice, { media: { kind: 'audio', message: '2' } }))
  await h.tick()
  h.rows[id].push(item(3, '', undefined, bob, { media: { kind: 'audio', message: '3' } }))
  await h.tick(5000)
  assert.equal(h.calls.length, 0)
  await h.tick(1000)
  assert.deepEqual(
    h.calls.map((c) => c.group),
    ['select', 'participate'],
  )
  assert.equal(JSON.parse(h.calls[0].input).length, 2)
  assert.deepEqual(h.media, ['3'])
  assert.match(JSON.stringify(h.calls[1].visuals), /测试转写/)
  assert.deepEqual(
    h.sends.map((e) => e.anchor),
    ['3'],
  )
  h.rows[id].push(direct(7))
  await h.tick()
  assert.match(JSON.stringify(h.calls.at(-1).history), /测试转写/)
})

test('an explicit group schedule persists, sends once at its due time, and pauses cancel future tasks', async (t) => {
  const h = await setup(t, {
    reply: ({ group }) =>
      group === 'direct'
        ? {
            action: 'schedule',
            at: new Date(Date.now() + 60000).toISOString(),
            text: '零点发新年快乐',
            ack: '好，到时我在群里发。',
          }
        : undefined,
  })
  h.rows[id].push(direct(2))
  await h.tick()
  assert.equal(h.state.scheduled.length, 1)
  assert.equal(h.state.scheduled[0].status, 'scheduled')
  assert.equal(h.sends.length, 1)
  assert.equal(h.sends[0].text, '好，到时我在群里发。')
  const saved = schema.parse(h.saved)
  assert.equal(saved.scheduled[0].text, '零点发新年快乐')

  await h.tick(h.state.scheduled[0].at - h.state.scheduled[0].createdAt)
  assert.equal(h.state.scheduled[0].status, 'sent')
  assert.equal(h.sends.length, 2)
  assert.equal(h.sends[1].text, '零点发新年快乐')
  await h.tick()
  assert.equal(h.sends.length, 2)

  const later = await setup(t, {
    reply: ({ group }) =>
      group === 'direct'
        ? {
            action: 'schedule',
            at: new Date(Date.now() + 60000).toISOString(),
            text: '稍后发送',
            ack: '记下了。',
          }
        : undefined,
  })
  later.rows[id].push(direct(2))
  await later.tick()
  assert.equal(later.state.scheduled[0].status, 'scheduled')
  await later.engine.control('pause')
  assert.equal(later.state.scheduled[0].status, 'cancelled')
})

test('strict selection rejects invented targets and private mode remains distinct', async (t) => {
  const h = await setup(t, { reply: () => ({ action: 'select', target: 4 }) })
  h.rows[id].push(item(2))
  await h.tick()
  await h.tick(6000)
  assert.equal(h.sends.length, 0)
  assert.equal(h.state.positions[id].unanswered, undefined)
  for (const message of [
    '{}',
    '{"action":"select","target":0}',
    '{"action":"select","target":1,"text":"x"}',
    '{"action":"reply","text":"x"}',
  ])
    assert.equal(decodeSelection(message).action, 'skip')
  assert.deepEqual(decodeSelection('{"action":"select","target":1}'), { action: 'select', target: 1 })
  const req = (mode) => replyRequest(h.state.settings, [], '消息', undefined, undefined, mode)
  assert.match(req('direct').system, /必须回应/)
  const tagged = replyRequest(h.state.settings, [], '消息', undefined, undefined, 'direct', ['群友a'])
  assert.match(tagged.system, /可@群友/)
  assert.match(tagged.system, /mentions/)
  assert.deepEqual(tagged.data['可@群友'], [{ 编号: 1, 群友: '群友a' }])
  const identified = replyRequest(h.state.settings, [], '消息', undefined, undefined, 'direct', ['群友a'], me)
  assert.equal(identified.data.本账号UID, me)
  assert.doesNotMatch(req('direct').system, /只回应最新来信/)
  assert.match(req('select').system, /保持沉默/)
  assert.match(req().system, /只回应最新来信/)
  assert.match(summaryRequest([], undefined, true).system, /多人.*群友代号/)
})

test('a direct message interrupts optional selection, while unrelated chat does not interrupt an active direct reply', async (t) => {
  const wait = Promise.withResolvers(),
    directWait = Promise.withResolvers()
  const h = await setup(t, { reply: (c) => (c.group === 'select' ? wait.promise : directWait.promise) })
  h.rows[id].push(item(2))
  await h.tick()
  await h.tick(6000)
  h.rows[id].push(direct(3))
  await h.tick()
  assert.equal(h.calls[0].signal.aborted, true)
  h.rows[id].push(item(4, '其他人插话'))
  await h.tick()
  assert.equal(h.calls[1].signal.aborted, false)
  wait.resolve({ action: 'select', target: 1 })
  directWait.resolve({ action: 'reply', text: '收到' })
  await settle()
  assert.deepEqual(
    h.sends.map((e) => e.anchor),
    ['3'],
  )
})

test('unconfirmed native reply waits for the exact reference and retains the next direct message', async (t) => {
  let late
  const h = await setup(t, {
    send: (e, echo) => {
      if (!late) {
        late = echo
        throw new SendUnconfirmed('回执延迟')
      }
      return echo()
    },
  })
  h.rows[id].push(direct(2), direct(3, bob))
  await h.tick()
  assert.equal(h.state.positions[id].unanswered.length, 1)
  h.rows[id].push(item(4, '插话', 'other'))
  await h.tick(3000)
  assert.equal(h.sends.length, 1)
  late()
  await h.tick()
  await h.tick()
  assert.deepEqual(
    h.sends.map((e) => e.anchor),
    ['2', '3'],
  )
  assert.equal(h.calls[1].history.at(-1).text, '【回复群友' + digest(owner, id, alice).slice(0, 8) + '】回复')
  assert.equal(h.state.stats.sent, 2)
  assert.deepEqual(h.engine.view().uncertain, [])
})

test('a failure before submission restores all unresolved group messages; draft, takeover and removal stop replies', async (t) => {
  const h = await setup(t)
  const send = h.channel.send
  h.channel.send = async (...args) => {
    await args[5]()
    throw new SendSkipped('测试')
  }
  h.rows[id].push(direct(2), direct(3, bob))
  await h.tick()
  assert.equal(h.state.positions[id].unanswered.length, 2)
  h.channel.send = send
  await h.tick(5000)
  await h.tick()
  assert.deepEqual(
    h.sends.map((e) => e.anchor),
    ['2', '3'],
  )
  const read = h.channel.read
  h.channel.read = async () => {
    throw new DraftPresent('草稿')
  }
  h.rows[id].push(direct(8))
  await h.tick()
  h.channel.read = read
  await h.tick()
  h.rows[id].push(direct(9), item(10, '我来回', undefined, me))
  await h.tick()
  assert.ok(h.state.groups[0].until)
  await h.engine.friend(id, 'resume')
  await h.tick()
  await h.engine.friend(id, 'remove')
  h.rows[id].push(direct(11))
  await h.tick()
  assert.equal(h.sends.length, 2)
})

test('interrupted generation restarts from hashes, never from old chat history, and memory survives removal', async (t) => {
  const h = await setup(t, { reply: () => new Promise(() => {}) })
  h.rows[id].push(direct(2), direct(3, bob))
  await h.tick()
  const h2 = await setup(t, { state: schema.parse(h.saved), memory: h.memory, rows: h.rows })
  await h2.tick()
  await h2.tick()
  assert.deepEqual(
    h2.sends.map((e) => e.anchor),
    ['2', '3'],
  )
  await h2.engine.friend(id, 'remove')
  h.rows[id].push(item(6, '不应该导入'))
  await h2.engine.addGroups([id, other], h2.state.revision)
  await h2.tick()
  h.rows[id].push(direct(7))
  h.rows[other].push(direct(7))
  await h2.tick()
  const histories = h2.calls.slice(-2).map((c) => JSON.stringify(c.history))
  assert.match(histories[0], /点名2/)
  assert.doesNotMatch(histories[0], /不应该导入/)
  assert.doesNotMatch(histories[1], /点名2/)
  await h2.engine.friend(id, 'forget')
  assert.equal(h2.memory.range(owner, id, 0, 999, 9999).lines.length, 0)
  assert.ok(h2.memory.range(owner, other, 0, 999, 9999).lines.length)
})

test('sensitive messages and system events are excluded, an opt-out affects only that sender', async (t) => {
  const h = await setup(t)
  h.rows[id].push(
    item(2, '验证码', 'me'),
    item(3, '别回了', 'me'),
    direct(4),
    item(5, '系统', 'me', bob, { ignored: true }),
    direct(6, bob),
  )
  await h.tick()
  await h.tick()
  assert.deepEqual(
    h.sends.map((e) => e.anchor),
    ['6'],
  )
  assert.doesNotMatch(JSON.stringify(h.calls), /验证码|别回了|系统|点名4/)
  assert.equal(h.state.groups[0].enabled, true)
})

test('direct skip is retried, explicit safety refusal never becomes a fallback message', async (t) => {
  const h = await setup(t, { reply: ({ input }) => ({ action: input.includes('点名3') ? 'human' : 'skip' }) })
  h.rows[id].push(direct(2), direct(3))
  await h.tick()
  await h.tick()
  assert.equal(h.calls.length, 3)
  assert.deepEqual(
    h.sends.map((e) => e.anchor),
    ['2'],
  )
})

test('many group turns compact with attribution and remain isolated from the same number in private', async (t) => {
  const summaries = []
  const h = await setup(t, {
    window: 4096,
    summarize: async (s, lines, signal, usage, summary, group) => {
      summaries.push({ lines, group })
      return '这个群的旧讨论'
    },
  })
  h.memory.append(owner, id.slice(6), [{ who: '好友', text: '私聊秘密', key: digest('private') }])
  for (let i = 2; i < 48; i++) h.rows[id].push(item(i, '离线群聊'.repeat(25), 'other'))
  h.rows[id].push(direct(48))
  await h.tick()
  assert.ok(summaries.length > 0)
  assert.ok(summaries.every((s) => s.group && s.lines.every((l) => l.who.startsWith('群友'))))
  assert.equal(h.calls[0].summary, '这个群的旧讨论')
  assert.doesNotMatch(JSON.stringify([summaries, h.calls]), /私聊秘密/)
  assert.equal(h.sends.length, 1)
})

test('opt-out addressed to a different member is not a command, and clearing history respects a real opt-out', async (t) => {
  const h = await setup(t)
  h.rows[id].push(
    item(2, '别回了', 'other'),
    item(3, '别再发了', undefined, bob, { quote: replyToOther }),
    direct(4),
  )
  await h.tick()
  assert.equal(h.state.groups[0].muted, undefined)
  h.rows[id].push(item(6, '别回了', 'me'))
  await h.tick()
  assert.equal(h.state.groups[0].muted.length, 1)
  assert.equal(h.engine.view().groups[0].muted, undefined)
  await h.engine.forgetAll()
  await h.tick()
  h.rows[id].push(direct(7), direct(8, bob))
  await h.tick()
  await h.tick()
  assert.deepEqual(
    h.sends.map((e) => e.anchor),
    ['4', '8'],
  )
})

test('busy chats preserve candidate numbering after shortening, and omitted numbers cannot be selected', async (t) => {
  for (const selectLatest of [false, true]) {
    const h = await setup(t, {
      window: 4096,
      summarize: async () => '群内在讨论周末活动',
      reply: ({ group, input }) => {
        if (group === 'select')
          return { action: 'select', target: selectLatest ? JSON.parse(input).at(-1).编号 : 1 }
      },
    })
    for (let i = 2; i <= 61; i++) h.rows[id].push(item(i, '第' + i + '条' + '讨论周末活动'.repeat(25)))
    await h.tick()
    await h.tick(6000)
    const candidates = JSON.parse(h.calls[0].input)
    assert.ok(candidates.length < 60 && candidates[0].编号 > 1)
    assert.equal(candidates.at(-1).编号, 60)
    assert.deepEqual(
      h.sends.map((e) => e.anchor),
      selectLatest ? ['61'] : [],
    )
  }
})

test('group removal during generation cancels delivery without stopping another selected group', async (t) => {
  const wait = Promise.withResolvers()
  const h = await setup(t, { reply: ({ input }) => (input.includes('点名2') ? wait.promise : undefined) })
  await h.engine.addGroups([other], h.state.revision)
  await h.tick()
  h.rows[id].push(direct(2))
  h.rows[other].push(direct(3))
  await h.tick()
  await h.engine.friend(id, 'remove')
  wait.resolve({ action: 'reply', text: '过期回复' })
  await h.tick()
  assert.ok(h.calls[0].signal.aborted)
  assert.deepEqual(
    h.sends.map((e) => e.id),
    [other],
  )
  assert.equal(h.state.autoReply, true)
})

test('a late outgoing message with identical text but a different quote is never a group receipt', async (t) => {
  const h = await setup(t, {
    send: () => {
      throw new SendUnconfirmed('回执延迟')
    },
  })
  h.rows[id].push(direct(2))
  await h.tick()
  h.rows[id].push(item(3, '回复', undefined, me, { quote: { ...replyToOther, original: '1' } }))
  await h.tick(16000)
  await h.tick()
  assert.equal(h.state.stats.sent, 0)
  assert.equal(h.sends.length, 1)
  assert.ok(h.state.groups[0].until > 0)
})

test('DSH adapter accepts selection only on the first pass and preserves explicit safety refusals', async () => {
  let output
  const models = new DshModels({
    workspaceRegistry: { list: () => [{ id: 'work' }] },
    llm: {
      isModelInCatalog: async () => true,
      async *stream() {
        yield { type: 'text-delta', text: output }
        yield { type: 'finish', reason: { kind: 'stop' } }
      },
    },
  })
  const invoke = (group, message) => {
    output = JSON.stringify(message)
    return models.reply(
      { ...defaults, workspace: 'work', model: 'mock-chat' },
      [],
      '聊聊',
      new AbortController().signal,
      () => {},
      { group, maxTokens: 512 },
    )
  }
  const selection = { action: 'select', target: 2 }
  assert.deepEqual(await invoke('select', selection), selection)
  assert.deepEqual(await invoke('select', { action: 'reply', text: '直接发' }), { action: 'skip' })
  assert.deepEqual(await invoke('direct', selection), { action: 'human' })
  assert.deepEqual(await invoke('direct', { action: 'human' }), { action: 'human' })
  assert.deepEqual(await invoke('direct', { action: 'reply', text: '验证码' }), { action: 'human' })
})

test('new mentions arriving during submission keep their place before the receipt and are answered next', async (t) => {
  let first = true
  const h = await setup(t, {
    send: (_event, echo) => {
      if (first) {
        first = false
        h.rows[id].push(direct(3, bob))
      }
      return echo()
    },
  })
  h.rows[id].push(direct(2))
  await h.tick()
  assert.equal(h.state.positions[id].unanswered.length, 1)
  await h.tick()
  await h.tick()
  assert.deepEqual(
    h.sends.map((e) => e.anchor),
    ['2', '3'],
  )
  assert.deepEqual(
    h.calls[1].history.map((l) => l.text),
    ['点名2', '点名3', '【回复群友' + digest(owner, id, alice).slice(0, 8) + '】回复'],
  )
})

const card = (n, kind = 'share', sender = alice, extra = {}) =>
  item(n, '', undefined, sender, {
    media: { kind, message: String(n), ...(kind === 'share' && { item: '987654321000' + n }), ...extra },
  })
const question = '总结一下这个视频'
const selectLast = ({ group, input }) =>
  group === 'select' ? { action: 'select', target: JSON.parse(input).at(-1).编号 } : undefined
const videoPart = (ref) => ({
  kind: 'unseenVideo',
  frames: [],
  video: {
    source: ref.kind,
    aiSummary: '平台总结提供了活塞和连杆的原理',
    stats: { 点赞: 100 },
    comments: ['观众讨论'],
  },
})

test('selected group question uses its speaker’s ordered media and writes memory against each original', async (t) => {
  const targets = []
  const h = await setup(t, {
    window: 48000,
    reply: (call) =>
      selectLast(call) ?? {
        action: 'reply',
        text: '说的是蒸汽机',
        videos: [{ index: 6, summary: '活塞带动连杆' }],
        animations: [{ index: 2, summary: '挥了两下手' }],
      },
    media: (ref, anchor, vision, target) => {
      targets.push({ anchor, related: target.related.map((x) => x.id) })
      if (ref.kind === 'share') return videoPart(ref)
      if (ref.kind === 'audio') return { kind: 'audio', frames: [], transcript: '请看看这些内容' }
      if (ref.kind === 'video')
        return { kind: 'video', frames: [Buffer.from('frame')], video: { source: 'video', times: [1] } }
      return { kind: ref.kind, animated: true, frames: [Buffer.from('a'), Buffer.from('b')] }
    },
  })
  h.rows[id].push(
    card(2, 'sticker', alice, { name: '惊喜' }),
    card(3, 'sticker'),
    card(4, 'image'),
    card(5, 'audio'),
    card(6, 'video'),
    card(7),
    card(8, 'share', bob),
    item(9, question),
  )
  await h.tick()
  assert.deepEqual(h.media, [])
  await h.tick(6000)
  assert.deepEqual(h.media, ['3', '4', '5', '6', '7'])
  assert.equal(h.calls[0].visuals, undefined)
  const response = h.calls[1]
  assert.deepEqual(
    response.visuals.map((v) => v.kind),
    ['sticker', 'sticker', 'image', 'audio', 'video', 'unseenVideo'],
  )
  assert.equal(response.visuals[0].name, '惊喜')
  assert.equal(response.visuals[1].frames.length, 2)
  assert.match(response.visuals[3].transcript, /看看/)
  assert.match(response.visuals[5].video.aiSummary, /活塞/)
  assert.doesNotMatch(JSON.stringify(h.calls), /987654321/)
  assert.ok(targets.every((c) => c.anchor === '9' && c.related.join(',') === '2,3,4,5,6,7'))
  assert.deepEqual(
    h.sends.map((e) => e.anchor),
    ['9'],
  )
  h.rows[id].push(direct(12, bob))
  await h.tick()
  const history = h.calls.at(-1).history.map((line) => line.text)
  assert.match(history[1], /挥了两下手/)
  assert.match(history[3], /请看看这些内容/)
  assert.match(history[5], /抖音 AI 总结.*活塞带动连杆/)
  assert.equal(history[6], '【分享的视频】')
  assert.equal(history[7], question)
})

test('a skipped card remains available for a recent follow-up, even after restarting with a text-only model', async (t) => {
  const h = await setup(t)
  h.rows[id].push(card(2))
  await h.tick()
  await h.tick(6000)
  assert.deepEqual(h.media, [])
  assert.equal(h.state.positions[id].unanswered, undefined)
  assert.doesNotMatch(JSON.stringify(h.saved.positions), /987654321/)
  const checks = []
  const restarted = await setup(t, {
    state: schema.parse(h.saved),
    memory: h.memory,
    rows: h.rows,
    reply: selectLast,
    checkVision: async () => {
      throw new MediaFailure('仅文字')
    },
    media: (ref, anchor, vision) => {
      checks.push([ref.message, anchor, vision])
      return videoPart(ref)
    },
  })
  h.rows[id].push(card(3, 'share', bob), item(4, question, 'me'), direct(5, bob))
  await restarted.tick(11000)
  assert.deepEqual(checks, [['2', '4', false]])
  await restarted.tick()
  assert.deepEqual(checks, [
    ['2', '4', false],
    ['3', '5', false],
  ])
  assert.equal(restarted.calls[0].group, 'direct')
  assert.match(restarted.calls[0].visuals[0].video.aiSummary, /活塞/)
  assert.equal(restarted.state.positions[id].unanswered, undefined)
  await restarted.tick(10000)
  assert.deepEqual(
    restarted.sends.map((s) => s.anchor),
    ['4', '5'],
  )
})

test('group media after a skip needs a recent, same-person follow-up with no intervening topic or explicit quote', async (t) => {
  for (const mode of [
    'old',
    'other',
    'intervening',
    'unavailable',
    'unrelated',
    'withdrawn',
    'changed',
    'initial',
  ]) {
    const h = await setup(t)
    h.rows[id].push(card(2))
    if (mode === 'initial') {
      await h.engine.friend(id, 'remove')
      await h.engine.addGroups([id], h.state.revision)
    }
    await h.tick()
    await h.tick(6000)
    if (mode === 'intervening') h.rows[id].push(item(3, '改天聊', 'other'))
    if (mode === 'withdrawn') h.rows[id][1].ignored = true
    if (mode === 'changed') h.rows[id][1].media.item = '33333333'
    h.rows[id].push(
      item(
        4,
        mode === 'unrelated' ? '周末一起吃饭吗' : question,
        'me',
        mode === 'other' ? bob : alice,
        mode === 'unavailable' ? { quote: 'unavailable' } : {},
      ),
    )
    await h.tick(mode === 'old' ? 65000 : 2000)
    assert.deepEqual(h.media, [], mode)
    assert.equal(h.sends.at(-1)?.anchor, '4', mode)
  }
})

test('a single catch-up snapshot keeps a new mention separate from older media', async (t) => {
  const h = await setup(t, { media: videoPart })
  const time = Date.now()
  h.rows[id].push(
    { ...card(2), time: time - 90000 },
    { ...card(3), time: time - 40000 },
    item(4, question, 'me', alice, { time }),
  )
  await h.tick()
  assert.deepEqual(h.media, ['3'])
  assert.deepEqual(
    h.sends.map((s) => s.anchor),
    ['4'],
  )
  assert.deepEqual(h.state.positions[id].unanswered, [digest(owner, id, '2')])
})

test('a timely question stays linked while the player takes over a minute to load', async (t) => {
  const wait = Promise.withResolvers()
  const h = await setup(t, { media: () => wait.promise })
  const time = Date.now()
  h.rows[id].push({ ...card(2), time })
  await h.tick()
  await h.tick(6000)
  h.rows[id].push(item(3, question, 'me', alice, { time: time + 7000 }))
  await h.tick(1000)
  await h.tick(65000)
  assert.deepEqual(h.sends, [])
  wait.resolve(videoPart(card(2).media))
  await h.tick()
  assert.deepEqual(h.media, ['2'])
  assert.match(h.calls.at(-1).visuals[0].video.aiSummary, /活塞/)
  assert.deepEqual(
    h.sends.map((s) => s.anchor),
    ['3'],
  )
})

test('selecting the first of several cards keeps the same speaker’s whole burst in order', async (t) => {
  const h = await setup(t, {
    reply: ({ group }) => (group === 'select' ? { action: 'select', target: 1 } : undefined),
    media: videoPart,
  })
  h.rows[id].push(card(2), card(3, 'share', bob), card(4))
  await h.tick()
  await h.tick(6000)
  assert.deepEqual(h.media, ['2', '4'])
  assert.deepEqual(
    h.sends.map((s) => s.anchor),
    ['2'],
  )
  assert.equal(h.state.positions[id].unanswered, undefined)
})

test('a self-quoted video can be selected, a mention uses its exact quote, peer replies remain context', async (t) => {
  for (const mention of [undefined, 'me']) {
    const h = await setup(t, { reply: selectLast, media: videoPart })
    const quoted = {
      quote: { side: 'in', sender: alice, original: '2' },
      media: { ...card(2).media, message: '5', quoted: '2' },
    }
    h.rows[id].push(
      card(2),
      card(3, 'share', bob),
      card(4),
      item(5, question, mention, alice, quoted),
      item(6, '群友互相回复', undefined, bob, { quote: quoted.quote }),
    )
    await h.tick()
    if (!mention) await h.tick(6000)
    assert.deepEqual(h.media, ['5'])
    assert.equal(h.calls.at(-1).group, mention ? 'direct' : 'participate')
    assert.equal(h.calls.at(-1).visuals[0].video.quoted, true)
    assert.match(h.calls.at(-1).input, /引用群友.*分享的视频/)
    assert.deepEqual(
      h.sends.map((e) => e.anchor),
      ['5'],
    )
    if (mention)
      assert.deepEqual(h.state.positions[id].unanswered, [digest(owner, id, '3'), digest(owner, id, '4')])
  }
})

test('a follow-up during optional selection supersedes the lone media, with no duplicate reply', async (t) => {
  const wait = Promise.withResolvers()
  const h = await setup(t, {
    reply: (c) => (c.group === 'select' && JSON.parse(c.input).length === 1 ? wait.promise : selectLast(c)),
    media: videoPart,
  })
  h.rows[id].push(card(2))
  await h.tick()
  await h.tick(6000)
  h.rows[id].push(item(3, question))
  await h.tick()
  assert.equal(h.calls[0].signal.aborted, true)
  wait.resolve({ action: 'select', target: 1 })
  await h.tick(6000)
  assert.deepEqual(h.media, ['2'])
  assert.deepEqual(
    h.sends.map((s) => s.anchor),
    ['3'],
  )
})

test('a changed media binding triggers automatic recheck without losing the mention or using another sender', async (t) => {
  const h = await setup(t, {
    media: () => {
      throw new MediaChanged()
    },
  })
  h.rows[id].push(card(2), card(3, 'share', bob), item(4, question, 'me'))
  await h.tick()
  assert.deepEqual(h.media, ['2'])
  assert.equal(h.sends.length, 0)
  assert.deepEqual(h.engine.view().retrying, [id])
  h.rows[id][1].ignored = true
  await h.tick(5000)
  assert.deepEqual(h.media, ['2'])
  assert.deepEqual(
    h.sends.map((s) => s.anchor),
    ['4'],
  )
  assert.equal(h.state.autoReply, true)
})
