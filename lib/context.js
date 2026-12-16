import { summaryRequest, SummaryFailure } from "./compaction.js";
import { MediaFailure, mediaFeedback, unavailable, withoutFrames } from "./media.js";
import {
  ContextOverflow,
  estimateTokens,
  replyRequest
} from "./model.js";
import { Notice } from "./state.js";
class ReplyFailure extends Notice {
  constructor() {
    super("\u672C\u8F6E\u6A21\u578B\u8C03\u7528\u5931\u8D25\uFF0C\u5DF2\u8DF3\u8FC7\u8FD9\u6761\u56DE\u590D\u3002\u6536\u5230\u65B0\u6D88\u606F\u540E\u4F1A\u7EE7\u7EED\u5C1D\u8BD5\u3002");
  }
}
function overhead({ system, data }) {
  return estimateTokens(system) + estimateTokens(JSON.stringify(data)) + 64;
}
function fitFrames(parts, limit) {
  const counts = parts.map(() => 0);
  for (let round = 0; round < 3 && limit > 0; round++) {
    for (const [i, part] of parts.entries()) {
      if (part.frames.length <= round) continue;
      counts[i] = round + 1;
      if (!--limit) break;
    }
  }
  return parts.map((part, i) => {
    const count = counts[i];
    if (!count) return withoutFrames(part);
    if (part.kind !== "video" || count === part.frames.length) return part;
    const frames = part.frames;
    return {
      ...part,
      frames: count === 1 ? [frames[Math.floor(frames.length / 2)]] : [frames[0], frames.at(-1)]
    };
  });
}
async function replyWithMemory(models, memory, account, id, batch, settings, signal, usage) {
  const { firstKey, input } = batch;
  let visuals = batch.visuals;
  const capacity = await models.contextWindow(settings, signal);
  signal.throwIfAborted();
  const window = capacity && Number.isSafeInteger(capacity) && capacity > 0 ? capacity : 8192;
  const maxTokens = Math.min(2048, Math.floor(window / 4));
  let budget = Math.floor(window * 0.88) - maxTokens;
  const cursor = memory.start(account, id, firstKey);
  if (visuals?.some((v) => v.frames.length)) {
    const base = overhead(replyRequest(settings, [], input, void 0, visuals));
    visuals = fitFrames(visuals, Math.floor((budget - base - 512) / 900));
  }
  const imageBudget = visuals?.reduce((total, v) => total + 900 * v.frames.length, 0) ?? 0;
  const replyBase = (summary) => overhead(replyRequest(settings, [], input, summary, visuals)) + imageBudget;
  if (cursor.summary && replyBase(cursor.summary) > budget) {
    cursor.through = 0;
    cursor.summary = void 0;
  }
  let retried = false;
  while (true) {
    signal.throwIfAborted();
    const { summary, through, before } = cursor;
    const room = budget - replyBase(summary);
    if (room < 0) throw new ContextOverflow();
    const summaryBase = overhead(summaryRequest([], summary));
    const summaryRoom = budget - summaryBase - 256;
    const chunk = memory.range(account, id, through, before, Math.max(room, summaryRoom));
    if (!chunk.more && chunk.tokens <= room) {
      try {
        const result = await models.reply(
          settings,
          chunk.lines.map(({ line }) => line),
          input,
          signal,
          usage,
          { summary, maxTokens, visuals }
        );
        if (result.action === "skip" && visuals?.some(unavailable))
          return { action: "reply", text: mediaFeedback(visuals) };
        return result;
      } catch (e) {
        signal.throwIfAborted();
        if (!(e instanceof ContextOverflow)) {
          if (e instanceof MediaFailure) throw e;
          throw new ReplyFailure();
        }
        if (retried || !chunk.tokens) throw e;
        retried = true;
        budget = replyBase(summary) + Math.floor(chunk.tokens * 0.65);
        continue;
      }
    }
    let used = 0;
    const prefix = [];
    for (const item of chunk.lines) {
      if (used + item.cost > summaryRoom) break;
      used += item.cost;
      prefix.push(item.line);
      if (chunk.tokens - used <= room / 2) break;
    }
    if (!prefix.length) throw new ContextOverflow();
    let next;
    try {
      next = await models.summarize(settings, prefix, signal, usage, summary);
    } catch (e) {
      signal.throwIfAborted();
      if (e instanceof SummaryFailure) throw e;
      throw new SummaryFailure();
    }
    signal.throwIfAborted();
    if (!next || overhead(summaryRequest([], next)) >= summaryBase + used || replyBase(next) > budget)
      throw new SummaryFailure();
    cursor.through = chunk.lines[prefix.length - 1].seq;
    cursor.summary = next;
    memory.saveSummary(account, id, cursor.through, next);
  }
}
export {
  ReplyFailure,
  replyWithMemory
};
