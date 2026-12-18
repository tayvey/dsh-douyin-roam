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
import { mediaRecord } from '../lib/media.js'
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
      return {
        provider,
        id,
        name: id,
        context: capacity ? { contextWindow: capacity } : undefined,
      }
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
  return { ctx, calls, stats, models, reply }
}

test('transcripts fit the text request and earlier voice turns participate in per-friend compaction', async (t) => {
  const { calls, reply } = await setup(t)
  const memory = new ChatMemory(':memory:')
  t.after(() => memory.close())
  memory.append(owner, peer, [{ ...input('pastVoice'), text: '【语音】' }, ...history(30), input('voice')])
  memory.transcribe(owner, peer, 'pastVoice', '上回的语音')
  const transcript = '噢，我那个'.repeat(70)
  await reply(memory, 'voice', settings, [{ kind: 'audio', frames: [], transcript }])
  const current = calls.at(-1)
  assert.equal(current.data.本轮媒体[0].抖音转文字, transcript)
  assert.equal(current.opts.messages[0].content.length, 1)
  const summaries = calls.filter((c) => c.compact)
  assert.match(JSON.stringify(summaries[0].data), /语音转文字，可能有误.*上回的语音/)
  assert.match(
    summaries[0].opts.messages.find((m) => m.role === 'system').content[0].text,
    /语音转文字可能有误/,
  )
  for (const call of summaries) assert.ok(!JSON.stringify(call.data).includes(transcript))
})

test('a small text window keeps the latest transcript whole and preserves all voice positions', async (t) => {
  const { calls, reply } = await setup(t, { capacity: 4096 })
  const memory = new ChatMemory(':memory:')
  t.after(() => memory.close())
  memory.append(owner, peer, [input('small')])
  const voices = ['早'.repeat(1500), '晚'.repeat(1500), '嗯'].map((transcript) => ({
    kind: 'audio',
    frames: [],
    transcript,
  }))
  await reply(memory, 'small', settings, voices)
  const media = calls.at(-1).data.本轮媒体
  assert.equal(media.length, 3)
  assert.match(media[0], /听不到/)
  assert.equal(media[2].抖音转文字, '嗯')
  assert.equal(voices[0].transcript.length, 1500)
})

test('a late transcript cannot overwrite a different peer, existing history or a cleared conversation', () => {
  const memory = new ChatMemory(':memory:')
  const line = { ...input('original'), text: '【语音】' }
  memory.append(owner, peer, [line])
  const read = () => memory.range(owner, peer, 0, 100, 1000).lines.map((r) => r.line.text)
  memory.transcribe(owner, 'other', 'original', '不属于这里')
  memory.transcribe('other', peer, 'original', '另一个账号')
  memory.transcribe(owner, peer, 'original', '验证码')
  assert.deepEqual(read(), ['【语音】'])
  memory.transcribe(owner, peer, 'original', '嗯')
  memory.transcribe(owner, peer, 'original', '重试')
  assert.deepEqual(read(), ['【语音转文字，可能有误】嗯'])
  memory.clear(owner, peer)
  memory.transcribe(owner, peer, 'original', '迟到的转写')
  assert.deepEqual(read(), [])
  memory.close()
})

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
    video: { source: 'video', times: [0, 1, 2] },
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

const movieNote = (source, summary) => ({
  ...mediaRecord({ kind: 'video', frames: [Buffer.from('unused')], video: { source } }, 1),
  summary,
})

test('video summaries can only fill the original unsummarized message, never a quote or cleared history', () => {
  const memory = new ChatMemory(':memory:')
  memory.append(owner, peer, [
    { ...input('past'), text: '【视频】' },
    { ...input('movie'), text: '【分享的视频】' },
    { ...input('quoted'), text: '【引用好友的影片】看看' },
    { ...input('self'), text: '【视频】', who: '我' },
  ])
  memory.saveSummary(owner, peer, 1, '先前的内容')
  const read = () => memory.range(owner, peer, 0, 100, 1000).lines.map((r) => r.line.text)
  const unmodified = read()
  for (const key of ['past', 'quoted', 'self', 'movie'])
    memory.describeVisual(owner, peer, key, movieNote('video', '其他内容'))
  memory.describeVisual(owner, 'other', 'movie', movieNote('share', '另一个人'))
  memory.describeVisual('other', peer, 'movie', movieNote('share', '另一个账号'))
  assert.deepEqual(read(), unmodified)
  memory.describeVisual(owner, peer, 'movie', movieNote('share', '山顶日出'))
  memory.describeVisual(owner, peer, 'movie', movieNote('share', '重试'))
  assert.equal(read()[1], '【分享的视频，当时模型输入为1 帧视频画面，摘要可能有误】山顶日出')
  memory.clear(owner, peer)
  memory.describeVisual(owner, peer, 'movie', movieNote('share', '迟到'))
  assert.deepEqual(read(), [])
  memory.close()
})

test('a large context shares at most 20 frames across clips, matching timestamps to each attached frame', async (t) => {
  const memory = new ChatMemory(':memory:')
  t.after(() => memory.close())
  memory.append(owner, peer, [input('movie')])
  const clips = ['a', 'b', 'c'].map((prefix) => ({
    kind: 'video',
    video: { source: 'share', times: Array.from({ length: 20 }, (_, i) => i * 2) },
    frames: Array.from({ length: 20 }, (_, i) => Buffer.from(prefix + i * 2)),
  }))
  const models = {
    contextWindow: async () => 131072,
    async reply(s, context, text, signal, usage, { visuals }) {
      assert.equal(visuals.length, 3)
      for (const [i, { frames, video }] of visuals.entries()) {
        assert.equal(frames.length, [7, 7, 6][i])
        assert.equal(video.times[0], 0)
        assert.equal(video.times.at(-1), 38)
        assert.deepEqual(
          frames.map((f) => f.toString()),
          video.times.map((t) => 'abc'[i] + t),
        )
      }
      return { action: 'skip' }
    },
  }
  await replyWithMemory(
    models,
    memory,
    owner,
    peer,
    { firstKey: 'movie', input: '【分享的视频】', visuals: clips },
    settings,
    new AbortController().signal,
    () => {},
  )
  assert.equal(clips[0].frames.length, 20)
  assert.equal(clips[0].video.times.length, 20)
})

test('video frames respect DSH attachment image-count limits before the model request', async (t) => {
  const { models, reply } = await setup(t)
  const memory = new ChatMemory(':memory:')
  t.after(() => memory.close())
  memory.append(owner, peer, [input('one-frame')])
  models.maxImageCount = () => 1
  let received
  models.reply = async (_, __, ___, ____, _____, options) => {
    received = options.visuals[0]
    return { action: 'reply', text: '看到了' }
  }
  const frames = Array.from({ length: 20 }, (_, i) => Buffer.from('frame-' + i))
  const clip = {
    kind: 'video',
    frames,
    video: { source: 'share', times: Array.from({ length: 20 }, (_, i) => i * 10) },
  }
  await reply(memory, 'one-frame', settings, [clip])
  assert.equal(received.frames.length, 1)
  assert.deepEqual(received.video.times, [100])
})

test('small windows trim audience before subtitles and caption, without compacting audience into chat history', async (t) => {
  const { calls, reply } = await setup(t, { capacity: 4096 })
  const memory = new ChatMemory(':memory:')
  t.after(() => memory.close())
  memory.append(owner, peer, [{ ...input('old'), text: '【视频】' }, ...history(20), input('movie')])
  memory.describeVisual(owner, peer, 'old', movieNote('video', '一只橘猫'))
  const video = {
    source: 'share',
    caption: '飞过大海 #日出',
    comments: Array.from({ length: 10 }, () => '观众评论'.repeat(30)),
    danmaku: Array.from({ length: 20 }, (_, seconds) => ({ seconds, text: '观众弹幕'.repeat(15) })),
    subtitles: Array.from({ length: 30 }, (_, seconds) => ({ seconds, text: '独立字幕'.repeat(20) })),
  }
  await reply(memory, 'movie', settings, [{ kind: 'unseenVideo', frames: [], video }])
  assert.ok(calls[0].compact)
  assert.match(JSON.stringify(calls[0].data), /视频，当时模型输入为1 帧视频画面，摘要可能有误.*一只橘猫/)
  for (const { data } of calls.filter((c) => c.compact))
    assert.doesNotMatch(JSON.stringify(data), /观众评论|观众弹幕|飞过大海|独立字幕/)
  const part = calls.at(-1).data.本轮媒体[0]
  assert.equal(part.作品文案, video.caption)
  assert.equal(part.观众评论, undefined)
  assert.equal(part.观众弹幕, undefined)
  assert.ok(part.字幕.length < 30)
  assert.equal(part.字幕[0].seconds, 0)
  assert.equal(part.字幕.at(-1).seconds, 29)
  assert.equal(video.subtitles.length, 30)
})

test('a short history keeps motion in two frames even when the loop ends on the starting pose', async (t) => {
  const memory = new ChatMemory(':memory:')
  t.after(() => memory.close())
  memory.append(owner, peer, [input('first')])
  const animation = {
    kind: 'sticker',
    animated: true,
    frames: ['first', 'next', 'first'].map((s) => Buffer.from(s)),
  }
  let actual
  const run = (capacity) =>
    replyWithMemory(
      {
        contextWindow: async () => capacity,
        async reply(s, ctx, text, signal, usage, { visuals }) {
          actual = visuals[0].frames.map((f) => f.toString())
          return { action: 'reply', text: '好可爱' }
        },
      },
      memory,
      owner,
      peer,
      { firstKey: 'first', input: '【表情】', visuals: [animation] },
      settings,
      new AbortController().signal,
      () => {},
    )
  assert.equal((await run(5500)).records[0].sources, '2 帧画面')
  assert.deepEqual(actual, ['first', 'next'])
  assert.equal((await run(4096)).records[0].sources, '1 帧画面')
  assert.deepEqual(actual, ['next'])
  assert.equal((await run(3100)).records[0].sources, '无画面')
  assert.deepEqual(actual, [])
  assert.equal(animation.frames.length, 3)
})

test('a small window records the actual shared frame and text sources after trimming', async (t) => {
  const { ctx, calls, reply } = await setup(t, { capacity: 4096 })
  const memory = new ChatMemory(':memory:')
  t.after(() => memory.close())
  memory.append(owner, peer, [input('short')])
  const saved = []
  ctx.provide('attachments', {
    async saveImages(inputs) {
      return inputs.map(({ data, mediaType }) => {
        saved.push(data.toString())
        return {
          attachmentId: 'sha256:' + '1'.repeat(64),
          width: 32,
          height: 32,
          bytes: data.length,
          mediaType,
        }
      })
    },
  })
  const clip = {
    kind: 'video',
    frames: ['first', 'middle', 'last'].map((s) => Buffer.from(s)),
    video: {
      source: 'share',
      times: [1, 2, 3],
      caption: '海边',
      comments: Array.from({ length: 10 }, () => '观众原话'.repeat(30)),
      danmaku: Array.from({ length: 20 }, (_, seconds) => ({ seconds, text: '弹幕原话'.repeat(15) })),
    },
  }
  const result = await reply(memory, 'short', settings, [clip])
  assert.deepEqual(saved, ['middle'])
  const part = calls.at(-1).data.本轮媒体[0]
  assert.deepEqual(part.各帧秒数, [2])
  assert.equal(part.作品文案, '海边')
  assert.equal(part.观众弹幕, undefined)
  assert.equal(part.观众评论, undefined)
  assert.equal(result.records[0].sources, '1 帧视频画面、文案')
})

test('animation notes respect isolation, checkpoints and clearing, and reach DSH compaction without images', async (t) => {
  const { calls, reply } = await setup(t)
  const memory = new ChatMemory(':memory:')
  t.after(() => memory.close())
  memory.append(owner, peer, [
    { ...input('old'), text: '【表情】' },
    { ...input('other'), text: '【表情】' },
    ...history(30),
    input('now'),
  ])
  const note = {
    ...mediaRecord(
      { kind: 'sticker', animated: true, frames: [Buffer.from('private'), Buffer.from('raw')] },
      1,
    ),
    summary: '一个人躺下',
  }
  memory.describeVisual('other', peer, 'old', note)
  memory.describeVisual(owner, 'other', 'old', note)
  assert.equal(memory.range(owner, peer, 0, 10, 1000).lines[0].line.text, '【表情】')
  memory.describeVisual(owner, peer, 'old', note)
  memory.describeVisual(owner, peer, 'old', { ...note, summary: '重复摘要' })
  await reply(memory, 'now')
  const first = calls[0]
  assert.ok(first.compact)
  assert.match(first.data.后续对话[0].text, /动态表情.*2 帧.*一个人躺下/)
  assert.doesNotMatch(JSON.stringify(first.data), /private|重复摘要|Buffer/)
  assert.match(first.opts.messages.find((m) => m.role === 'system').content[0].text, /保留好友的更正/)
  memory.describeVisual(owner, peer, 'other', note)
  assert.equal(memory.range(owner, peer, 0, 10, 1000).lines[1].line.text, '【表情】')
  memory.clear(owner, peer)
  memory.describeVisual(owner, peer, 'old', note)
  assert.deepEqual(memory.range(owner, peer, 0, 10, 1000).lines, [])
})
