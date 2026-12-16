import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { Context } from '@deepseek-ai/cordis'
import { mountAgentLoopTestDependencies } from '@deepseek-ai/dsh-agent-loop-testkit'
import { LlmAdapter } from '@deepseek-ai/dsh-llm'
import TokenMeter from '@deepseek-ai/dsh-token-meter'
import BasicCompaction from '@deepseek-ai/dsh-compaction-basic'
import { replyWithMemory } from '../lib/context.js'
import { SummaryFailure } from '../lib/compaction.js'
import { ChatMemory } from '../lib/memory.js'
import { DshModels } from '../lib/model.js'
import { defaults } from '../lib/shared.js'

const settings = { ...defaults, workspace: 'work', provider: 'offline', model: 'chat' }
const owner = 'private-owner'
const peer = 'private-peer'
const history = (size, key = 'past') =>
  Array.from({ length: size }, (_, index) => ({
    key: key + index,
    who: ['好友', '我', '本账号手动发送'][index % 3],
    text: key + index + ' 说好了周日去爬山。'.repeat(26),
  }))
const input = (key) => ({ key, who: '好友', text: '本轮来信' + key })

async function setup(t, { compaction = true, capacity = 8192, output, overflow } = {}) {
  const calls = []
  const ctx = new Context()
  t.after(() => ctx.fiber.dispose())
  await mountAgentLoopTestDependencies(ctx)
  ctx.provide('workspaceRegistry', { list: () => [{ id: 'work' }] })
  let checkpoints = 0
  class Offline extends LlmAdapter {
    async listModels(provider) {
      return ['chat', 'summary'].map((id) => ({ provider, id, name: id }))
    }
    async resolveModel(provider, id) {
      return { provider, id, name: id, context: capacity ? { contextWindow: capacity } : undefined }
    }
    async *stream(opts) {
      const compact = opts.purpose === 'compaction'
      const user = opts.messages.find((m) => m.role === 'user')
      calls.push({ opts, data: JSON.parse(user.content[0].text), compact })
      if (overflow && calls.length === 1) {
        yield {
          type: 'finish',
          reason: { kind: 'error', failure: { code: 'CONTEXT_WINDOW_EXCEEDED', message: 'oversize' } },
        }
        return
      }
      const text = compact ? (output ?? '周日爬山的约定' + ++checkpoints) : '{"action":"reply","text":"好的"}'
      yield { type: 'block-start', index: 0, blockType: 'text' }
      yield { type: 'text-delta', index: 0, text }
      yield { type: 'block-end', index: 0, block: { type: 'text', text } }
      yield { type: 'usage', usage: { inputTokens: 10, outputTokens: 5, totalTokens: 15 } }
      yield { type: 'finish', reason: { kind: 'stop' } }
    }
  }
  ctx.llm.registerAdapter(['offline'], new Offline())
  if (compaction) {
    await ctx.plugin(TokenMeter)
    await ctx.plugin(BasicCompaction, {
      maxTokens: 1024,
      headroomTokens: 1024,
      summarizationProvider: 'offline',
      summarizationModel: 'summary',
    })
  }
  const stats = { calls: 0, tokens: 0 }
  const models = new DshModels(ctx)
  const reply = (memory, key, s = settings, visuals) =>
    replyWithMemory(
      models,
      memory,
      owner,
      peer,
      { firstKey: key, input: input(key).text, visuals },
      s,
      new AbortController().signal,
      (metric, n) => (stats[metric] += n),
    )
  return { ctx, calls, stats, reply }
}

test('multiple clips share a limited context window and only the live reply receives images', async (t) => {
  const { ctx, calls, reply } = await setup(t)
  const memory = new ChatMemory(':memory:')
  t.after(() => memory.close())
  const saved = []
  ctx.provide('attachments', {
    async saveImages(inputs) {
      return inputs.map(({ data, mediaType }, i) => {
        saved.push(data.toString())
        return {
          attachmentId: 'sha256:' + String(i).repeat(64),
          width: 32,
          height: 32,
          bytes: data.length,
          mediaType,
        }
      })
    },
  })
  const visuals = ['first', 'second'].map((key) => ({
    kind: 'video',
    frames: [0, 1, 2].map((i) => Buffer.from(key + i)),
  }))
  memory.append(owner, peer, [...history(22), input('movie')])
  await reply(memory, 'movie', settings, visuals)
  assert.ok(calls.some((c) => c.compact))
  for (const c of calls.filter((c) => c.compact)) {
    assert.equal(c.data.本轮媒体, undefined)
    assert.doesNotMatch(JSON.stringify(c.opts.messages), /attachmentId|视频按时间/)
  }
  assert.ok(saved.length >= 2 && saved.length < 6)
  assert.ok(saved[0].startsWith('first') && saved.at(-1).startsWith('second'))
  const answer = calls.at(-1)
  assert.equal(answer.opts.messages[0].content.length, saved.length + 1)
  assert.equal(answer.data.本轮媒体.length, 2)
  assert.equal(visuals[0].frames.length, 3)
  memory.append(owner, peer, [input('again')])
  await reply(memory, 'again')
  assert.equal(calls.at(-1).opts.messages[0].content.length, 1)
  assert.equal(calls.at(-1).data.本轮媒体, undefined)
})

test('DSH compacts only the older prefix, carries checkpoints across restarts and never publishes the chat', async (t) => {
  const { ctx, calls, stats, reply } = await setup(t)
  let published = 0
  ctx.on('session/created', () => published++)
  const dir = await mkdtemp(join(tmpdir(), 'roam-checkpoint-'))
  const path = join(dir, 'test.sqlite')
  let memory = new ChatMemory(path)
  t.after(async () => {
    memory.close()
    await rm(dir, { recursive: true, force: true })
  })
  const previous = history(52)
  memory.append(owner, peer, [...previous, input('one')])
  memory.append(owner, 'someone-else', [{ ...input('private-one'), text: '另一个好友' }])
  memory.append('owner-2', peer, [{ ...input('private-two'), text: '另一个账号' }])
  assert.deepEqual(await reply(memory, 'one'), { action: 'reply', text: '好的' })
  const compactions = calls.slice(0, -1)
  assert.ok(compactions.length >= 2)
  for (const [i, call] of compactions.entries()) {
    assert.equal(call.compact, true)
    assert.equal(call.opts.model, 'summary')
    assert.equal(call.data.已有摘要, i ? '周日爬山的约定' + i : undefined)
    assert.match(call.opts.messages.at(-1).content[0].text, /CONTEXT CHECKPOINT COMPACTION/)
    assert.deepEqual(call.opts.tools ?? [], [])
  }
  const last = calls.at(-1)
  assert.equal(last.opts.model, 'chat')
  assert.equal(last.data.早期对话摘要, '周日爬山的约定' + compactions.length)
  assert.equal(last.data.最新来信, input('one').text)
  assert.ok(last.data.本次会话.length > 0)
  assert.deepEqual(
    [...compactions.flatMap(({ data }) => data.后续对话), ...last.data.本次会话],
    previous.map(({ who, text }) => ({ who, text })),
  )
  assert.doesNotMatch(
    JSON.stringify(calls.map(({ opts }) => opts.messages)),
    /private-owner|private-peer|另一个好友|另一个账号|"seq"/,
  )
  assert.equal(stats.calls, calls.length)
  assert.equal(stats.tokens, calls.length * 15)
  assert.equal(ctx.sessions.list().length, 0)
  assert.equal(published, 0)
  memory.close()

  memory = new ChatMemory(path)
  const count = calls.length
  memory.append(owner, peer, [input('two')])
  await reply(memory, 'two')
  assert.equal(calls.length, count + 1)
  assert.equal(calls.at(-1).data.早期对话摘要, last.data.早期对话摘要)
  assert.deepEqual(
    calls.at(-1).data.本次会话.map((line) => line.text),
    [...last.data.本次会话.map((line) => line.text), input('one').text],
  )
  assert.equal(
    memory.range(owner, peer, 0, Number.MAX_SAFE_INTEGER, Infinity).lines.length,
    previous.length + 2,
  )
  assert.equal(memory.start(owner, 'someone-else', 'private-one').summary, undefined)
  assert.equal(memory.start('owner-2', peer, 'private-two').summary, undefined)
  memory.clear(owner, peer)
  memory.append(owner, peer, [input('after')])
  await reply(memory, 'after')
  assert.deepEqual(calls.at(-1).data.本次会话, [])
  assert.equal(calls.at(-1).data.早期对话摘要, undefined)
  memory.close()
  assert.doesNotMatch((await readFile(path)).toString(), /周日爬山的约定|说好了周日去爬山/)
})

test('a missing context window still allows complete short history, then DSH compaction at the fallback budget', async (t) => {
  const { calls, reply } = await setup(t, { capacity: null })
  const memory = new ChatMemory(':memory:')
  t.after(() => memory.close())
  memory.append(owner, peer, [...history(60).map((line, i) => ({ ...line, text: '原话' + i })), input('short')])
  await reply(memory, 'short')
  assert.equal(calls.length, 1)
  assert.equal(calls[0].data.本次会话.length, 60)
  memory.append(owner, peer, [...history(16, 'long'), input('longer')])
  await reply(memory, 'longer')
  assert.ok(calls.some((c) => c.compact))
  assert.ok(calls.at(-1).data.早期对话摘要)
})

test('the selected capacity controls compaction, and provider-reported overflow replans once through DSH', async (t) => {
  const { calls, reply } = await setup(t, { capacity: 32768, overflow: true })
  const memory = new ChatMemory(':memory:')
  t.after(() => memory.close())
  memory.append(owner, peer, [...history(25), input('overflow')])
  await reply(memory, 'overflow')
  assert.equal(calls[0].data.本次会话.length, 25)
  assert.equal(calls[1].compact, true)
  assert.equal(calls.filter((c) => !c.compact).length, 2)
  assert.ok(calls.at(-1).data.早期对话摘要)
})

for (const [name, options] of [
  ['missing DSH compaction service', { compaction: false }],
  ['unsafe summary', { output: '验证码 123456' }],
]) {
  test(name + ' cannot replace the prior checkpoint or produce a reply', async (t) => {
    const { calls, reply } = await setup(t, options)
    const memory = new ChatMemory(':memory:')
    t.after(() => memory.close())
    memory.append(owner, peer, [...history(20), input('new')])
    memory.saveSummary(owner, peer, 1, '早期事实')
    await assert.rejects(reply(memory, 'new'), SummaryFailure)
    assert.equal(memory.start(owner, peer, 'new').summary, '早期事实')
    assert.deepEqual(
      calls.map((c) => c.compact),
      options.compaction === false ? [] : [true],
    )
    memory.clear(owner)
    memory.append(owner, peer, [input('check')])
    assert.equal(memory.start(owner, peer, 'check').summary, undefined)
  })
}

test('switching to a smaller context window rebuilds an oversized checkpoint from the original messages', async (t) => {
  const { calls, reply } = await setup(t, { capacity: 4096 })
  const memory = new ChatMemory(':memory:')
  t.after(() => memory.close())
  const original = history(22)
  memory.append(owner, peer, [...original, input('smaller')])
  memory.saveSummary(owner, peer, 10, '上个模型的超长摘要'.repeat(210))
  await reply(memory, 'smaller')
  assert.equal(calls[0].compact, true)
  assert.equal(calls[0].data.已有摘要, undefined)
  assert.equal(calls[0].data.后续对话[0].text, original[0].text)
  assert.equal(calls.at(-1).data.本次会话.at(-1).text, original.at(-1).text)
  assert.equal(memory.start(owner, peer, 'smaller').summary, calls.at(-1).data.早期对话摘要)
})
