import { summaryRequest, SummaryFailure } from "./compaction.js";
import {
  isClip,
  MediaFailure,
  mediaFeedback,
  mediaRecord,
  unavailable,
  withoutFrames
} from "./media.js";
import {
  ContextOverflow,
  estimateTokens,
  replyRequest
} from "./model.js";
import { Notice } from "./state.js";
class ReplyFailure extends Notice {
  constructor() {
    super("\u672C\u8F6E\u6A21\u578B\u8C03\u7528\u5931\u8D25");
  }
}
function overhead({ system, data }) {
  return estimateTokens(system) + estimateTokens(JSON.stringify(data)) + 64;
}
function evenly(items, count) {
  if (items.length <= count) return items;
  if (count === 1) return [items[Math.floor(items.length / 2)]];
  return Array.from({ length: count }, (_, i) => items[Math.round(i * (items.length - 1) / (count - 1))]);
}
function fitFrames(parts, limit) {
  const counts = parts.map(() => 0);
  limit = Math.min(20, limit);
  const rounds = Math.max(0, ...parts.map((p) => p.frames.length));
  for (let round = 0; round < rounds && limit > 0; round++) {
    for (const [i, part] of parts.entries()) {
      if (part.frames.length <= round) continue;
      counts[i] = round + 1;
      if (!--limit) break;
    }
  }
  return parts.map((part, i) => {
    const count = counts[i];
    if (!count) return part.frames.length ? withoutFrames(part) : part;
    if (count === part.frames.length) return part;
    if (part.kind === "image" || part.kind === "sticker") {
      const frames = evenly(part.frames, count);
      if (count === 2 && frames[0].equals(frames[1]))
        frames[1] = part.frames.find((frame) => !frame.equals(frames[0])) ?? frames[1];
      return { ...part, frames };
    }
    if (part.kind !== "video") return part;
    return {
      ...part,
      frames: evenly(part.frames, count),
      video: { ...part.video, times: part.video.times && evenly(part.video.times, count) }
    };
  });
}
function fitVideoText(parts, fits) {
  const trim = (fn) => {
    parts = parts.map((p) => isClip(p) ? { ...p, video: fn(p.video) } : p);
  };
  for (const count of [5, 2, 0]) {
    if (fits(parts)) return parts;
    trim((v) => ({
      ...v,
      comments: count ? v.comments?.slice(0, count) : void 0,
      danmaku: count && v.danmaku ? evenly(v.danmaku, count * 2) : void 0
    }));
  }
  for (const count of [12, 5, 2, 0]) {
    if (fits(parts)) return parts;
    trim((v) => ({ ...v, subtitles: count && v.subtitles ? evenly(v.subtitles, count) : void 0 }));
  }
  for (const length of [120, 48, 0]) {
    if (fits(parts)) return parts;
    trim((v) => ({ ...v, caption: v.caption?.slice(0, length) || void 0 }));
  }
  for (const length of [600, 240, 96, 0]) {
    if (fits(parts)) return parts;
    trim((v) => ({ ...v, aiSummary: v.aiSummary?.slice(0, length) || void 0 }));
  }
  if (!fits(parts)) trim((v) => ({ ...v, stats: void 0 }));
  return parts;
}
async function replyWithMemory(models, memory, account, id, batch, settings, signal, usage) {
  const { firstKey, mode } = batch;
  let { input } = batch;
  let visuals = batch.visuals;
  const capacity = await models.contextWindow(settings, signal);
  signal.throwIfAborted();
  const window = capacity && Number.isSafeInteger(capacity) && capacity > 0 ? capacity : 8192;
  const maxTokens = Math.min(2048, Math.floor(window / 4));
  let budget = Math.floor(window * 0.88) - maxTokens;
  let firstCandidate = 1;
  if (mode === "select" && batch.candidates) {
    const candidates = batch.candidates;
    const room = Math.floor(
      (budget - overhead(replyRequest(settings, [], "", void 0, void 0, mode))) * 0.55
    );
    const shown = [];
    for (const length of [240, 80, 32]) {
      shown.length = 0;
      let available = room;
      for (let i = candidates.length - 1; i >= 0; i--) {
        const line = candidates[i];
        const preview = { \u7F16\u53F7: i + 1, \u53D1\u8A00\u4EBA: line.who, \u5185\u5BB9: line.text.slice(0, length) };
        available -= estimateTokens(JSON.stringify(JSON.stringify(preview))) + 1;
        if (available < 0) break;
        shown.push(preview);
      }
      if (shown.length === candidates.length) break;
    }
    if (!shown.length) throw new ContextOverflow();
    firstCandidate = shown.at(-1).\u7F16\u53F7;
    input = JSON.stringify(shown.reverse());
  }
  const cursor = memory.start(account, id, firstKey, !!mode);
  let historyRoom = Math.min(
    Math.floor(budget / 5),
    512 + (cursor.summary ? estimateTokens(cursor.summary) : 0)
  );
  if (visuals?.some((v) => v.frames.length) && !cursor.summary) {
    const history = memory.range(account, id, cursor.through, cursor.before, historyRoom);
    if (!history.more) historyRoom = history.tokens;
  }
  const fits = (parts, frames) => overhead(
    replyRequest(
      settings,
      [],
      input,
      void 0,
      fitFrames(parts, frames),
      mode,
      batch.mentionCandidates,
      batch.selfUid
    )
  ) + frames * 900 <= budget - historyRoom;
  const frameLimit = (parts, target) => {
    const hostLimit = models.maxImageCount?.();
    let count = Math.min(
      20,
      target,
      Number.isSafeInteger(hostLimit) && hostLimit > 0 ? hostLimit : 20,
      Math.floor(budget / 900)
    );
    while (count > 0 && !fits(parts, count)) count--;
    return count;
  };
  if (visuals?.some(isClip)) {
    const target = visuals.reduce((n, v) => n + Math.min(v.frames.length, 2), 0);
    const reserve = frameLimit(
      fitVideoText(visuals, () => false),
      target
    );
    visuals = fitVideoText(visuals, (parts) => fits(parts, reserve));
  }
  if (visuals?.some((part) => part.kind === "audio" && part.transcript)) {
    visuals = visuals.slice();
    for (const [i, part] of visuals.entries()) {
      if (part.kind !== "audio" || !part.transcript) continue;
      if (overhead(replyRequest(settings, [], input, void 0, visuals, mode, batch.mentionCandidates, batch.selfUid)) <= budget) break;
      visuals[i] = { ...part, transcript: void 0 };
    }
  }
  if (visuals?.some((v) => v.frames.length)) {
    const total = visuals.reduce((n, v) => n + v.frames.length, 0);
    visuals = fitFrames(visuals, frameLimit(visuals, total));
  }
  const imageBudget = visuals?.reduce((total, v) => total + 900 * v.frames.length, 0) ?? 0;
  const replyBase = (summary) => overhead(replyRequest(settings, [], input, summary, visuals, mode, batch.mentionCandidates, batch.selfUid)) + imageBudget;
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
    const summaryBase = overhead(summaryRequest([], summary, !!mode));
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
          {
            summary,
            maxTokens,
            visuals,
            ...mode && { group: mode },
            ...batch.mentionCandidates?.length && { mentionCandidates: batch.mentionCandidates },
            ...batch.selfUid && { selfUid: batch.selfUid }
          }
        );
        if (result.action === "select" && result.target < firstCandidate) return { action: "skip" };
        if (result.action === "skip" && visuals?.some(unavailable)) {
          const text = mediaFeedback(visuals);
          if (text) return { action: "reply", text };
        }
        if (result.action === "reply" && visuals?.length) {
          const records = visuals.flatMap((part, i) => {
            const note = mediaRecord(part, i + 1);
            if (!note) return [];
            const summaries = isClip(part) ? result.videos : result.animations;
            note.summary = summaries?.find((s) => s.index === note.index)?.summary;
            return [note];
          });
          if (records.length) return { ...result, records };
        }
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
      next = await models.summarize(settings, prefix, signal, usage, summary, !!mode);
    } catch (e) {
      signal.throwIfAborted();
      if (e instanceof SummaryFailure) throw e;
      throw new SummaryFailure();
    }
    signal.throwIfAborted();
    if (!next || overhead(summaryRequest([], next, !!mode)) >= summaryBase + used || replyBase(next) > budget)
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
