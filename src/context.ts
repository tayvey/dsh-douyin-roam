import { summaryRequest, SummaryFailure } from './compaction.js'
import type { ChatMemory } from './memory.js'
import {
  ContextOverflow,
  estimateTokens,
  replyRequest,
  type Decision,
  type Models,
  type Usage,
} from './model.js'
import type { Settings } from './shared.js'

function overhead({ system, data }: { system: string; data: object }) {
  return estimateTokens(system) + estimateTokens(JSON.stringify(data)) + 64
}

export async function replyWithMemory(
  models: Models,
  memory: ChatMemory,
  account: string,
  id: string,
  batch: { firstKey: string; input: string },
  settings: Settings,
  signal: AbortSignal,
  usage: Usage,
): Promise<Decision> {
  const { firstKey, input } = batch
  const capacity = await models.contextWindow(settings, signal)
  signal.throwIfAborted()
  const window = capacity && Number.isSafeInteger(capacity) && capacity > 0 ? capacity : 8192
  const maxTokens = Math.min(2048, Math.floor(window / 4))
  // Leave headroom for tokenization differences as well as the requested output.
  let budget = Math.floor(window * 0.88) - maxTokens
  const cursor = memory.start(account, id, firstKey)
  const replyBase = (summary?: string) => overhead(replyRequest(settings, [], input, summary))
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
        return await models.reply(
          settings,
          chunk.lines.map(({ line }) => line),
          input,
          signal,
          usage,
          { summary, maxTokens },
        )
      } catch (e) {
        if (!(e instanceof ContextOverflow) || retried || !chunk.tokens) throw e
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
