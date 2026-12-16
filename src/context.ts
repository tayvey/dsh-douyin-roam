import { summaryRequest, SummaryFailure } from './compaction.js'
import type { ChatMemory } from './memory.js'
import { MediaFailure, mediaFeedback, unavailable, withoutFrames, type MediaPart } from './media.js'
import {
  ContextOverflow,
  estimateTokens,
  replyRequest,
  type Decision,
  type Models,
  type Usage,
} from './model.js'
import type { Settings } from './shared.js'
import { Notice } from './state.js'

export class ReplyFailure extends Notice {
  constructor() {
    super('本轮模型调用失败，已跳过这条回复。收到新消息后会继续尝试。')
  }
}

function overhead({ system, data }: { system: string; data: object }) {
  return estimateTokens(system) + estimateTokens(JSON.stringify(data)) + 64
}

// Keep one view per item before spending a small context window on extra video frames.
function fitFrames(parts: MediaPart[], limit: number) {
  const counts = parts.map(() => 0)
  for (let round = 0; round < 3 && limit > 0; round++) {
    for (const [i, part] of parts.entries()) {
      if (part.frames.length <= round) continue
      counts[i] = round + 1
      if (!--limit) break
    }
  }
  return parts.map((part, i) => {
    const count = counts[i]!
    if (!count) return withoutFrames(part)
    if (part.kind !== 'video' || count === part.frames.length) return part
    const frames = part.frames
    return {
      ...part,
      frames: count === 1 ? [frames[Math.floor(frames.length / 2)]!] : [frames[0]!, frames.at(-1)!],
    }
  })
}

export async function replyWithMemory(
  models: Models,
  memory: ChatMemory,
  account: string,
  id: string,
  batch: { firstKey: string; input: string; visuals?: MediaPart[] },
  settings: Settings,
  signal: AbortSignal,
  usage: Usage,
): Promise<Decision> {
  const { firstKey, input } = batch
  let visuals = batch.visuals
  const capacity = await models.contextWindow(settings, signal)
  signal.throwIfAborted()
  const window = capacity && Number.isSafeInteger(capacity) && capacity > 0 ? capacity : 8192
  const maxTokens = Math.min(2048, Math.floor(window / 4))
  // Leave headroom for tokenization differences as well as the requested output.
  let budget = Math.floor(window * 0.88) - maxTokens
  const cursor = memory.start(account, id, firstKey)
  if (visuals?.some((v) => v.frames.length)) {
    const base = overhead(replyRequest(settings, [], input, undefined, visuals))
    visuals = fitFrames(visuals, Math.floor((budget - base - 512) / 900))
  }
  const imageBudget = visuals?.reduce((total, v) => total + 900 * v.frames.length, 0) ?? 0
  const replyBase = (summary?: string) =>
    overhead(replyRequest(settings, [], input, summary, visuals)) + imageBudget
  // A checkpoint from a much larger model may not fit. Rebuild from the retained
  // originals instead of losing those turns or permanently blocking this friend.
  if (cursor.summary && replyBase(cursor.summary) > budget) {
    cursor.through = 0
    cursor.summary = undefined
  }
  let retried = false
  while (true) {
    signal.throwIfAborted()
    const { summary, through, before } = cursor
    const room = budget - replyBase(summary)
    if (room < 0) throw new ContextOverflow()
    // DSH appends its own checkpoint instruction to the selected conversation.
    const summaryBase = overhead(summaryRequest([], summary))
    const summaryRoom = budget - summaryBase - 256
    const chunk = memory.range(account, id, through, before, Math.max(room, summaryRoom))
    if (!chunk.more && chunk.tokens <= room) {
      try {
        const result = await models.reply(
          settings,
          chunk.lines.map(({ line }) => line),
          input,
          signal,
          usage,
          { summary, maxTokens, visuals },
        )
        if (result.action === 'skip' && visuals?.some(unavailable))
          return { action: 'reply', text: mediaFeedback(visuals) }
        return result
      } catch (e) {
        signal.throwIfAborted()
        if (!(e instanceof ContextOverflow)) {
          if (e instanceof MediaFailure) throw e
          throw new ReplyFailure()
        }
        if (retried || !chunk.tokens) throw e
        // The provider rejected the estimate. Replan once from the last saved summary.
        retried = true
        budget = replyBase(summary) + Math.floor(chunk.tokens * 0.65)
        continue
      }
    }

    // Fold an old prefix into the previous summary, keeping roughly half the
    // available history verbatim. A large backlog advances one chunk at a time.
    let used = 0
    const prefix = []
    for (const item of chunk.lines) {
      if (used + item.cost > summaryRoom) break
      used += item.cost
      prefix.push(item.line)
      if (chunk.tokens - used <= room / 2) break
    }
    if (!prefix.length) throw new ContextOverflow()
    let next: string
    try {
      next = await models.summarize(settings, prefix, signal, usage, summary)
    } catch (e) {
      signal.throwIfAborted()
      if (e instanceof SummaryFailure) throw e
      throw new SummaryFailure()
    }
    signal.throwIfAborted()
    if (!next || overhead(summaryRequest([], next)) >= summaryBase + used || replyBase(next) > budget)
      throw new SummaryFailure()
    cursor.through = chunk.lines[prefix.length - 1]!.seq
    cursor.summary = next
    memory.saveSummary(account, id, cursor.through, next)
  }
}
