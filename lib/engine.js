import {
  AccountUnavailable,
  groupSignature,
  DraftPresent,
  FriendUnavailable,
  LoginRequired,
  possibleOutgoing,
  quoteKey,
  replyText,
  SendSkipped,
  SendUnconfirmed
} from "./browser.js";
import { cleanBrowserChoice, resolveBrowser } from "./browser-choice.js";
import { ReplyFailure, replyWithMemory } from "./context.js";
import { SummaryFailure } from "./compaction.js";
import { AwaitingReceipt, ChatLoading } from "./im.js";
import {
  isClip,
  MediaChanged,
  MediaFailure,
  mediaFeedback,
  mediaLabels,
  describeMedia,
  withoutFrames
} from "./media.js";
import { videoInfo } from "./video.js";
import { ChatMemory } from "./memory.js";
import {
  ContextOverflow,
  restrictedAction,
  sensitive
} from "./model.js";
import { RunLogStore } from "./runlog.js";
import { day, digest, freshStats, initial, Notice, reason } from "./state.js";
import {
  assistantLabel,
  isGroup,
  firstReplyPrefix,
  formatReply,
  needsLogin,
  sameBrowser,
  states,
  feedWindow,
  feedShareChoices,
  validFeedSchedules
} from "./shared.js";
const minute = 6e4;
const statsBucketMs = 5 * minute;
const restoreGrace = 6e3;
const receiptGrace = 15e3;
const retryDelay = (attempt) => [5e3, 15e3, 6e4][attempt] ?? 18e4;
const scheduleLateness = 5 * minute;
const scheduleReceiptWindow = 2 * minute;
const feedMemoryId = "__douyin_roam_feed__";
const optOut = /别再?自动回|不要自动回|停止自动回|别回了|别再发了|别用AI回/i;
function feedErrorDetails(error) {
  if (!(error instanceof Error)) return { errorType: typeof error };
  const message = error.message.replace(/https?:\/\/[^\s)\]}>,]+/gi, "[\u94FE\u63A5]").replace(/[A-Za-z]:\\[^\s]+/g, "[\u672C\u673A\u8DEF\u5F84]").slice(0, 240);
  return { errorType: error.name.slice(0, 80), error: message };
}
function incoming(row, member) {
  const { text, quote, media } = row;
  const label = media?.kind === "sticker" && media.name ? "\u8868\u60C5\u300C" + media.name + "\u300D" : media && mediaLabels[media.kind];
  if (!quote) return label ? "\u3010" + label + "\u3011" : text;
  if (quote === "unavailable") return "\u3010\u5F15\u7528\u5185\u5BB9\u4E0D\u53EF\u89C1\u3011" + text;
  const author = quote.side === "in" ? member && quote.sender ? member(quote.sender) : "\u597D\u53CB" : "\u672C\u8D26\u53F7";
  if (media) return "\u3010\u5F15\u7528" + author + (media.kind === "share" ? "" : "\u7684") + label + "\u3011" + text;
  if (!quote.text || sensitive(quote.text) || quote.text.length > 1500) return "\u3010\u5F15\u7528\u5185\u5BB9\u4E0D\u53EF\u89C1\u3011" + text;
  const combined = "\u3010\u5F15\u7528" + author + "\u7684\u6587\u5B57\u3011" + JSON.stringify(quote.text) + (member ? "\n\u3010\u7FA4\u5185\u65B0\u6D88\u606F\u3011" : "\n\u3010\u597D\u53CB\u65B0\u6D88\u606F\u3011") + text;
  return combined.length <= 3e3 ? combined : "\u3010\u5F15\u7528\u5185\u5BB9\u8FC7\u957F\u3011" + text;
}
function memberLabel(account, id, uid) {
  return `\u7FA4\u53CB${digest(account, id, uid).slice(0, 8)}`;
}
function sentText(account, id, body, sender, mentions = []) {
  const targets = [...new Set(mentions)].filter((uid) => /^[1-9]\d{0,19}$/.test(uid) && uid !== sender);
  const reply = sender ? "\u3010\u56DE\u590D" + memberLabel(account, id, sender) + "\u3011" : "";
  const mentioned = targets.length ? "\u3010@" + targets.map((uid) => memberLabel(account, id, uid)).join("\u3001") + "\u3011" : "";
  return reply + mentioned + body;
}
function matchesPendingReply(account, id, sent, pending) {
  const mentions = pending.mentions ?? [];
  const actualMentions = sent.group?.mentionedUsers;
  if (mentions.length && (!isGroup(id) || actualMentions === void 0 || mentions.some((uid) => !actualMentions.includes(uid))))
    return false;
  if (digest(account, id, sent.text) === pending.reply || digest(account, id, replyText(sent.text)) === pending.reply)
    return true;
  if (!isGroup(id) || !mentions.length || sent.group?.mentionedUsers === void 0) return false;
  const value = replyText(sent.text);
  const cuts = [0];
  for (const match of value.matchAll(/\s+/g)) cuts.push((match.index ?? 0) + match[0].length);
  for (const cut of cuts) {
    const prefix = value.slice(0, cut);
    if ((prefix.match(/@/g)?.length ?? 0) < mentions.length) continue;
    if (digest(account, id, replyText(value.slice(cut))) === pending.reply) return true;
  }
  return false;
}
function groupLine(account, id, row, key) {
  const member = (uid) => memberLabel(account, id, uid);
  const group = row.group;
  const { sender, mention } = group;
  const time = row.time ? new Date(row.time).toISOString().slice(5, 19).replace("T", " ") + " UTC" : "";
  const who = row.side === "out" ? "\u672C\u8D26\u53F7\u624B\u52A8\u53D1\u9001" : `${member(sender)}${time ? " \xB7 " + time : ""}`;
  const targets = mention === "all" ? ["\u6240\u6709\u4EBA"] : (group.mentionedUsers ?? []).map(
    (uid) => uid === (group.selfUid ?? account) ? "\u672C\u8D26\u53F7" : member(uid)
  );
  const content = incoming(row, member);
  const line = { key, who, text: `${targets.length ? "\u3010\u63D0\u53CA" + targets.join("\u3001") + "\u3011" : ""}${content}` };
  return {
    row,
    key,
    signature: groupSignature(row),
    line,
    direct: mention === "me" || !!(row.quote && row.quote !== "unavailable" && row.quote.side === "out")
  };
}
function groupMentionCandidates(account, id, rows, focus) {
  const result = [];
  const seen = /* @__PURE__ */ new Set();
  const self = /* @__PURE__ */ new Set([
    account,
    ...rows.map((row) => row.group?.selfUid).filter((uid) => !!uid),
    ...rows.filter((row) => row.side === "out").map((row) => row.group?.sender).filter(Boolean)
  ]);
  const add = (uid) => {
    if (!/^[1-9]\d{0,19}$/.test(uid) || self.has(uid) || seen.has(uid) || result.length >= 40) return;
    seen.add(uid);
    result.push({ uid, label: memberLabel(account, id, uid) });
  };
  for (const entry of focus) {
    add(entry.row.group.sender);
    for (const uid of entry.row.group?.mentionedUsers ?? []) add(uid);
  }
  return result;
}
function linkGroupMedia(rows, entries, key, now, previous = {}) {
  const eligible = new Map(entries.map((e) => [e.row.id, e]));
  const recent = {};
  const runs = /* @__PURE__ */ new Map();
  for (const row of rows) {
    if (!row.group || row.side !== "in") continue;
    const { sender } = row.group;
    const entry = eligible.get(row.id);
    let run = runs.get(sender);
    if (row.media && !row.ignored && !row.quote && !entry?.direct && row.group.mention !== "other") {
      const signature = entry?.signature ?? groupSignature(row);
      const at = row.time || previous[signature] || now;
      if (!entry && previous[signature] === void 0) {
        runs.delete(sender);
        continue;
      }
      if (now - at <= minute) recent[signature] = at;
      if (!run || run.pending !== !!entry || at - run.sources[0].at > minute) {
        run = { pending: !!entry, sources: [] };
        runs.set(sender, run);
      }
      run.sources.push({ row, key: entry?.key ?? key(row), signature, at });
      if (entry) entry.sources = run.sources;
      continue;
    }
    runs.delete(sender);
    if (!entry) continue;
    if (row.quote) {
      const original = row.quote !== "unavailable" && eligible.get(row.quote.original);
      if (original && !original.direct && original.row.media && original.row.group?.sender === sender)
        entry.covered = original.key;
      continue;
    }
    if (row.media || !run) continue;
    if (!run.pending && !/这个|这条|这张|这段|这些|刚才|上面|前面|总结|看看|视频|作品|表情|动图|图片|语音|听听/.test(row.text))
      continue;
    const sources = run.sources.filter((s) => Math.abs((row.time || now) - s.at) <= minute);
    if (sources.length) {
      entry.sources = sources;
      for (const source of sources) recent[source.signature] = source.at;
    }
  }
  return recent;
}
function selectGroupTarget(b, entry) {
  const { row, line } = entry;
  const sources = entry.sources ?? (row.media ? [entry] : []);
  const related = sources.filter((s) => s.row.id !== row.id);
  b.anchor = row.id;
  b.input = JSON.stringify({
    \u53D1\u8A00\u4EBA: line.who,
    \u5185\u5BB9: line.text,
    ...related.length && { \u540C\u4E00\u53D1\u8A00\u4EBA\u8FDE\u53D1\u7684\u5A92\u4F53: sources.map((s) => incoming(s.row)) }
  });
  b.target = {
    sender: row.group.sender,
    signature: entry.signature,
    knownOutgoing: b.group.knownOutgoing,
    ...related.length && {
      related: related.map((s) => ({ id: s.row.id, signature: s.signature }))
    }
  };
  b.media = sources.map((s) => ({ ref: s.row.media, key: s.key }));
  if (b.group.direct) {
    b.keys.push(...related.map((s) => s.key));
    if (entry.covered) b.keys.push(entry.covered);
  }
  const quote = quoteKey(row);
  b.quotes = quote ? [quote] : [];
}
class Roam {
  constructor(state, persist, browser, models, clock = Date.now, memory = ChatMemory.local(state.memoryId), runLog) {
    this.state = state;
    this.persist = persist;
    this.browser = browser;
    this.models = models;
    this.clock = clock;
    this.memory = memory;
    this.runLog = runLog;
  }
  state;
  persist;
  browser;
  models;
  clock;
  memory;
  runLog;
  phase = "stopped";
  note = "\u540E\u53F0\u6D4F\u89C8\u5668\u672A\u8FD0\u884C";
  checked = 0;
  logs = [];
  listening = /* @__PURE__ */ new Set();
  waiting = /* @__PURE__ */ new Map();
  retrying = /* @__PURE__ */ new Map();
  loadingSince = /* @__PURE__ */ new Map();
  reopened = /* @__PURE__ */ new WeakSet();
  late = /* @__PURE__ */ new Map();
  submitting;
  batches = /* @__PURE__ */ new Map();
  writes = Promise.resolve();
  jobs = Promise.resolve();
  epoch = 0;
  alive = true;
  active = false;
  feedActive = false;
  retries = 0;
  reconnectAt = 0;
  lastPoll = 0;
  checkSince = 0;
  loginSeen = false;
  sessionBrowser;
  activeBrowser;
  preview;
  feedController;
  feedRetryAt = 0;
  today() {
    if (this.state.stats.day !== day(this.clock())) this.state.stats = freshStats(this.clock());
    return this.state.stats;
  }
  feedWindow() {
    return feedWindow(this.state.settings.feedWindows, this.clock());
  }
  feedConfigured() {
    return validFeedSchedules(this.state.settings.feedWindows).length > 0;
  }
  feedCanRun() {
    const window = this.feedWindow();
    return !!window && this.state.feed.pausedWindow !== window.key;
  }
  feedView() {
    const window = this.feedWindow();
    return {
      configured: this.feedConfigured(),
      inWindow: !!window,
      running: this.feedActive && !!window && this.state.feed.pausedWindow !== window.key,
      paused: !!window && this.state.feed.pausedWindow === window.key,
      ...window && { window: window.key },
      sessionStartedAt: this.state.feed.sessionStartedAt,
      sessionCount: this.state.feed.sessionCount,
      limit: this.state.settings.feedMaxVideos,
      recent: this.state.feed.recent.slice(0, 20),
      ...this.state.feed.lastError && { lastError: this.state.feed.lastError }
    };
  }
  view() {
    const s = this.state;
    return structuredClone({
      phase: this.phase,
      browser: s.browser,
      activeBrowser: this.activeBrowser,
      browserPending: !!this.sessionBrowser && !sameBrowser(this.sessionBrowser, s.browser),
      note: this.note,
      roaming: s.roaming,
      autoReply: s.autoReply,
      resumeAfterTakeover: s.autoReply && ["manual", "manualLogin", "restoring", "unconfirmed"].includes(this.phase),
      account: s.accountName,
      revision: s.revision,
      settings: s.settings,
      friends: s.friends,
      groups: s.groups.map(({ muted: _muted, ...group }) => group),
      stats: this.today(),
      checked: this.checked,
      logs: this.logs,
      uncertain: Object.keys(s.pending).filter((id) => id !== this.submitting),
      waiting: [...this.waiting.keys()].filter((id) => this.waiting.get(id) === "loading"),
      retrying: [...this.retrying].filter(([, r]) => r.at > 0).map(([id]) => id),
      withDraft: [...this.waiting.keys()].filter((id) => this.waiting.get(id) === "draft"),
      feed: this.feedView()
    });
  }
  statistics(range) {
    const now = this.clock();
    const duration = range === "7d" ? 7 * 24 * 60 * minute : range === "3d" ? 3 * 24 * 60 * minute : 24 * 60 * minute;
    const from = now - duration;
    const totals = {
      received: 0,
      sent: 0,
      calls: 0,
      tokens: 0,
      feed: { videos: 0, likes: 0, favorites: 0, comments: 0, shares: 0, failures: 0 }
    };
    for (const bucket of this.state.statsBuckets ?? []) {
      if (bucket.at + statsBucketMs <= from || bucket.at > now) continue;
      totals.received += bucket.received;
      totals.sent += bucket.sent;
      totals.calls += bucket.calls;
      totals.tokens += bucket.tokens;
    }
    const feedFrom = now - duration;
    for (const bucket of this.state.feedStatsBuckets ?? []) {
      if (bucket.at + statsBucketMs <= feedFrom || bucket.at > now) continue;
      totals.feed.videos += bucket.videos;
      totals.feed.likes += bucket.likes;
      totals.feed.favorites += bucket.favorites;
      totals.feed.comments += bucket.comments;
      totals.feed.shares += bucket.shares;
      totals.feed.failures += bucket.failures;
    }
    return totals;
  }
  recordStat(metric, count = 1) {
    if (metric === "feed") return;
    if (!Number.isFinite(count) || count <= 0) return;
    this.today()[metric] += count;
    if (metric === "received") this.log("\u6536\u5230\u4E00\u6761\u65B0\u6D88\u606F\uFF0C\u5DF2\u8BA1\u5165\u7EDF\u8BA1\u3002", "message", "debug", {}, false);
    const now = this.clock();
    const at = Math.floor(now / statsBucketMs) * statsBucketMs;
    this.state.statsBuckets = (this.state.statsBuckets ?? []).filter(
      (bucket2) => bucket2.at >= at - 7 * 24 * 60 * minute
    );
    const buckets = this.state.statsBuckets;
    let bucket = buckets.find((item) => item.at === at);
    if (!bucket) {
      bucket = { at, received: 0, sent: 0, calls: 0, tokens: 0 };
      buckets.push(bucket);
    }
    bucket[metric] += count;
  }
  recordFeedStats(actions, videoCount = 1, extraFailures = 0) {
    const now = this.clock();
    const at = Math.floor(now / statsBucketMs) * statsBucketMs;
    this.state.feedStatsBuckets = (this.state.feedStatsBuckets ?? []).filter(
      (bucket2) => bucket2.at >= at - 7 * 24 * 60 * minute
    );
    let bucket = this.state.feedStatsBuckets.find((item) => item.at === at);
    if (!bucket) {
      bucket = { at, videos: 0, likes: 0, favorites: 0, comments: 0, shares: 0, failures: 0 };
      this.state.feedStatsBuckets.push(bucket);
    }
    bucket.videos += videoCount;
    bucket.failures += extraFailures;
    for (const action of actions) {
      if (action.status === "failed") bucket.failures++;
      else if (action.status === "success") {
        if (action.action === "like") bucket.likes++;
        else if (action.action === "favorite") bucket.favorites++;
        else if (action.action === "comment") bucket.comments++;
        else if (action.action === "share") bucket.shares++;
      }
    }
  }
  log(message, category, level, details = {}, persistOnly = false) {
    const at = this.clock();
    const safeMessage = message.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, " ").slice(0, 1200);
    const resolvedCategory = category ?? (/模型|Token|压缩|画面.*交给模型/.test(safeMessage) ? "model" : /发送|回复|回执/.test(safeMessage) ? "send" : /消息|来信|单聊|群聊|表情|语音|视频|引用/.test(safeMessage) ? "message" : /浏览器|登录|连接|会话|窗口/.test(safeMessage) ? "browser" : "runtime");
    const resolvedLevel = level ?? (/失败|错误|异常|未能|无法/.test(safeMessage) ? "warn" : "info");
    this.runLog?.append({
      at,
      level: resolvedLevel,
      category: resolvedCategory,
      message: safeMessage,
      details: { phase: this.phase, revision: this.state.revision, ...details }
    });
    if (!persistOnly) {
      this.logs.unshift({ at, message: safeMessage });
      this.logs.length = Math.min(this.logs.length, 25);
    }
  }
  logNoReply(action) {
    this.log(action === "human" ? "\u6B64\u6D88\u606F\u5EFA\u8BAE\u7531\u672C\u4EBA\u5904\u7406\u3002" : "\u672C\u8F6E\u672A\u56DE\u590D\u3002");
  }
  status(phase, note) {
    if (phase === "error") this.resetBrowser();
    const previous = this.phase;
    this.phase = phase;
    this.note = note;
    if (previous !== phase)
      this.log(
        `\u8FD0\u884C\u72B6\u6001\u4ECE\u300C${states[previous]}\u300D\u5207\u6362\u4E3A\u300C${states[phase]}\u300D\u3002${note}`,
        "state",
        phase === "error" ? "error" : "info",
        { from: previous, to: phase },
        true
      );
  }
  save() {
    const copy = structuredClone(this.state);
    const write = this.writes.then(() => this.persist(copy));
    this.writes = write.catch(() => {
      this.fail(new Notice("\u4FDD\u5B58\u672C\u5730\u72B6\u6001\u5931\u8D25\uFF0C\u5DF2\u6682\u505C\u3002"));
    });
    return write;
  }
  queue(job) {
    const run = this.jobs.then(job);
    this.jobs = run.then(
      () => {
      },
      () => {
      }
    );
    return run;
  }
  cancel(id) {
    this.batches.get(id)?.controller?.abort();
    this.batches.delete(id);
  }
  historyOnly(id) {
    const position = this.state.positions[id];
    if (position) {
      position.catchUp = false;
      delete position.unanswered;
      delete position.recentMedia;
    }
  }
  cancelScheduled(id, note = "\u81EA\u52A8\u56DE\u590D\u5DF2\u6682\u505C") {
    let count = 0;
    for (const task of this.state.scheduled) {
      if (task.status !== "scheduled" || id && task.conversation !== id) continue;
      task.status = "cancelled";
      task.note = note;
      count++;
    }
    if (count)
      this.log(`\u5DF2\u53D6\u6D88 ${count} \u4E2A\u5C1A\u672A\u6267\u884C\u7684\u5B9A\u65F6\u4EFB\u52A1\u3002`, "send", "info", {
        count,
        ...id && { conversation: id }
      });
  }
  cancelDueSchedules(id, note) {
    let count = 0;
    for (const task of this.state.scheduled) {
      if (task.conversation !== id || task.status !== "scheduled" || task.at > this.clock()) continue;
      task.status = "cancelled";
      task.note = note;
      count++;
    }
    if (count)
      this.log(`\u4F1A\u8BDD\u6682\u505C\u671F\u95F4\u6709 ${count} \u4E2A\u5B9A\u65F6\u4EFB\u52A1\u5230\u70B9\uFF0C\u5DF2\u8DF3\u8FC7\u3002`, "send", "info", {
        count,
        conversation: id
      });
    return count > 0;
  }
  feedUsage = (metric, count) => {
    this.recordStat(metric, count);
    this.log("\u6A21\u578B\u7528\u91CF\u5DF2\u8BA1\u5165\u7EDF\u8BA1\u3002", "model", "debug", { metric, count }, true);
  };
  feedSeen(id) {
    return this.state.feed.seen.some((item) => item.id === id);
  }
  trimFeedSeen() {
    const cutoff = this.clock() - this.state.settings.feedDedupDays * 24 * 60 * minute;
    this.state.feed.seen = this.state.feed.seen.filter((item) => item.at >= cutoff);
  }
  async compactFeed(signal) {
    const memory = this.memory.context(this.state.account, feedMemoryId, 1e6);
    const capacity = await this.models.contextWindow(this.state.settings, signal);
    const window = capacity && Number.isSafeInteger(capacity) && capacity > 0 ? capacity : 8192;
    const budget = Math.floor(window * 0.62);
    const tokens = memory.tokens + (memory.summary ? Math.ceil(memory.summary.length / 2) : 0);
    if (tokens < budget * 0.7) return memory;
    if (!memory.lines.length) return memory;
    const target = Math.max(600, Math.floor(budget * 0.4));
    let used = 0;
    const prefix = [];
    for (const line of memory.lines) {
      const cost = Math.ceil(JSON.stringify(line.line).length / 2) + 1;
      if (prefix.length && used + cost > Math.max(600, tokens - budget * 0.35)) break;
      prefix.push(line.line);
      used += cost;
      if (used >= target) break;
    }
    if (!prefix.length) throw new SummaryFailure("\u5237\u6D41\u4E0A\u4E0B\u6587\u63A5\u8FD1\u4E0A\u9650\uFF0CDSH \u5C1A\u672A\u5B8C\u6210\u538B\u7F29\uFF0C\u5DF2\u6682\u505C\u81EA\u52A8\u5237\u6D41\u3002");
    const summary = await this.models.summarize(
      this.state.settings,
      prefix,
      signal,
      this.feedUsage,
      memory.summary,
      false
    );
    if (!summary || sensitive(summary)) throw new SummaryFailure("\u5237\u6D41\u4E0A\u4E0B\u6587\u538B\u7F29\u7ED3\u679C\u65E0\u6548\uFF0C\u5DF2\u6682\u505C\u81EA\u52A8\u5237\u6D41\u3002");
    this.memory.saveSummary(this.state.account, feedMemoryId, memory.lines[prefix.length - 1].seq, summary);
    return this.memory.context(this.state.account, feedMemoryId, 1e6);
  }
  async processFeedItem(signal, expectedEpoch) {
    const item = await this.browser.feedRead(signal, true);
    if (expectedEpoch !== this.epoch || signal.aborted || !this.feedActive) return;
    if (item.advertisement || item.livestream) {
      const skippedKind = item.advertisement ? "\u5E7F\u544A" : "\u76F4\u64AD";
      this.log(`\u63A8\u8350\u6D41\u8BC6\u522B\u5230${skippedKind}\uFF0C\u672A\u4EA4\u7ED9\u6A21\u578B\uFF0C\u76F4\u63A5\u8DF3\u8FC7\u3002`, "feed", "info", {
        work: digest(item.id).slice(0, 16)
      });
      this.state.feed.seen.push({ id: item.id, at: this.clock() });
      this.state.feed.sessionCount++;
      this.state.feed.recent.unshift({
        id: item.id,
        at: this.clock(),
        summary: skippedKind + "\uFF0C\u5DF2\u8DF3\u8FC7",
        actions: [],
        status: "processed"
      });
      this.state.feed.recent.length = Math.min(this.state.feed.recent.length, 100);
      this.recordFeedStats([], 1);
      await this.save();
      if (this.state.settings.feedMaxVideos && this.state.feed.sessionCount >= this.state.settings.feedMaxVideos) {
        this.state.feed.pausedWindow = this.state.feed.window;
        this.feedActive = false;
        return;
      }
      await this.browser.feedNext(signal);
      return;
    }
    if (!item.video) throw new MediaChanged();
    this.trimFeedSeen();
    if (this.feedSeen(item.id)) {
      this.log(
        "\u63A8\u8350\u6D41\u4F5C\u54C1\u5DF2\u5728\u53BB\u91CD\u671F\u5185\u5904\u7406\uFF0C\u5DF2\u8DF3\u8FC7\u3002",
        "feed",
        "debug",
        { work: digest(item.id).slice(0, 16) },
        true
      );
      await this.browser.feedNext(signal);
      return;
    }
    const context = await this.compactFeed(signal);
    if (expectedEpoch !== this.epoch || signal.aborted || !this.feedActive) return;
    const candidateList = feedShareChoices(this.targets());
    const shareCandidates = candidateList.map(({ id, name }) => ({
      id,
      name: `${isGroup(id) ? "\u7FA4\u804A" : "\u597D\u53CB"}\u300C${name}\u300D`
    }));
    const input = JSON.stringify({
      \u4F5C\u54C1ID: digest(item.id).slice(0, 16),
      \u6587\u6848: item.video.video.caption ?? item.title,
      \u6296\u97F3AI\u603B\u7ED3: item.video.video.aiSummary,
      \u4E92\u52A8\u6570\u636E: item.video.video.stats,
      \u5B57\u5E55: item.video.video.subtitles,
      \u5F39\u5E55: item.video.video.danmaku,
      \u8BC4\u8BBA: item.video.video.comments,
      \u65F6\u957F\u79D2: item.video.video.duration,
      \u62BD\u5E27\u60C5\u51B5: item.video.video.sampling,
      \u4F5C\u54C1\u8D44\u6599\u662F\u5426\u4E0D\u8DB3: !item.video.video.aiSummary && !item.title && !item.video.frames.length
    });
    this.log(
      "\u5F00\u59CB\u5206\u6790\u63A8\u8350\u6D41\u4F5C\u54C1\u3002",
      "model",
      "debug",
      {
        work: digest(item.id).slice(0, 16),
        mediaCount: item.video.frames.length
      },
      true
    );
    const feedContext = [
      ...context.summary ? [{ who: "\u5237\u6D41", text: "\u65E9\u671F\u5237\u6D41\u8BB0\u5F55\u6458\u8981\uFF1A" + context.summary }] : [],
      ...context.lines.map((entry) => entry.line)
    ];
    let decision;
    try {
      decision = await this.models.feed(this.state.settings, feedContext, input, signal, this.feedUsage, {
        visual: item.video,
        candidates: shareCandidates,
        maxTokens: 1024
      });
    } catch (error) {
      if (!(error instanceof MediaFailure)) {
        const note = error instanceof Error ? error.message.slice(0, 200) : "\u6A21\u578B\u8C03\u7528\u5931\u8D25";
        this.state.feed.recent.unshift({
          id: item.id,
          at: this.clock(),
          summary: "\u6A21\u578B\u672A\u80FD\u5B8C\u6210\u5224\u65AD",
          actions: [],
          status: "failed"
        });
        this.state.feed.recent.length = Math.min(this.state.feed.recent.length, 100);
        this.state.feed.lastError = note;
        this.recordFeedStats([], 0, 1);
        this.memory.append(this.state.account, feedMemoryId, [
          { key: digest("feed-work", this.state.account, item.id), who: "\u5237\u6D41", text: "\u4F5C\u54C1\u5904\u7406\u5931\u8D25\uFF1A" + note }
        ]);
        await this.save();
        throw error;
      }
      this.log("\u5F53\u524D\u6A21\u578B\u672A\u80FD\u63A5\u6536\u63A8\u8350\u6D41\u753B\u9762\uFF0C\u6539\u7528\u4F5C\u54C1\u6587\u5B57\u8D44\u6599\u5224\u65AD\u3002", "feed", "warn");
      decision = await this.models.feed(this.state.settings, feedContext, input, signal, this.feedUsage, {
        visual: withoutFrames(item.video),
        candidates: shareCandidates,
        maxTokens: 1024
      });
    }
    if (expectedEpoch !== this.epoch || signal.aborted || !this.feedActive) return;
    const actions = [];
    const runAction = async (action, payload = {}) => {
      try {
        const result = await this.browser.feedAction(action, payload, signal);
        actions.push({
          action,
          ...result,
          ...payload.target && { target: digest(payload.target).slice(0, 16) }
        });
        return result;
      } catch (error) {
        signal.throwIfAborted();
        const result = {
          status: "failed",
          note: error instanceof Error ? error.message.slice(0, 200) : "\u64CD\u4F5C\u5931\u8D25"
        };
        actions.push({ action, ...result });
        return result;
      }
    };
    if (decision.like && this.state.settings.feedLike) await runAction("like");
    else
      actions.push({
        action: "like",
        status: "skipped",
        note: this.state.settings.feedLike ? "\u6A21\u578B\u672A\u9009\u62E9\u70B9\u8D5E" : "\u70B9\u8D5E\u6743\u9650\u5DF2\u5173\u95ED"
      });
    if (decision.favorite && this.state.settings.feedFavorite) await runAction("favorite");
    else
      actions.push({
        action: "favorite",
        status: "skipped",
        note: this.state.settings.feedFavorite ? "\u6A21\u578B\u672A\u9009\u62E9\u6536\u85CF" : "\u6536\u85CF\u6743\u9650\u5DF2\u5173\u95ED"
      });
    if (decision.comment && this.state.settings.feedComment)
      await runAction("comment", { comment: decision.comment });
    else
      actions.push({
        action: "comment",
        status: "skipped",
        note: this.state.settings.feedComment ? "\u6A21\u578B\u672A\u751F\u6210\u8BC4\u8BBA" : "\u8BC4\u8BBA\u6743\u9650\u9ED8\u8BA4\u5173\u95ED"
      });
    if (candidateList.length && decision.shareTargets.length) {
      for (const index of decision.shareTargets) {
        const target = candidateList[index - 1];
        if (!target || !this.targets().some((entry) => entry.id === target.id)) {
          actions.push({ action: "share", status: "failed", note: "\u5206\u4EAB\u76EE\u6807\u5DF2\u79FB\u9664" });
          continue;
        }
        const result = await runAction("share", { target: target.name });
        if (result.status === "success")
          this.memory.append(this.state.account, target.id, [
            {
              key: digest("feed-share", this.state.account, item.id, target.id),
              who: "\u672C\u8D26\u53F7\u624B\u52A8\u53D1\u9001",
              text: `\u5206\u4EAB\u4E86\u4E00\u4E2A\u6296\u97F3\u89C6\u9891\uFF1A${decision.summary}`
            }
          ]);
      }
    } else
      actions.push({
        action: "share",
        status: "skipped",
        note: candidateList.length ? "\u6A21\u578B\u672A\u9009\u62E9\u5206\u4EAB\u5BF9\u8C61" : "\u6CA1\u6709\u4F1A\u8BDD\u5141\u8BB8\u63A5\u6536\u5237\u6D41\u5206\u4EAB"
      });
    const at = this.clock();
    this.state.feed.seen.push({ id: item.id, at });
    this.state.feed.sessionCount++;
    const record = {
      id: item.id,
      at,
      summary: decision.summary,
      actions,
      status: "processed"
    };
    this.recordFeedStats(actions);
    this.state.feed.recent.unshift(record);
    this.state.feed.recent.length = Math.min(this.state.feed.recent.length, 100);
    this.state.feed.lastError = void 0;
    this.memory.append(this.state.account, feedMemoryId, [
      {
        key: digest("feed-work", this.state.account, item.id),
        who: "\u5237\u6D41",
        text: JSON.stringify({
          \u4F5C\u54C1: item.video.video.caption ?? item.title,
          \u603B\u7ED3: decision.summary,
          \u52A8\u4F5C: actions
        })
      }
    ]);
    this.log("\u63A8\u8350\u6D41\u4F5C\u54C1\u5DF2\u5B8C\u6210\u5904\u7406\u3002", "feed", "info", {
      work: digest(item.id).slice(0, 16),
      actions: actions.filter((action) => action.status === "success").length,
      failures: actions.filter((action) => action.status === "failed").length
    });
    await this.save();
    if (this.state.settings.feedMaxVideos && this.state.feed.sessionCount >= this.state.settings.feedMaxVideos) {
      this.state.feed.pausedWindow = this.state.feed.window;
      this.feedActive = false;
      this.log("\u5DF2\u8FBE\u5230\u672C\u65F6\u95F4\u7A97\u7684\u89C6\u9891\u6570\u91CF\u4E0A\u9650\uFF0C\u5237\u6D41\u5DF2\u505C\u6B62\u3002", "feed", "info");
      await this.save();
      await this.browser.closeFeedTab?.();
      return;
    }
    if (!this.feedCanRun()) {
      this.feedActive = false;
      await this.save();
      return;
    }
    await this.browser.feedNext(signal);
  }
  beginFeedWindow() {
    const window = this.feedWindow();
    if (!window || !this.feedCanRun()) {
      this.feedActive = false;
      return;
    }
    if (this.state.feed.window !== window.key) {
      this.state.feed.window = window.key;
      this.state.feed.sessionStartedAt = this.clock();
      this.state.feed.sessionCount = 0;
      this.state.feed.pausedWindow = void 0;
      this.state.feed.lastError = void 0;
      this.log("\u8FDB\u5165\u81EA\u52A8\u5237\u6D41\u65F6\u95F4\u7A97\uFF0C\u5F00\u59CB\u5904\u7406\u63A8\u8350\u89C6\u9891\u3002", "feed", "info", {
        window: window.key,
        start: window.start,
        end: window.end
      });
    }
    this.feedActive = true;
  }
  async runFeed() {
    if (this.clock() < this.feedRetryAt) return;
    this.beginFeedWindow();
    if (!this.feedActive || !this.feedCanRun()) return;
    const epoch = this.epoch;
    const controller = new AbortController();
    this.feedController = controller;
    try {
      await this.processFeedItem(controller.signal, epoch);
    } catch (error) {
      if (epoch !== this.epoch || controller.signal.aborted) return;
      if (error instanceof LoginRequired) {
        this.feedActive = false;
        this.feedRetryAt = this.clock() + 3e4;
        this.state.feed.lastError = error.kind === "verify" ? "\u63A8\u8350\u6D41\u9875\u9762\u9700\u8981\u9A8C\u8BC1\uFF0C\u5DF2\u6682\u505C\u5237\u6D41\uFF0C30 \u79D2\u540E\u81EA\u52A8\u590D\u67E5\u3002\u804A\u5929\u56DE\u590D\u4E0D\u53D7\u5F71\u54CD\u3002" : "\u63A8\u8350\u6D41\u767B\u5F55\u72B6\u6001\u6682\u672A\u786E\u8BA4\uFF0C\u5DF2\u6682\u505C\u5237\u6D41\uFF0C30 \u79D2\u540E\u81EA\u52A8\u590D\u67E5\u3002\u804A\u5929\u56DE\u590D\u4E0D\u53D7\u5F71\u54CD\u3002";
        this.log(this.state.feed.lastError, "feed", "warn", { cause: error.kind });
        await this.save();
        return;
      }
      if (error instanceof ChatLoading) {
        this.feedActive = false;
        this.feedRetryAt = this.clock() + 3e4;
        this.state.feed.lastError = "\u63A8\u8350\u6D41\u9875\u9762\u6682\u65F6\u65E0\u6CD5\u8BFB\u53D6\uFF0C\u5DF2\u6682\u505C\u5237\u6D41\uFF0C30 \u79D2\u540E\u81EA\u52A8\u590D\u67E5\u3002\u804A\u5929\u56DE\u590D\u4E0D\u53D7\u5F71\u54CD\u3002";
        this.log(this.state.feed.lastError, "feed", "warn", { failure: error.message });
        await this.save();
        await this.browser.closeFeedTab?.().catch(() => {
        });
        return;
      }
      if (error instanceof SummaryFailure) {
        this.feedActive = false;
        this.state.feed.lastError = error.message.slice(0, 240);
        await this.save();
        return;
      }
      this.state.feed.lastError = error instanceof Notice ? error.message.slice(0, 240) : "\u63A8\u8350\u6D41\u5904\u7406\u5931\u8D25";
      this.log(this.state.feed.lastError + "\uFF0C\u5C06\u7EE7\u7EED\u590D\u67E5\u3002", "feed", "warn", feedErrorDetails(error));
      await this.save();
      if (this.feedActive && this.feedCanRun()) {
        try {
          await this.browser.feedNext(controller.signal);
        } catch {
          this.feedActive = false;
        }
      }
    } finally {
      if (this.feedController === controller) this.feedController = void 0;
    }
  }
  async stopFeed() {
    const window = this.feedWindow();
    if (!window) throw new Notice("\u5F53\u524D\u4E0D\u5728\u81EA\u52A8\u5237\u6D41\u65F6\u95F4\u7A97\u5185\u3002");
    this.state.feed.pausedWindow = window.key;
    this.feedActive = false;
    this.feedController?.abort();
    this.feedController = void 0;
    this.feedRetryAt = 0;
    await this.browser.closeFeedTab?.();
    this.log("\u5DF2\u505C\u6B62\u672C\u65F6\u95F4\u7A97\u7684\u81EA\u52A8\u5237\u6D41\uFF0C\u4E0B\u4E00\u65F6\u95F4\u7A97\u4F1A\u81EA\u52A8\u6062\u590D\u3002", "feed", "info");
    await this.save();
  }
  async clearFeedMemory() {
    if (!this.state.account) throw new Notice("\u8BF7\u5148\u786E\u8BA4\u8981\u6E05\u7A7A\u5237\u6D41\u8BB0\u5FC6\u7684\u6296\u97F3\u8D26\u53F7\u3002");
    this.feedController?.abort();
    this.feedController = void 0;
    this.memory.clear(this.state.account, feedMemoryId);
    this.state.feed = { seen: [], recent: [], sessionCount: 0 };
    this.feedActive = this.feedCanRun();
    this.log("\u5DF2\u6E05\u7A7A\u5F53\u524D\u8D26\u53F7\u7684\u5237\u6D41\u4E0A\u4E0B\u6587\u548C\u4F5C\u54C1\u53BB\u91CD\u8BB0\u5F55\u3002", "feed", "info");
    await this.save();
  }
  retryFriend(id, detail) {
    this.cancel(id);
    this.listening.delete(id);
    this.waiting.delete(id);
    this.loadingSince.delete(id);
    const attempts = this.retrying.get(id)?.attempts ?? 0;
    this.retrying.set(id, { at: this.clock() + retryDelay(attempts), attempts: attempts + 1 });
    if (!attempts)
      this.log(
        detail + (isGroup(id) ? "\uFF0C\u4EC5\u6682\u505C\u8BE5\u7FA4\u5E76\u81EA\u52A8\u590D\u67E5\u3002\u53EF\u5728\u300C\u6307\u5B9A\u4F1A\u8BDD\u300D\u67E5\u770B\u3002" : "\uFF0C\u4EC5\u6682\u505C\u8FD9\u4F4D\u597D\u53CB\u5E76\u81EA\u52A8\u590D\u67E5\u3002\u53EF\u5728\u300C\u6307\u5B9A\u4F1A\u8BDD\u300D\u67E5\u770B\u3002")
      );
  }
  // Releasing runtime resources (including DSH shutdown) must not change either saved switch.
  cancelWork() {
    this.epoch++;
    this.reconnectAt = 0;
    this.active = false;
    this.feedActive = false;
    for (const id of this.batches.keys()) this.cancel(id);
    this.listening.clear();
    this.waiting.clear();
    this.retrying.clear();
    this.loadingSince.clear();
    this.late.clear();
    this.preview?.abort();
    this.preview = void 0;
    this.feedController?.abort();
    this.feedController = void 0;
  }
  allowed(id) {
    const f = this.targets().find((f2) => f2.id === id);
    return this.phase === "running" && this.state.autoReply && this.active && !!f?.enabled && f.until <= this.clock() && !this.state.pending[id];
  }
  async boot() {
    if (!this.state.roaming || !this.state.account) return;
    if (this.state.autoReply) for (const p of Object.values(this.state.positions)) p.catchUp ??= true;
    const epoch = this.epoch;
    try {
      await this.queue(async () => {
        if (this.alive && epoch === this.epoch) await this.connect("background");
      });
    } catch (e) {
      if (epoch === this.epoch) this.fail(e);
    }
  }
  async dispose() {
    this.alive = false;
    this.cancelWork();
    try {
      await this.queue(() => this.browser.close());
      await this.writes;
    } finally {
      this.memory.close();
      await this.runLog?.flush();
    }
  }
  async control(op) {
    const login = needsLogin(this.phase, this.state.account);
    const takingOver = this.phase === "manualLogin" || this.phase === "manual";
    const preserveFeed = op === "pause" && this.feedActive && this.feedCanRun();
    if (op === "pause" || op === "stop" || op === "manual" && !login && !takingOver)
      for (const id of Object.keys(this.state.positions)) this.historyOnly(id);
    if (op === "pause") {
      this.state.autoReply = false;
      this.cancelScheduled(void 0, "\u7528\u6237\u5DF2\u5173\u95ED\u81EA\u52A8\u56DE\u590D");
      if (!this.active && this.phase !== "running") {
        if (this.phase === "ready") this.status("ready", "\u540E\u53F0\u5DF2\u8FDE\u63A5\uFF0CAI \u56DE\u590D\u5DF2\u6682\u505C\u3002");
        return this.save();
      }
    }
    if (takingOver) {
      if (op === "manual") return;
      if (op === "start") throw new Notice("\u4F60\u6B63\u5728\u63A5\u7BA1\u6D4F\u89C8\u5668\uFF0C\u8BF7\u5148\u5173\u95ED\u4E13\u7528\u7A97\u53E3\u3002");
    }
    if (op === "start") {
      if (!this.state.roaming || !this.state.account) throw new Notice("\u8BF7\u5148\u5F00\u59CB\u6296\u97F3\u6F2B\u6E38\u3002");
      this.state.autoReply = true;
    }
    if (op === "connect" && (this.phase === "restoring" || this.phase === "running")) return;
    const closing = op === "stop" || op === "logout" || op === "prepareUpdate";
    if (closing) this.resetBrowser();
    if (op === "stop" || op === "logout") this.state.roaming = false;
    if (op === "connect" && this.state.account && !login) this.state.roaming = true;
    this.cancelWork();
    const epoch = this.epoch;
    this.status(closing ? "stopped" : "starting", "\u6B63\u5728\u5207\u6362\u8FD0\u884C\u72B6\u6001\u2026");
    const saved = this.save();
    return this.queue(async () => {
      await saved;
      if (epoch !== this.epoch) return;
      try {
        if (closing) {
          await this.browser.close();
          if (op === "logout") {
            await this.browser.erase(this.state.directory);
            this.logs = [];
            this.checked = 0;
            const previous = this.state;
            this.state = {
              ...initial(),
              browser: previous.browser,
              memoryId: previous.memoryId,
              revision: previous.revision + 1
            };
            await this.save();
          }
          this.status(
            "stopped",
            op === "logout" ? "\u5DF2\u6E05\u9664\u672C\u673A\u767B\u5F55\u548C\u8D26\u53F7\u8BBE\u7F6E\u3002" : op === "prepareUpdate" ? "\u66F4\u65B0\u524D\u5DF2\u5173\u95ED\u4E13\u7528\u6D4F\u89C8\u5668\uFF0C\u91CD\u65B0\u52A0\u8F7D\u65F6\u6309\u539F\u72B6\u6001\u6062\u590D\u3002" : "\u4E13\u7528\u6D4F\u89C8\u5668\u5DF2\u5173\u95ED\uFF0C\u4FDD\u7559\u672C\u673A\u767B\u5F55\u3002"
          );
        } else if (op === "pause") {
          await this.browser.release();
          if (preserveFeed && this.browser.alive()) await this.identify(true);
          else if (!this.browser.alive()) this.status("stopped", "\u5DF2\u6682\u505C");
          else this.status("ready", "\u5DF2\u6682\u505C\uFF0C\u5F85\u53D1\u5185\u5BB9\u5DF2\u53D6\u6D88\u3002");
        } else if (op === "start") {
          await this.browser.release();
          if (epoch !== this.epoch) return;
          if (this.browser.alive() && this.connected) await this.identify(true);
          else await this.connect("background");
        } else {
          this.retries = 0;
          if (login) await this.connect("manualLogin");
          else if (op === "manual") await this.connect("manual");
          else await this.connect(takingOver ? "restoring" : "background");
        }
      } catch (e) {
        if (epoch === this.epoch && (op === "start" || op === "connect" && !login)) {
          this.fail(e);
          return;
        }
        if (epoch === this.epoch) {
          this.cancelWork();
          this.status("error", reason(e));
        }
        throw e;
      }
    });
  }
  connected = false;
  resetBrowser() {
    this.sessionBrowser = void 0;
    this.activeBrowser = void 0;
  }
  async configureBrowser(choice, previous) {
    const browser = cleanBrowserChoice(choice);
    if (browser.mode !== "auto") resolveBrowser(browser);
    return this.queue(async () => {
      if (!sameBrowser(previous, this.state.browser))
        throw new Notice("\u6D4F\u89C8\u5668\u8BBE\u7F6E\u5DF2\u5728\u5176\u4ED6\u7A97\u53E3\u4FEE\u6539\uFF0C\u8BF7\u653E\u5F03\u66F4\u6539\u540E\u91CD\u65B0\u9009\u62E9\u3002");
      this.state.browser = browser;
      await this.save();
    });
  }
  targets() {
    return [...this.state.friends, ...this.state.groups];
  }
  hasTarget() {
    return this.targets().some((f) => f.enabled);
  }
  waitForWindowLogin() {
    this.loginSeen = false;
    this.status("manualLogin", "\u8BF7\u5728\u4E13\u7528\u7A97\u53E3\u5B8C\u6210\u767B\u5F55\u548C\u9A8C\u8BC1\u3002");
  }
  async connect(mode) {
    const epoch = this.epoch;
    this.connected = false;
    if (mode === "restoring") this.status(mode, "\u6B63\u5728\u6062\u590D\u540E\u53F0\u8FDE\u63A5\u5E76\u6838\u5BF9\u8D26\u53F7\uFF0CAI \u56DE\u590D\u4ECD\u5904\u4E8E\u6682\u505C\u72B6\u6001\u3002");
    else this.status("starting", "\u6B63\u5728\u542F\u52A8\u4E13\u7528\u6D4F\u89C8\u5668\u2026");
    const choice = this.sessionBrowser ??= this.state.browser;
    const kind = await this.browser.open(
      this.state.directory,
      mode === "manual" || mode === "manualLogin",
      choice
    );
    if (epoch !== this.epoch) return;
    this.activeBrowser = kind;
    this.checkSince = this.clock();
    if (mode === "manualLogin") this.waitForWindowLogin();
    else if (mode === "manual") this.status(mode, "\u81EA\u52A8\u64CD\u4F5C\u5DF2\u505C\u6B62\uFF0C\u4F60\u53EF\u4EE5\u68C0\u67E5\u4E13\u7528\u6D4F\u89C8\u5668\u4E2D\u7684\u6807\u7B7E\u9875\u3002");
    else {
      this.connected = true;
      await this.identify(this.active);
    }
  }
  async awaitLogin(kind) {
    if (this.active) {
      this.cancelWork();
      if (kind === "unconfirmed") await this.browser.release();
      await this.save();
    }
    if (kind === "unconfirmed") {
      if (this.phase !== "unconfirmed") this.checkSince = this.clock();
      this.status(kind, "\u5DF2\u68C0\u6D4B\u5230\u767B\u5F55\u4F1A\u8BDD\uFF0C\u6B63\u5728\u91CD\u8BD5\u6838\u5BF9\u6296\u97F3\u53F7\u3002\u4F60\u4E5F\u53EF\u4EE5\u6253\u5F00\u6D4F\u89C8\u5668\u67E5\u770B\u300C\u6211\u300D\u9875\u9762\u3002");
      return;
    }
    this.connected = false;
    this.resetBrowser();
    await this.browser.close();
    this.status(
      kind,
      kind === "verify" ? "\u6296\u97F3\u9700\u8981\u9A8C\u8BC1\u3002\u8BF7\u6253\u5F00\u4E13\u7528\u6D4F\u89C8\u5668\uFF0C\u6309\u9875\u9762\u63D0\u793A\u5B8C\u6210\u9A8C\u8BC1\u3002" : "\u5C1A\u672A\u767B\u5F55\u6216\u767B\u5F55\u5DF2\u5931\u6548\u3002\u8BF7\u5728\u4E13\u7528\u6D4F\u89C8\u5668\u4E2D\u767B\u5F55\u3002"
    );
  }
  async identify(refresh) {
    const epoch = this.epoch;
    const who = await this.browser.identity(refresh);
    if (epoch !== this.epoch) return;
    if (this.phase === "restoring" && (who.kind === "login" || who.kind === "unconfirmed") && this.clock() - this.checkSince < restoreGrace)
      return;
    if (who.kind !== "ready") return this.awaitLogin(who.kind);
    if (this.state.account && this.state.account !== who.id) {
      this.fail(new AccountUnavailable("\u68C0\u6D4B\u5230\u8D26\u53F7\u53D8\u66F4\uFF0C\u7B49\u5F85\u539F\u8D26\u53F7\u6062\u590D\u3002"));
      await this.browser.close();
      return;
    }
    const changed = this.state.account !== who.id || this.state.accountName !== who.label;
    if (changed) {
      this.state.account = who.id;
      this.state.accountName = who.label;
      this.state.revision++;
    }
    if (changed || !this.state.roaming) {
      this.state.roaming = true;
      await this.save();
      if (epoch !== this.epoch) return;
    }
    this.checked = this.clock();
    const feedReady = this.feedCanRun();
    if (this.state.autoReply && !this.hasTarget() && !feedReady) {
      this.active = false;
      this.feedActive = false;
      this.status("ready", "\u81EA\u52A8\u56DE\u590D\u5DF2\u5F00\u542F\uFF0C\u6B63\u5728\u7B49\u5F85\u6DFB\u52A0\u53EF\u56DE\u590D\u7684\u597D\u53CB\u6216\u7FA4\u804A\u3002");
      return;
    }
    if ((this.state.autoReply || feedReady) && !this.active) {
      try {
        await this.models.check(this.state.settings);
      } catch (e) {
        if (epoch !== this.epoch) return;
        if (this.state.autoReply || feedReady) this.waitForModel(e);
        else this.status("ready", "\u540E\u53F0\u5DF2\u8FDE\u63A5\uFF0CAI \u56DE\u590D\u5DF2\u6682\u505C\u3002");
        return;
      }
      if (epoch !== this.epoch) return;
      this.feedActive = this.feedCanRun();
      this.active = this.state.autoReply && this.hasTarget() || this.feedActive;
    }
    this.feedActive = this.feedCanRun();
    this.active = this.state.autoReply && this.hasTarget() || this.feedActive;
    if (this.active) {
      this.status(
        "running",
        this.state.autoReply && this.feedActive ? "\u81EA\u52A8\u56DE\u590D\u548C\u81EA\u52A8\u5237\u6D41\u5DF2\u542F\u7528\u3002" : this.state.autoReply ? "\u81EA\u52A8\u56DE\u590D\u5DF2\u542F\u7528\uFF0C\u4EC5\u5904\u7406\u6307\u5B9A\u597D\u53CB\u548C\u7FA4\u804A\u3002" : "\u81EA\u52A8\u5237\u6D41\u5DF2\u542F\u7528\u3002"
      );
    } else
      this.status(
        "ready",
        this.feedConfigured() ? "\u540E\u53F0\u5DF2\u8FDE\u63A5\uFF0CAI \u56DE\u590D\u548C\u81EA\u52A8\u5237\u6D41\u5747\u672A\u8FD0\u884C\u3002" : "\u540E\u53F0\u5DF2\u8FDE\u63A5\uFF0CAI \u56DE\u590D\u5DF2\u6682\u505C\u3002"
      );
  }
  waitForModel(error) {
    this.cancelWork();
    this.checked = this.clock();
    const note = "\u672A\u80FD\u6062\u590D\u81EA\u52A8\u56DE\u590D\uFF0C\u7A0D\u540E\u81EA\u52A8\u590D\u67E5\u6A21\u578B\u3002" + reason(error);
    if (this.note !== note) this.log(note);
    this.status("ready", note);
  }
  async configure(settings, revision) {
    if (this.state.revision !== revision) throw new Notice("\u914D\u7F6E\u5DF2\u66F4\u65B0\uFF0C\u8BF7\u5237\u65B0\u8BBE\u7F6E\u518D\u4FDD\u5B58\u3002");
    const previousSettings = this.state.settings;
    const feedChanged = JSON.stringify(settings.feedWindows) !== JSON.stringify(previousSettings.feedWindows) || settings.feedMaxVideos !== previousSettings.feedMaxVideos || settings.feedDedupDays !== previousSettings.feedDedupDays || settings.feedLike !== previousSettings.feedLike || settings.feedFavorite !== previousSettings.feedFavorite || settings.feedComment !== previousSettings.feedComment;
    const onlyLogLimitChanged = settings.logMaxMb !== previousSettings.logMaxMb && Object.keys(settings).every(
      (key) => key === "logMaxMb" || settings[key] === previousSettings[key]
    );
    if (!onlyLogLimitChanged && (settings.model || settings.provider || settings.workspace))
      await this.models.check(settings);
    if (revision !== this.state.revision) throw new Notice("\u914D\u7F6E\u5DF2\u53D8\u66F4\uFF0C\u8BF7\u5237\u65B0\u3002");
    const refresh = !onlyLogLimitChanged && (this.phase === "running" || this.phase === "ready" && this.state.autoReply);
    if (refresh) {
      for (const id of Object.keys(this.state.positions)) this.historyOnly(id);
      this.cancelWork();
      this.status("ready", "\u8BBE\u7F6E\u5DF2\u66F4\u6539\uFF0C\u6B63\u5728\u91CD\u65B0\u6838\u5BF9\u8D26\u53F7\u548C\u6A21\u578B\u3002");
    }
    const epoch = this.epoch;
    if (settings.logMaxMb !== previousSettings.logMaxMb) await this.runLog?.setMaxMb(settings.logMaxMb);
    if (feedChanged) {
      this.feedController?.abort();
      this.feedController = void 0;
      this.feedActive = false;
      await this.browser.closeFeedTab?.();
      this.state.feed.window = void 0;
      this.state.feed.pausedWindow = void 0;
      this.state.feed.sessionCount = 0;
    }
    this.state.settings = settings;
    if (feedChanged) {
      this.beginFeedWindow();
      this.active = this.state.autoReply && this.hasTarget() || this.feedActive;
    }
    this.state.revision++;
    await this.save();
    if (refresh)
      await this.queue(async () => {
        if (epoch !== this.epoch || !this.alive || !this.state.autoReply) return;
        try {
          await this.browser.release();
          if (epoch === this.epoch) await this.identify(true);
        } catch (e) {
          if (epoch === this.epoch) this.fail(e);
        }
      });
  }
  async openLogs() {
    if (!this.runLog) throw new Notice("\u65E5\u5FD7\u6587\u4EF6\u670D\u52A1\u5C1A\u672A\u542F\u52A8\u3002");
    return this.runLog.open();
  }
  friendAccess(revision) {
    const epoch = this.epoch;
    const available = () => this.alive && this.connected && !!this.state.account && (this.phase === "ready" || this.phase === "running" && this.active);
    if (!available()) throw new Notice("\u8BF7\u5148\u5728\u4E13\u7528\u6D4F\u89C8\u5668\u4E2D\u767B\u5F55\u5E76\u8FDE\u63A5\u540E\u53F0\uFF0C\u518D\u9009\u62E9\u597D\u53CB\u6216\u7FA4\u804A\u3002");
    if (this.state.revision !== revision) throw new Notice("\u8FD0\u884C\u72B6\u6001\u5DF2\u53D8\u5316\uFF0C\u8BF7\u91CD\u65B0\u9009\u62E9\u597D\u53CB\u6216\u7FA4\u804A\u3002");
    return () => this.epoch === epoch && this.state.revision === revision && available();
  }
  async mutuals(revision) {
    const valid = this.friendAccess(revision);
    const list = await this.browser.mutuals(this.state.account, valid);
    if (!valid()) throw new Notice("\u8FD0\u884C\u72B6\u6001\u5DF2\u53D8\u5316\uFF0C\u8BF7\u91CD\u65B0\u8BFB\u53D6\u597D\u53CB\u3002");
    return list;
  }
  async groups(revision) {
    const valid = this.friendAccess(revision);
    const list = await this.browser.groups(this.state.account, valid);
    if (!valid()) throw new Notice("\u8FD0\u884C\u72B6\u6001\u5DF2\u53D8\u5316\uFF0C\u8BF7\u91CD\u65B0\u8BFB\u53D6\u7FA4\u804A\u3002");
    return list;
  }
  async addGroups(ids, revision) {
    const valid = this.friendAccess(revision);
    if (!ids.length || new Set(ids).size !== ids.length || ids.some((id) => !isGroup(id)))
      throw new Notice("\u8BF7\u91CD\u65B0\u9009\u62E9\u7FA4\u804A\u3002");
    const list = await this.groups(revision);
    const additions = ids.map((id) => {
      const choice = list.items.find((g) => g.id === id);
      if (!choice) throw new Notice("\u672A\u80FD\u6838\u5BF9\u5168\u90E8\u6240\u9009\u7FA4\u804A\uFF0C\u5DF2\u53D6\u6D88\u6DFB\u52A0\u3002\u8BF7\u5237\u65B0\u5217\u8868\u3002");
      return { ...choice, enabled: true, until: 0, shareEnabled: false };
    });
    return this.queue(async () => {
      if (!valid()) throw new Notice("\u8FD0\u884C\u72B6\u6001\u5DF2\u53D8\u5316\uFF0C\u5DF2\u53D6\u6D88\u6DFB\u52A0\u3002");
      await this.identify(true);
      if (!valid()) throw new Notice("\u8D26\u53F7\u6216\u8FD0\u884C\u72B6\u6001\u5DF2\u53D8\u5316\uFF0C\u5DF2\u53D6\u6D88\u6DFB\u52A0\u3002");
      if (this.state.groups.some((g) => ids.includes(g.id))) throw new Notice("\u6240\u9009\u7FA4\u804A\u5DF2\u6DFB\u52A0\uFF0C\u8BF7\u5237\u65B0\u5217\u8868\u3002");
      this.state.groups.push(...additions);
      await this.save();
      if (valid() && !this.active && this.state.autoReply) await this.identify(true);
    });
  }
  async addFriends(ids, revision) {
    const valid = this.friendAccess(revision);
    const selected = new Set(ids);
    const checkSelection = () => {
      if (!valid()) throw new Notice("\u8FD0\u884C\u72B6\u6001\u5DF2\u53D8\u5316\uFF0C\u5DF2\u53D6\u6D88\u6DFB\u52A0\u3002");
      if (this.state.friends.some((f) => selected.has(f.id))) throw new Notice("\u6B64\u597D\u53CB\u5DF2\u6DFB\u52A0\u3002");
    };
    await this.queue(async () => {
      checkSelection();
      await this.identify(true);
      if (!valid() && this.phase !== "ready" && this.phase !== "running") throw new Notice(this.note);
    });
    const additions = [];
    for (const id of selected) {
      if (!valid()) throw new Notice("\u8D26\u53F7\u6216\u8FD0\u884C\u72B6\u6001\u5DF2\u53D8\u5316\uFF0C\u5DF2\u53D6\u6D88\u6DFB\u52A0\u3002");
      try {
        const name = await this.browser.inspect(id);
        additions.push({ name, id, enabled: true, until: 0, shareEnabled: false });
      } catch (e) {
        if (ids.length === 1) throw e;
        throw new Notice("\u672C\u6B21\u672A\u6DFB\u52A0\u597D\u53CB\u3002\u4E3B\u9875\u5C3E\u53F7 " + id.slice(-6) + " \u6838\u9A8C\u5931\u8D25\u3002" + reason(e));
      }
    }
    return this.queue(async () => {
      checkSelection();
      if (this.active || additions.length > 1) await this.identify(true);
      else if (!await this.browser.hasSession()) throw new Notice("\u767B\u5F55\u5DF2\u5931\u6548\uFF0C\u5DF2\u53D6\u6D88\u6DFB\u52A0\u3002");
      if (!valid()) throw new Notice("\u8D26\u53F7\u6216\u8FD0\u884C\u72B6\u6001\u5DF2\u53D8\u5316\uFF0C\u5DF2\u53D6\u6D88\u6DFB\u52A0\u3002");
      this.state.friends.push(...additions);
      await this.save();
      if (valid() && !this.active && this.state.autoReply) await this.identify(true);
    });
  }
  async friend(id, action) {
    const f = this.targets().find((f2) => f2.id === id);
    if (!f) throw new Notice(isGroup(id) ? "\u7FA4\u804A\u4E0D\u5B58\u5728\u3002" : "\u597D\u53CB\u4E0D\u5B58\u5728\u3002");
    if (this.submitting === id && action !== "forget") throw new Notice("\u6B63\u5728\u53D1\u9001\uFF0C\u8BF7\u7A0D\u540E\u518D\u64CD\u4F5C\u3002");
    if (action === "resume" && (!f.enabled || !f.until || this.state.pending[id]))
      throw new Notice("\u4EC5\u53EF\u63D0\u524D\u7ED3\u675F\u672C\u4EBA\u63A5\u7BA1\u3002");
    const resolving = action === "resolve" || action === "resolveResume";
    if (resolving && !this.state.pending[id]) throw new Notice("\u6CA1\u6709\u5F85\u6838\u5BF9\u7684\u53D1\u9001\u3002");
    this.cancel(id);
    this.listening.delete(id);
    this.waiting.delete(id);
    this.retrying.delete(id);
    this.loadingSince.delete(id);
    this.late.delete(id);
    this.historyOnly(id);
    if (action === "forget") this.memory.clear(this.state.account, id);
    if (action === "forget" || action === "remove" || action === "resolve")
      this.cancelScheduled(id, action === "remove" ? "\u4F1A\u8BDD\u5DF2\u4ECE\u6307\u5B9A\u540D\u5355\u79FB\u9664" : "\u4F1A\u8BDD\u6216\u8BB0\u5FC6\u5DF2\u7531\u7528\u6237\u91CD\u7F6E");
    if (action === "forget")
      this.state.scheduled = this.state.scheduled.filter((task) => task.conversation !== id);
    if (action === "forget" || action === "remove") delete this.state.positions[id];
    if (resolving) {
      delete this.state.pending[id];
      if (action === "resolve") {
        f.enabled = false;
        f.until = 0;
      }
    }
    if (action === "remove") {
      delete this.state.pending[id];
      if (isGroup(id)) this.state.groups = this.state.groups.filter((g) => g.id !== id);
      else this.state.friends = this.state.friends.filter((v) => v.id !== id);
    }
    if (action === "resume") f.until = 0;
    if (this.active && !this.hasTarget() && this.phase === "running") {
      this.cancelWork();
      this.status("ready", "\u81EA\u52A8\u56DE\u590D\u5DF2\u5F00\u542F\uFF0C\u6B63\u5728\u7B49\u5F85\u6DFB\u52A0\u53EF\u56DE\u590D\u7684\u597D\u53CB\u6216\u7FA4\u804A\u3002");
    }
    await this.save();
    await this.queue(() => this.browser.release(id));
  }
  async contactPermission(id, permission, enabled, revision) {
    return this.queue(async () => {
      if (revision !== this.state.revision) throw new Notice("\u8D26\u53F7\u6216\u8BBE\u7F6E\u5DF2\u53D8\u5316\uFF0C\u8BF7\u5237\u65B0\u540E\u91CD\u8BD5\u3002");
      const contact = this.targets().find((item) => item.id === id);
      if (!contact) throw new Notice(isGroup(id) ? "\u7FA4\u804A\u4E0D\u5B58\u5728\u3002" : "\u597D\u53CB\u4E0D\u5B58\u5728\u3002");
      if (permission === "share") {
        contact.shareEnabled = enabled;
        await this.save();
        return;
      }
      if (this.submitting === id || this.state.pending[id])
        throw new Notice("\u6B63\u5728\u6838\u5BF9\u8BE5\u4F1A\u8BDD\u7684\u53D1\u9001\u7ED3\u679C\uFF0C\u8BF7\u7A0D\u540E\u518D\u4FEE\u6539\u81EA\u52A8\u56DE\u590D\u6743\u9650\u3002");
      if (contact.enabled === enabled) return;
      contact.enabled = enabled;
      contact.until = 0;
      this.cancel(id);
      this.retrying.delete(id);
      this.waiting.delete(id);
      this.loadingSince.delete(id);
      this.historyOnly(id);
      this.listening.delete(id);
      const shouldRun = this.state.autoReply && this.hasTarget() || this.feedCanRun();
      this.active = shouldRun;
      const resumeReplying = enabled && this.state.autoReply && this.hasTarget() && this.phase === "ready";
      if (!shouldRun && this.phase === "running")
        this.status("ready", "\u5F53\u524D\u6CA1\u6709\u5141\u8BB8\u81EA\u52A8\u56DE\u590D\u7684\u4F1A\u8BDD\uFF0C\u6B63\u5728\u7B49\u5F85\u6DFB\u52A0\u6216\u91CD\u65B0\u5141\u8BB8\u4F1A\u8BDD\u3002");
      await this.save();
      await this.browser.release(id);
      if (resumeReplying) await this.identify(true);
    });
  }
  async forgetAll() {
    if (!this.state.account) throw new Notice("\u8BF7\u5148\u786E\u8BA4\u8981\u6E05\u7A7A\u8BB0\u5FC6\u7684\u6296\u97F3\u8D26\u53F7\u3002");
    for (const id of this.batches.keys()) this.cancel(id);
    this.memory.clear(this.state.account);
    this.cancelScheduled(void 0, "\u7528\u6237\u5DF2\u6E05\u7A7A\u804A\u5929\u8BB0\u5FC6");
    this.state.scheduled = [];
    this.state.positions = {};
    this.listening.clear();
    this.retrying.clear();
    this.loadingSince.clear();
    this.late.clear();
    this.log("\u5DF2\u6E05\u7A7A\u5F53\u524D\u8D26\u53F7\u7684\u5168\u90E8\u804A\u5929\u8BB0\u5FC6\u548C\u5F85\u53D1\u56DE\u590D\u3002");
    await this.save();
  }
  async trialReply(s, input) {
    const result = await this.runPreview((signal, usage) => this.models.reply(s, [], input, signal, usage));
    return result.action === "reply" ? { ...result, text: formatReply(firstReplyPrefix(s), result.text) } : result;
  }
  writePersona(request) {
    return this.runPreview((signal, usage) => this.models.writePersona(request, signal, usage));
  }
  async runPreview(generate) {
    if (this.preview) throw new Notice("\u6B63\u5728\u751F\u6210\u6027\u683C\u6216\u8BD5\u804A\u56DE\u590D\uFF0C\u8BF7\u7A0D\u5019\u3002");
    const ctrl = this.preview = new AbortController();
    const state = this.state;
    try {
      const result = await generate(ctrl.signal, (metric, n) => {
        if (this.state === state) this.recordStat(metric, n);
      });
      ctrl.signal.throwIfAborted();
      return result;
    } finally {
      if (this.preview === ctrl) this.preview = void 0;
      if (this.state === state) await this.save();
    }
  }
  markSeen(keys) {
    this.state.seen = this.state.seen.concat(keys).slice(-1e3);
  }
  optOut(f) {
    this.cancel(f.id);
    f.enabled = false;
    f.until = 0;
    this.log("\u597D\u53CB\u8981\u6C42\u505C\u6B62\u81EA\u52A8\u56DE\u590D\uFF0C\u5DF2\u505C\u7528\u3002");
  }
  finishBatch(id, b) {
    const position = this.state.positions[id];
    if (!position) return;
    const remaining = b.group ? position.unanswered?.filter((key) => !b.keys.includes(key)) : void 0;
    if (remaining?.length) position.unanswered = remaining;
    else delete position.unanswered;
  }
  createSchedule(id, b, plan) {
    if (!b.group) return "invalid";
    const at = Date.parse(plan.at);
    const text = replyText(plan.text);
    const ack = replyText(plan.ack);
    const now = this.clock();
    if (!Number.isFinite(at) || at <= now || at - now > 365 * 24 * 60 * minute || !text || !ack || text.length > 300 || ack.length > 300 || sensitive(text) || sensitive(ack))
      return "invalid";
    const taskId = digest("schedule", this.state.account, id, b.firstKey);
    if (this.state.scheduled.some((task2) => task2.id === taskId)) return "duplicate";
    const task = {
      id: taskId,
      account: this.state.account,
      conversation: id,
      source: b.firstKey,
      at,
      text,
      status: "scheduled",
      createdAt: now
    };
    this.state.scheduled.push(task);
    this.finishBatch(id, b);
    this.log("\u5DF2\u521B\u5EFA\u4E00\u6B21\u6027\u5B9A\u65F6\u6D88\u606F\u3002", "send", "info", {
      task: taskId,
      conversation: id,
      scheduledAt: new Date(at).toISOString()
    });
    return "created";
  }
  scheduledReceipt(task, text) {
    const actual = replyText(text);
    return actual === task.text || actual === assistantLabel + task.text;
  }
  confirmSchedule(task, messageId, sentText2 = task.text) {
    if (!this.state.scheduled.includes(task)) return;
    task.status = "sent";
    delete task.note;
    const key = digest(task.account, task.conversation, messageId);
    if (!this.state.seen.includes(key)) {
      this.markSeen([key]);
      this.recordStat("sent");
      this.memory.append(task.account, task.conversation, [{ key, who: "\u6211", text: task.text }]);
    }
    if (sentText2.startsWith(assistantLabel) && !this.state.disclosed.includes(task.conversation))
      this.state.disclosed.push(task.conversation);
    this.log("\u5B9A\u65F6\u6D88\u606F\u5DF2\u5728\u539F\u4F1A\u8BDD\u786E\u8BA4\u53D1\u9001\u3002", "send", "info", {
      task: task.id,
      conversation: task.conversation
    });
  }
  async reconcileSchedule(f, rows) {
    const task = this.state.scheduled.find((entry) => entry.conversation === f.id && entry.status === "sending");
    if (!task) return;
    if (task.account !== this.state.account) {
      task.status = "cancelled";
      task.note = "\u5F53\u524D\u767B\u5F55\u8D26\u53F7\u5DF2\u53D8\u5316";
      await this.save();
      return;
    }
    const index = task.anchor ? rows.findIndex((row) => row.id === task.anchor) : -1;
    const sent = index < 0 ? void 0 : rows.slice(index + 1).find((row) => row.side === "out" && this.scheduledReceipt(task, row.text));
    if (sent) {
      this.confirmSchedule(task, sent.id, sent.text);
      await this.save();
      return;
    }
    if (this.clock() - (task.attemptAt ?? task.createdAt) >= scheduleReceiptWindow) {
      task.status = "uncertain";
      task.note = "\u53D1\u9001\u540E\u672A\u80FD\u5728\u539F\u4F1A\u8BDD\u786E\u8BA4\u56DE\u6267\uFF0C\u5DF2\u505C\u6B62\u91CD\u8BD5\u4EE5\u907F\u514D\u91CD\u590D\u53D1\u9001";
      this.log("\u5B9A\u65F6\u6D88\u606F\u53D1\u9001\u7ED3\u679C\u65E0\u6CD5\u786E\u8BA4\uFF0C\u5DF2\u505C\u6B62\u91CD\u8BD5\u4EE5\u907F\u514D\u91CD\u590D\u53D1\u9001\u3002", "send", "warn", {
        task: task.id,
        conversation: f.id
      });
      await this.save();
    }
  }
  async runScheduled(f, rows) {
    if (this.batches.has(f.id) || this.state.pending[f.id]) return;
    const task = this.state.scheduled.filter(
      (entry) => entry.conversation === f.id && entry.status === "scheduled" && entry.account === this.state.account
    ).sort((a, b) => a.at - b.at)[0];
    if (!task || task.at > this.clock() || task.retryAt && task.retryAt > this.clock()) return;
    if (this.clock() - task.at > scheduleLateness) {
      task.status = "failed";
      task.note = "\u63D2\u4EF6\u5728\u6307\u5B9A\u65F6\u95F4\u540E\u8D85\u8FC7 5 \u5206\u949F\u624D\u6062\u590D\uFF0C\u5DF2\u8DF3\u8FC7\u8FC7\u671F\u6D88\u606F";
      this.log("\u5B9A\u65F6\u4EFB\u52A1\u5DF2\u8FC7\u671F\uFF0C\u672A\u8865\u53D1\u3002", "send", "warn", {
        task: task.id,
        conversation: f.id
      });
      await this.save();
      return;
    }
    if (!this.active || !this.state.autoReply || this.phase !== "running" || !f.enabled || f.until > this.clock()) {
      task.status = "cancelled";
      task.note = "\u53D1\u9001\u65F6\u81EA\u52A8\u56DE\u590D\u672A\u542F\u7528\u6216\u4F1A\u8BDD\u5DF2\u6682\u505C";
      this.log("\u5B9A\u65F6\u4EFB\u52A1\u672A\u53D1\u9001\uFF0C\u56E0\u4E3A\u81EA\u52A8\u56DE\u590D\u6216\u8BE5\u4F1A\u8BDD\u5DF2\u6682\u505C\u3002", "send", "info", {
        task: task.id,
        conversation: f.id
      });
      await this.save();
      return;
    }
    const epoch = this.epoch;
    const valid = () => epoch === this.epoch && this.active && this.state.autoReply && this.phase === "running" && this.state.account === task.account && this.state.scheduled.includes(task) && (task.status === "scheduled" || task.status === "sending") && this.targets().some((target) => target.id === f.id && target.enabled && target.until <= this.clock());
    try {
      if (!await this.browser.hasSession()) return await this.awaitLogin("login");
      if (!valid()) return;
      const expected = rows.findLast((row) => !row.ignored)?.id ?? "empty";
      const prefix = this.state.disclosed.includes(f.id) ? "" : firstReplyPrefix(this.state.settings);
      const text = formatReply(prefix, task.text);
      let prepared = false;
      let sent;
      try {
        sent = await this.browser.send(f.id, task.account, expected, text, valid, async () => {
          prepared = true;
          task.status = "sending";
          task.attemptAt = this.clock();
          task.anchor = expected;
          delete task.retryAt;
          await this.save();
        });
      } catch (error) {
        if (error instanceof LoginRequired && !prepared) return await this.awaitLogin(error.kind);
        if (error instanceof AccountUnavailable) {
          if (prepared) {
            task.status = "uncertain";
            task.note = "\u63D0\u4EA4\u540E\u8D26\u53F7\u72B6\u6001\u53D8\u5316\uFF0C\u53D1\u9001\u7ED3\u679C\u65E0\u6CD5\u786E\u8BA4";
            await this.save();
          }
          throw error;
        }
        if (prepared || error instanceof SendUnconfirmed) {
          task.status = "uncertain";
          task.note = "\u63D0\u4EA4\u540E\u672A\u80FD\u786E\u8BA4\u53D1\u9001\u7ED3\u679C\uFF0C\u5DF2\u505C\u6B62\u91CD\u8BD5";
          this.log("\u5B9A\u65F6\u6D88\u606F\u63D0\u4EA4\u540E\u672A\u6536\u5230\u56DE\u6267\uFF0C\u5DF2\u505C\u6B62\u91CD\u8BD5\u4EE5\u907F\u514D\u91CD\u590D\u53D1\u9001\u3002", "send", "warn", {
            task: task.id,
            conversation: f.id
          });
          await this.save();
          return;
        }
        task.retryAt = this.clock() + retryDelay(1);
        task.note = error instanceof Notice ? error.message.slice(0, 240) : "\u6D4F\u89C8\u5668\u6682\u65F6\u672A\u80FD\u53D1\u9001";
        this.log("\u5B9A\u65F6\u6D88\u606F\u53D1\u9001\u524D\u6838\u5BF9\u5931\u8D25\uFF0C\u5C06\u5728\u7A0D\u540E\u91CD\u8BD5\u3002", "send", "warn", {
          task: task.id,
          conversation: f.id,
          retryAt: task.retryAt
        });
        await this.save();
        return;
      }
      if (typeof sent === "string") {
        this.confirmSchedule(task, sent, text);
        await this.save();
        return;
      }
      if (prepared) {
        task.status = "uncertain";
        task.note = "\u63D0\u4EA4\u540E\u672A\u80FD\u786E\u8BA4\u53D1\u9001\u7ED3\u679C\uFF0C\u5DF2\u505C\u6B62\u91CD\u8BD5";
        this.log("\u5B9A\u65F6\u6D88\u606F\u63D0\u4EA4\u540E\u672A\u6536\u5230\u56DE\u6267\uFF0C\u5DF2\u505C\u6B62\u91CD\u8BD5\u4EE5\u907F\u514D\u91CD\u590D\u53D1\u9001\u3002", "send", "warn", {
          task: task.id,
          conversation: f.id
        });
      } else {
        task.retryAt = this.clock() + retryDelay(1);
        task.note = "\u4F1A\u8BDD\u5728\u53D1\u9001\u524D\u53D1\u751F\u53D8\u5316";
        this.log("\u5B9A\u65F6\u6D88\u606F\u53D1\u9001\u524D\u4F1A\u8BDD\u53D1\u751F\u53D8\u5316\uFF0C\u5C06\u5728\u7A0D\u540E\u590D\u6838\u3002", "send", "warn", {
          task: task.id,
          conversation: f.id,
          retryAt: task.retryAt
        });
      }
      await this.save();
    } catch (error) {
      if (error instanceof LoginRequired) return await this.awaitLogin(error.kind);
      if (epoch === this.epoch && this.alive) this.fail(error);
    }
  }
  async observeGroup(f, rows, confirmed) {
    const { id } = f;
    const { account, positions } = this.state;
    const now = this.clock();
    const previous = positions[id];
    const key = (r) => digest(account, id, r.id);
    const last = rows.length ? key(rows.at(-1)) : "empty";
    const sequence = rows.at(-1)?.group?.sequence;
    if (previous?.sequence && (!sequence || BigInt(sequence) < BigInt(previous.sequence))) return;
    const resuming = !this.listening.has(id);
    this.listening.add(id);
    if (!previous) {
      positions[id] = { last, at: now, sequence, catchUp: true };
      return this.save();
    }
    const index = rows.findLastIndex((r) => key(r) === previous.last);
    const seen = new Set(this.state.seen);
    const group = this.state.groups.find((g) => g.id === id);
    const muted = new Set(group.muted);
    const duration = this.state.settings.takeover * minute;
    const recheck = f.until > 0;
    const fresh = rows.filter((r, i) => {
      if (!r.group || r.ignored || seen.has(key(r))) return false;
      if (previous.sequence) return BigInt(r.group.sequence) > BigInt(previous.sequence);
      return previous.last === "empty" || (index >= 0 ? i > index : !!r.time && r.time >= previous.at);
    });
    const manual = fresh.findLast(possibleOutgoing);
    if (manual || recheck) {
      f.until = manual ? Math.min(manual.time || now, now) + duration : 0;
      if (f.until <= now) f.until = 0;
      this.log(f.until ? "\u68C0\u6D4B\u5230\u672C\u4EBA\u53D1\u8A00\uFF0C\u5DF2\u6682\u505C\u8BE5\u7FA4\u7684\u81EA\u52A8\u56DE\u590D\u3002" : "\u672C\u4EBA\u63A5\u7BA1\u5DF2\u7ED3\u675F\uFF0C\u8BE5\u7FA4\u5DF2\u6062\u590D\u81EA\u52A8\u56DE\u590D\u3002");
    }
    const historyOnly = recheck || !!manual || !previous.catchUp;
    if (historyOnly) this.cancel(id);
    const pending = new Set(historyOnly ? [] : previous.unanswered);
    const additions = [];
    const available = [];
    const recentEntries = [];
    const newRows = new Set(fresh);
    const from = (r) => digest(account, id, r.group.sender);
    for (const row of rows) {
      if (!row.group || row.ignored || row.side === "unknown") continue;
      const hash = key(row);
      const recent = newRows.has(row);
      if (confirmed?.key === hash) {
        additions.push(confirmed);
        continue;
      }
      if (!recent && !pending.has(hash)) continue;
      const entry = groupLine(account, id, row, hash);
      const selfQuote = row.quote && row.quote !== "unavailable" && row.quote.side === "in" && row.quote.sender === row.group.sender;
      const forOthers = !entry.direct && (row.group.mention === "other" || !!row.quote && !selfQuote);
      if (recent && row.side === "in" && !forOthers && optOut.test(row.text)) {
        muted.add(from(row));
        this.log("\u7FA4\u6210\u5458\u8981\u6C42\u505C\u6B62\u81EA\u52A8\u56DE\u590D\uFF0C\u5DF2\u505C\u6B62\u56DE\u5E94\u8BE5\u6210\u5458\u3002");
      }
      if (muted.has(from(row)) || !row.text && !row.media || row.text.length > 1500 || sensitive(row.text))
        continue;
      if (recent && row.side === "in") recentEntries.push(entry);
      if (recent) additions.push(entry.line);
      if (historyOnly || row.side !== "in") continue;
      if (recent) this.recordStat("received");
      if (forOthers) continue;
      if (!entry.direct && !resuming && row.time && now - row.time > 5 * minute) continue;
      available.push(entry);
    }
    this.memory.append(account, id, additions);
    this.markSeen(fresh.map(key));
    const entries = available.filter((e) => !muted.has(from(e.row)));
    const recentMedia = linkGroupMedia(rows, entries, key, now, historyOnly ? {} : previous.recentMedia);
    const keys = entries.map((e) => e.key);
    const direct = entries.find((e) => e.direct);
    const active = this.batches.get(id);
    const unchanged = active?.group?.candidates.every(
      (c) => entries.some(
        (e) => e.key === c.key && e.signature === c.signature && (e.sources?.length ?? 0) === (c.sources?.length ?? 0) && !e.sources?.some((s, i) => s.signature !== c.sources?.[i]?.signature)
      )
    );
    const followUp = active?.group && entries.some((e) => !active.keys.includes(e.key) && e.sources?.some((s) => active.keys.includes(s.key)));
    const keep = unchanged && active?.group && (active.group.direct || !direct && !followUp && (active.controller || keys.length === active.keys.length));
    if (!keep && active) this.cancel(id);
    if (!keep && entries.length) {
      const started = active?.started ?? now;
      const candidates = direct ? [direct] : entries;
      const knownOutgoing = rows.filter((r) => r.side === "out" && seen.has(key(r))).map((r) => r.id);
      const selfUid = rows.find((row) => row.group?.selfUid)?.group?.selfUid;
      const b = {
        firstKey: candidates[0].key,
        keys: candidates.map((e) => e.key),
        started,
        due: direct ? now : started + 6e3,
        anchor: "",
        input: "",
        media: [],
        quotes: [],
        group: {
          direct: !!direct,
          candidates,
          knownOutgoing,
          ...selfUid && { selfUid },
          mentionCandidates: groupMentionCandidates(
            account,
            id,
            rows,
            direct ? [direct, ...recentEntries.filter((entry) => entry !== direct)] : candidates
          )
        }
      };
      if (direct) selectGroupTarget(b, direct);
      this.batches.set(id, b);
    }
    if (!confirmed && !resuming && !recheck && previous.last === last && previous.catchUp && keys.length === (previous.unanswered?.length ?? 0) && !fresh.length)
      return;
    if (muted.size) group.muted = [...muted];
    positions[id] = {
      last,
      at: now,
      sequence,
      catchUp: true,
      ...keys.length && { unanswered: keys },
      ...Object.keys(recentMedia).length && { recentMedia }
    };
    await this.save();
  }
  async observe(f, rows, confirmed) {
    const { id } = f;
    if (!this.allowed(id)) return;
    if (isGroup(id)) return this.observeGroup(f, rows, confirmed);
    const now = this.clock();
    const key = (r) => digest(this.state.account, id, r.id);
    const last = rows.length ? key(rows.at(-1)) : "empty";
    const previous = this.state.positions[id];
    const recheck = f.until > 0;
    const resuming = recheck || !this.listening.has(id);
    if (!resuming && previous?.last === last) return;
    this.listening.add(id);
    if (!previous && !recheck) {
      this.state.positions[id] = { last, at: now, catchUp: true };
      return this.save();
    }
    const index = previous?.last === "empty" ? -1 : rows.findLastIndex((r) => key(r) === previous?.last);
    const gap = index < 0 && previous?.last !== "empty";
    const duration = this.state.settings.takeover * minute;
    const seen = new Set(this.state.seen);
    const fresh = [];
    let manualAt;
    let latestDated = 0;
    for (const [i, r] of rows.entries()) {
      if (r.ignored) continue;
      const after = gap ? previous && r.time !== void 0 && r.time >= previous.at : i > index;
      const recent = recheck && r.side === "out" && r.time && r.time > now - duration && r.time <= now;
      if (!after && !recent) continue;
      const hash = key(r);
      if (seen.has(hash)) continue;
      seen.add(hash);
      if (after) fresh.push({ ...r, key: hash });
      if (r.side === "in") continue;
      if (r.time && r.time <= now) {
        latestDated = Math.max(latestDated, r.time);
        manualAt = latestDated;
      } else manualAt = now;
    }
    const recovering = resuming && !recheck && previous?.catchUp === true && !gap;
    const holdUntil = manualAt === void 0 ? 0 : manualAt + duration;
    const historyOnly = resuming && !recovering || gap || manualAt !== void 0 && (!recovering || holdUntil > now);
    if (historyOnly) this.cancel(id);
    if (gap && previous) this.log("\u6D88\u606F\u5217\u8868\u53D1\u751F\u53D8\u5316\uFF0C\u5DF2\u91CD\u65B0\u5B9A\u4F4D\uFF0C\u4E0D\u8865\u53D1\u3002");
    if (recheck || (!resuming || recovering) && manualAt !== void 0) {
      f.until = holdUntil > now ? holdUntil : 0;
      if (f.until)
        this.log(
          recheck ? "\u68C0\u6D4B\u5230\u65B0\u7684\u672C\u4EBA\u53D1\u8A00\uFF0C\u5DF2\u5EF6\u957F\u8BE5\u4F1A\u8BDD\u7684\u6682\u505C\u65F6\u95F4\u3002" : "\u68C0\u6D4B\u5230\u672C\u4EBA\u53D1\u8A00\u6216\u65B9\u5411\u4E0D\u660E\uFF0C\u5DF2\u6682\u505C\u8BE5\u4F1A\u8BDD\u3002"
        );
      else if (recheck) this.log("\u672C\u4EBA\u63A5\u7BA1\u5DF2\u7ED3\u675F\uFF0C\u8BE5\u4F1A\u8BDD\u5DF2\u6062\u590D\u81EA\u52A8\u56DE\u590D\u3002");
    }
    const unanswered = recovering && !historyOnly ? previous?.unanswered : void 0;
    const interrupted = unanswered?.length && index >= unanswered.length - 1 ? rows.slice(0, index + 1).filter((r) => !r.ignored).slice(-unanswered.length).map((row) => ({ ...row, key: key(row) })) : [];
    const lastOutgoing = rows.findLastIndex(possibleOutgoing);
    const retry = interrupted.length && interrupted.length === unanswered?.length && lastOutgoing <= index && interrupted.every((r, i) => r.side === "in" && r.key === unanswered?.[i]) ? interrupted : [];
    const additions = [];
    const afterReply = recovering && lastOutgoing > index ? new Set(rows.slice(lastOutgoing + 1).map(key)) : void 0;
    for (const r of [...retry, ...fresh]) {
      if (r.side === "unknown") continue;
      if (r.side === "in" && optOut.test(r.text)) {
        this.optOut(f);
        break;
      }
      if (historyOnly || afterReply && !afterReply.has(r.key) || holdUntil && (!r.time || r.time <= holdUntil)) {
        if (r.text && r.text.length <= 1500 && !sensitive(r.text))
          additions.push({ key: r.key, who: r.side === "in" ? "\u597D\u53CB" : "\u672C\u8D26\u53F7\u624B\u52A8\u53D1\u9001", text: r.text });
        continue;
      }
      if (!retry.includes(r)) this.recordStat("received");
      if (!r.text && !r.media || r.text.length > 1500 || !recovering && r.time && now - r.time > 5 * minute) {
        this.cancel(id);
        this.log("\u5DF2\u8DF3\u8FC7\u4E0D\u652F\u6301\u3001\u8FC7\u671F\u6216\u8FC7\u957F\u7684\u6D88\u606F\u3002");
        continue;
      }
      if (sensitive(r.text)) {
        this.cancel(id);
        this.logNoReply(restrictedAction(this.state.settings.role));
        continue;
      }
      let prev = this.batches.get(id);
      this.cancel(id);
      const started = prev?.started ?? now;
      const text = incoming(r);
      const quoted = quoteKey(r);
      if (prev && prev.input.length + 1 + text.length > 3e3) {
        if (!recovering) {
          this.log("\u672C\u8F6E\u5408\u5E76\u7684\u6765\u4FE1\u8FC7\u957F\uFF0C\u5DF2\u8DF3\u8FC7\u3002");
          continue;
        }
        prev = void 0;
      }
      additions.push({ key: r.key, who: "\u597D\u53CB", text });
      this.batches.set(id, {
        // Save the whole burst immediately but exclude it from the historical context.
        firstKey: prev?.firstKey ?? r.key,
        keys: [...prev?.keys ?? [], r.key],
        input: prev ? prev.input + "\n" + text : text,
        media: [...prev?.media ?? [], ...r.media ? [{ ref: r.media, key: r.key }] : []],
        quotes: [...prev?.quotes ?? [], ...quoted ? [quoted] : []],
        started,
        due: Math.min(started + 12e3, now + this.state.settings.merge * 1e3),
        anchor: r.id
      });
    }
    this.memory.append(this.state.account, id, additions);
    const batch = this.batches.get(id);
    this.state.positions[id] = { last, at: now, catchUp: true, ...batch && { unanswered: batch.keys } };
    if (recovering && batch && !this.retrying.get(id)?.at) this.log("\u5DF2\u6838\u5BF9\u672A\u56DE\u590D\u7684\u6765\u4FE1\uFF0C\u6B63\u5728\u51C6\u5907\u56DE\u590D\u3002");
    this.markSeen(fresh.map((r) => r.key));
    await this.save();
  }
  async visuals(id, batch, signal) {
    const visuals = [];
    let vision = true;
    if (batch.media.some(
      ({ ref }) => ref.kind !== "file" && ref.kind !== "audio" && !(ref.kind === "sticker" && ref.name)
    )) {
      try {
        await this.models.checkVision(this.state.settings, signal);
      } catch (e) {
        signal.throwIfAborted();
        if (!(e instanceof MediaFailure)) throw e;
        vision = false;
        this.log(e.message);
      }
    }
    let previews = 0, voices = 0;
    for (const { ref } of batch.media) {
      signal.throwIfAborted();
      if (ref.kind === "sticker" && ref.name) {
        visuals.push({ kind: "sticker", name: ref.name, frames: [] });
        continue;
      }
      if (ref.kind === "file") {
        visuals.push({ kind: ref.kind, frames: [] });
        this.log("\u6587\u4EF6\u5361\u7247\u6CA1\u6709\u9884\u89C8\uFF0C\u6309\u770B\u4E0D\u5230\u5185\u5BB9\u56DE\u590D\u3002");
        continue;
      }
      if (ref.kind === "audio") {
        if (ref.file || ++voices > 6) {
          visuals.push({ kind: "audio", frames: [], ...ref.quoted && { quoted: true } });
          if (!ref.file && voices === 7) this.log("\u672C\u8F6E\u4EC5\u5C1D\u8BD5\u8F6C\u5199\u524D 6 \u6761\u8BED\u97F3\u3002");
          continue;
        }
      } else if (!vision && ref.kind !== "share" || ++previews > 6) {
        if (previews === 7) this.log("\u672C\u8F6E\u4EC5\u6253\u5F00\u524D 6 \u9879\u5A92\u4F53\u9884\u89C8\uFF0C\u5176\u4F59\u4FDD\u7559\u53EF\u7528\u7684\u6587\u5B57\u4FE1\u606F\u3002");
        if (ref.kind === "share" || ref.kind === "video")
          visuals.push({ kind: "unseenVideo", frames: [], video: videoInfo(ref) });
        else visuals.push({ kind: ref.kind === "sticker" ? "sticker" : "unseenImage", frames: [] });
        continue;
      }
      const visual = await this.browser.media(id, ref, batch.anchor, signal, vision, batch.target).catch((e) => {
        signal.throwIfAborted();
        if (e instanceof MediaChanged) throw e;
        return void 0;
      });
      signal.throwIfAborted();
      if (ref.kind === "audio") {
        const voice = { kind: "audio", frames: [] };
        if (ref.quoted) voice.quoted = true;
        const text = visual?.kind === "audio" && visual.transcript?.trim();
        if (text && text.length <= 1500 && !(ref.quoted && sensitive(text))) voice.transcript = text;
        else this.log("\u6CA1\u6709\u53EF\u7528\u7684\u8BED\u97F3\u8F6C\u5199\uFF0C\u7531\u6240\u9009\u6A21\u578B\u7ED3\u5408\u4E0A\u4E0B\u6587\u5224\u65AD\u3002");
        visuals.push(voice);
      } else if (ref.kind === "video" || ref.kind === "share") {
        const base = videoInfo(ref);
        const clip = visual && isClip(visual) ? { ...visual, video: { ...base, ...visual.video } } : { kind: vision ? "unplayable" : "unseenVideo", frames: [], video: base };
        if (clip.kind === "cover" || clip.kind === "unplayable") {
          const reason2 = "captureIssue" in clip && clip.captureIssue === "pixels" ? "\u64AD\u653E\u5668\u5DF2\u52A0\u8F7D\uFF0C\u672A\u8BFB\u5230\u89C6\u9891\u5E27" : "\u672A\u627E\u5230\u53EF\u7528\u7684\u5BF9\u5E94\u64AD\u653E\u5668";
          this.log(reason2 + (clip.kind === "cover" ? "\uFF0C\u53EA\u80FD\u770B\u5230\u5C01\u9762\u3002" : "\uFF0C\u6CA1\u6709\u53EF\u7528\u753B\u9762\u3002"));
        }
        visuals.push(vision ? clip : withoutFrames(clip));
      } else if (visual?.frames.length) {
        visuals.push(visual);
      } else if (ref.kind === "sticker") {
        visuals.push({ kind: "sticker", frames: [] });
      } else {
        this.log("\u672A\u80FD\u8BFB\u53D6" + mediaLabels[ref.kind] + "\u753B\u9762\uFF0C\u5C06\u8BF4\u660E\u65E0\u6CD5\u67E5\u770B\u3002");
        visuals.push({ kind: "unseenImage", frames: [] });
      }
    }
    return visuals;
  }
  generate(id, b) {
    const epoch = this.epoch;
    const ctrl = b.controller = new AbortController();
    const valid = () => !ctrl.signal.aborted && epoch === this.epoch && this.alive && this.batches.get(id) === b;
    const s = this.state.settings;
    const usage = (metric, n) => {
      if (valid()) {
        this.recordStat(metric, n);
        this.log("\u6A21\u578B\u7528\u91CF\u5DF2\u8BA1\u5165\u7EDF\u8BA1\u3002", "model", "debug", { metric, count: n }, true);
      }
    };
    this.log(
      "\u5F00\u59CB\u751F\u6210\u672C\u8F6E\u56DE\u590D\u3002",
      "model",
      "debug",
      {
        conversationType: isGroup(id) ? "group" : "direct",
        mediaCount: b.media.length
      },
      true
    );
    const generate = async () => {
      if (b.group && !b.group.direct) {
        const candidates = b.group.candidates;
        const choice = await replyWithMemory(
          this.models,
          this.memory,
          this.state.account,
          id,
          { firstKey: b.firstKey, input: "", mode: "select", candidates: candidates.map((c) => c.line) },
          s,
          ctrl.signal,
          usage
        );
        if (!valid() || !this.allowed(id)) return;
        const chosen = choice.action === "select" && Number.isSafeInteger(choice.target) ? candidates[choice.target - 1] : void 0;
        if (!chosen) return { action: "skip" };
        selectGroupTarget(b, chosen);
      }
      let visuals = b.media.length ? await this.visuals(id, b, ctrl.signal) : [];
      if (!valid() || !this.allowed(id)) return;
      for (const [i, part] of visuals.entries()) {
        if (part.kind !== "audio" || part.quoted || !part.transcript) continue;
        if (optOut.test(part.transcript)) return { action: "optOut" };
        if (sensitive(part.transcript)) return { action: restrictedAction(s.role) };
        this.memory.transcribe(this.state.account, id, b.media[i].key, part.transcript);
      }
      const reply = () => replyWithMemory(
        this.models,
        this.memory,
        this.state.account,
        id,
        {
          ...b,
          visuals,
          mode: b.group ? b.group.direct ? "direct" : "participate" : void 0,
          mentionCandidates: b.group?.mentionCandidates.map((candidate) => candidate.label),
          selfUid: b.group?.selfUid
        },
        s,
        ctrl.signal,
        usage
      );
      const respond = async () => {
        const result = await reply();
        if (!b.group?.direct || result.action !== "skip") return result;
        ctrl.signal.throwIfAborted();
        const retry = await reply();
        return retry.action === "skip" ? { action: "reply", text: "\u55EF\uFF1F\u80FD\u518D\u8BF4\u5177\u4F53\u70B9\u5417\uFF1F" } : retry;
      };
      if (!visuals.length) return respond();
      while (true) {
        try {
          return await respond();
        } catch (e) {
          if (!valid() || !this.allowed(id)) return;
          if (!(e instanceof MediaFailure || e instanceof ContextOverflow)) throw e;
          if (!visuals.some((v) => v.frames.length)) {
            const text = mediaFeedback(visuals);
            if (!text) throw e instanceof ContextOverflow ? e : new ReplyFailure();
            this.log("\u672A\u751F\u6210\u53EF\u7528\u7684\u5A92\u4F53\u56DE\u590D\uFF0C\u6539\u7528\u7B80\u77ED\u63D0\u793A\u3002");
            return { action: "reply", text };
          }
          const reason2 = e instanceof ContextOverflow ? "\u4E0A\u4E0B\u6587\u5BB9\u91CF\u4E0D\u8DB3" : e instanceof MediaFailure ? {
            "image-model-unsupported": "\u6A21\u578B\u4E0D\u652F\u6301\u56FE\u7247\u8F93\u5165",
            "attachments-unavailable": "DSH \u9644\u4EF6\u670D\u52A1\u4E0D\u53EF\u7528",
            "attachments-rejected": "DSH \u9644\u4EF6\u670D\u52A1\u62D2\u7EDD\u6216\u672A\u80FD\u4FDD\u5B58\u753B\u9762" + (e.diagnostic?.code ? "\uFF08" + e.diagnostic.code + "\uFF09" : ""),
            "image-request-failed": "\u5305\u542B\u753B\u9762\u7684\u6A21\u578B\u8BF7\u6C42\u5931\u8D25" + (e.diagnostic?.code ? "\uFF08" + e.diagnostic.code + "\uFF09" : "")
          }[e.diagnostic?.kind ?? "image-request-failed"] : "\u56FE\u7247\u8F93\u5165\u5931\u8D25";
          const count = visuals.reduce((n, part) => n + part.frames.length, 0);
          this.log(
            (count ? "\u5DF2\u63D0\u53D6 " + count + " \u5E27\uFF0C" : "\u672C\u8F6E\u753B\u9762") + "\u672A\u80FD\u4EA4\u7ED9\u6A21\u578B\uFF08" + reason2 + "\uFF09\uFF0C\u6539\u7528\u6587\u5B57\u63A5\u8BDD\u3002"
          );
          visuals = visuals.map(withoutFrames);
        }
      }
    };
    void generate().then(
      (result) => this.queue(async () => {
        if (!valid() || !this.allowed(id)) return;
        try {
          let response = result;
          if (result?.action === "schedule") {
            const scheduled = this.createSchedule(id, b, result);
            if (scheduled === "created") {
              await this.save();
              response = { action: "reply", text: result.ack };
            } else if (scheduled === "duplicate") {
              this.log("\u8BE5\u7FA4\u804A\u7684\u8FD9\u6761\u6D88\u606F\u5DF2\u7ECF\u521B\u5EFA\u8FC7\u5B9A\u65F6\u4EFB\u52A1\u3002", "send", "info", {
                conversation: id
              });
              this.finishBatch(id, b);
              await this.save();
              return;
            } else {
              this.log("\u6A21\u578B\u7ED9\u51FA\u7684\u5B9A\u65F6\u65F6\u95F4\u6216\u5185\u5BB9\u672A\u901A\u8FC7\u68C0\u67E5\uFF0C\u8BF7\u6C42\u5BF9\u65B9\u8865\u5145\u660E\u786E\u65F6\u95F4\u3002", "send", "warn", {
                conversation: id
              });
              response = {
                action: "reply",
                text: "\u6211\u6CA1\u80FD\u786E\u8BA4\u5177\u4F53\u53D1\u9001\u65F6\u95F4\uFF0C\u80FD\u518D\u8BF4\u4E00\u4E0B\u65E5\u671F\u548C\u51E0\u70B9\u5417\uFF1F"
              };
            }
          }
          if (!response || response.action !== "reply" || sensitive(response.text)) {
            if (response?.action === "optOut") {
              if (b.target) {
                const group = this.state.groups.find((g) => g.id === id);
                group.muted = [...group.muted ?? [], digest(this.state.account, id, b.target.sender)];
                this.log("\u7FA4\u6210\u5458\u8981\u6C42\u505C\u6B62\u81EA\u52A8\u56DE\u590D\uFF0C\u5DF2\u505C\u6B62\u56DE\u5E94\u8BE5\u6210\u5458\u3002");
              } else this.optOut(this.targets().find((f) => f.id === id));
            } else this.logNoReply(response?.action === "human" ? restrictedAction(s.role) : "skip");
            this.finishBatch(id, b);
            await this.save();
            return;
          }
          await this.save();
          if (!valid() || !this.allowed(id)) return;
          await this.deliver(id, b, response, valid);
        } finally {
          if (this.batches.get(id) === b) {
            this.batches.delete(id);
            this.retrying.delete(id);
          }
        }
      })
    ).catch((e) => {
      if (valid() && (e instanceof ContextOverflow || e instanceof SummaryFailure || e instanceof MediaChanged || e instanceof ReplyFailure)) {
        if (e instanceof MediaChanged && b.group) this.retryFriend(id, "\u7FA4\u804A\u5A92\u4F53\u6216\u539F\u6D88\u606F\u53D1\u751F\u53D8\u5316\uFF0C\u5C06\u91CD\u65B0\u6838\u5BF9");
        else if (e instanceof ReplyFailure || e instanceof SummaryFailure)
          this.retryFriend(id, e instanceof ReplyFailure ? e.message : "DSH \u672A\u80FD\u538B\u7F29\u8FD9\u6BB5\u5BF9\u8BDD\uFF0C\u804A\u5929\u539F\u6587\u5DF2\u4FDD\u7559");
        else {
          this.batches.delete(id);
          this.retrying.delete(id);
          this.finishBatch(id, b);
          this.log(e.message);
        }
        void this.save().catch(() => {
        });
        return;
      }
      if (epoch === this.epoch && !ctrl.signal.aborted && this.alive) this.fail(e);
    });
  }
  async deliver(id, batch, { text: body, records, mentions }, current) {
    const { anchor, media, quotes, target } = batch;
    const mentionTargets = [
      ...new Set(
        (mentions ?? []).map((index) => batch.group?.mentionCandidates[index - 1]?.uid).filter((uid) => !!uid)
      )
    ];
    const s = this.state;
    for (const { index, label, sources, detail } of records ?? [])
      this.log("\u672C\u8F6E\u6A21\u578B\u8F93\u5165\uFF08\u7B2C " + index + " \u9879\uFF0C" + label + "\uFF09\u4E3A" + sources + "\u3002" + (detail ?? ""));
    const valid = () => current() && s.autoReply && this.active && this.targets().some((f) => f.id === id && f.enabled && f.until <= this.clock());
    try {
      await this.models.check(s.settings);
    } catch (error) {
      if (valid()) this.waitForModel(error);
      return;
    }
    if (!valid()) return;
    const session = await this.browser.hasSession();
    if (!valid()) return;
    if (!session) return this.awaitLogin("login");
    const prefix = s.disclosed.includes(id) ? "" : firstReplyPrefix(s.settings);
    body = replyText(body);
    if (!body || sensitive(body)) {
      this.finishBatch(id, batch);
      this.logNoReply("skip");
      await this.save();
      return;
    }
    const text = formatReply(prefix, body);
    const record = () => ({
      anchor: digest(id, anchor),
      reply: digest(s.account, id, text),
      at: this.clock(),
      prefixed: !!prefix,
      ...mentionTargets.length && { mentions: mentionTargets }
    });
    const reserved = s.positions[id]?.unanswered;
    const prepare = async () => {
      if (!valid()) return;
      this.late.delete(id);
      this.submitting = id;
      s.pending[id] = record();
      const position = s.positions[id];
      const unanswered = position?.unanswered;
      this.finishBatch(id, batch);
      try {
        await this.save();
      } catch (e) {
        delete s.pending[id];
        if (position && unanswered) position.unanswered = unanswered;
        throw e;
      }
    };
    try {
      let ok;
      try {
        this.log(
          "\u5F00\u59CB\u5411\u539F\u4F1A\u8BDD\u63D0\u4EA4\u56DE\u590D\u3002",
          "send",
          "debug",
          {
            conversationType: isGroup(id) ? "group" : "direct",
            mediaCount: media.length
          },
          true
        );
        ok = await this.browser.send(
          id,
          s.account,
          anchor,
          text,
          valid,
          prepare,
          media.map(({ ref }) => ref),
          quotes,
          target,
          mentionTargets
        );
      } catch (e) {
        if (e instanceof SendUnconfirmed || s.pending[id] && !(e instanceof Notice)) {
          s.pending[id] ??= record();
          this.finishBatch(id, batch);
          this.submitting = void 0;
          const detail = e instanceof SendUnconfirmed ? e.message : "\u63D0\u4EA4\u540E\u672A\u80FD\u786E\u8BA4\u53D1\u9001\u7ED3\u679C";
          this.log(detail + "\u3002\u5C06\u81EA\u52A8\u590D\u67E5\u539F\u4F1A\u8BDD\uFF0C\u4E0D\u4F1A\u91CD\u53D1\u3002");
          return;
        }
        delete s.pending[id];
        if (!valid()) return;
        const position = s.positions[id];
        if (position) position.unanswered = reserved;
        if (e instanceof LoginRequired) return await this.awaitLogin(e.kind);
        if (e instanceof AccountUnavailable) throw e;
        if (e instanceof FriendUnavailable || e instanceof ChatLoading || e instanceof SendSkipped || !(e instanceof Notice)) {
          this.retryFriend(id, "\u53D1\u9001\u524D" + (e instanceof Notice ? e.message : "\u6D4F\u89C8\u5668\u64CD\u4F5C\u5931\u8D25") + "\uFF0C\u672C\u8F6E\u672A\u53D1\u9001");
          return;
        }
        throw new Notice("\u53D1\u9001\u524D\u6838\u5BF9\u5931\u8D25\uFF0C\u672C\u8F6E\u672A\u53D1\u9001\u3002" + e.message);
      }
      delete s.pending[id];
      if (current()) {
        if (!ok && target && s.positions[id]) s.positions[id].unanswered = reserved;
        else this.finishBatch(id, batch);
      }
      if (ok) {
        const key = digest(s.account, id, typeof ok === "string" ? ok : ok.id);
        this.markSeen([key]);
        if (prefix) s.disclosed.push(id);
        this.recordStat("sent");
        this.log("\u5DF2\u5728\u539F\u4F1A\u8BDD\u786E\u8BA4\u56DE\u590D\u3002");
        if (current()) {
          const line = {
            key,
            who: "\u6211",
            text: sentText(s.account, id, body, target?.sender, mentionTargets)
          };
          if (typeof ok === "string") this.memory.append(s.account, id, [line]);
          else {
            this.batches.delete(id);
            this.retrying.delete(id);
            await this.observeGroup(
              s.groups.find((g) => g.id === id),
              ok.messages,
              line
            );
          }
          for (const note of records ?? []) {
            const original = media[note.index - 1];
            if (original && !original.ref.quoted && original.ref.kind === note.kind)
              this.memory.describeVisual(s.account, id, original.key, note);
          }
        }
      } else if (target && valid()) this.retryFriend(id, "\u7FA4\u804A\u539F\u6D88\u606F\u6216\u4F1A\u8BDD\u72B6\u6001\u53D8\u5316\uFF0C\u672C\u8F6E\u672A\u53D1\u9001");
      else this.log("\u4F1A\u8BDD\u6216\u72B6\u6001\u53D1\u751F\u53D8\u5316\uFF0C\u5DF2\u53D6\u6D88\u65E7\u56DE\u590D\u3002");
    } finally {
      this.submitting = void 0;
      await this.save();
    }
  }
  // Poll the original chat without another send attempt. The durable incoming
  // cursor already covers the triggering message, even if the plugin restarted.
  async reconcile(id, rows) {
    const s = this.state;
    const pending = s.pending[id] ?? this.late.get(id);
    if (!pending) return true;
    const legacy = typeof pending === "string";
    const anchor = legacy ? pending : pending.anchor;
    const index = rows.findIndex((r) => r.side === "in" && digest(id, r.id) === anchor);
    const outgoing = index < 0 ? [] : rows.slice(index + 1).filter(
      (r) => possibleOutgoing(r) && (!isGroup(id) || r.quote && r.quote !== "unavailable" && r.quote.original === rows[index].id)
    );
    const age = legacy ? Infinity : this.clock() - pending.at;
    if (!s.pending[id]) {
      if (age >= 2 * minute || index < 0) {
        this.late.delete(id);
        return true;
      }
      if (!outgoing.length) return true;
      this.late.delete(id);
    }
    let confirmed;
    const sent = outgoing[0];
    if (!legacy && outgoing.length === 1 && sent?.side === "out" && !rows.slice(0, index + 1).some((r) => r.id === sent.id) && matchesPendingReply(s.account, id, sent, pending)) {
      const key = digest(s.account, id, sent.id);
      if (!s.seen.includes(key)) {
        if (s.positions[id]) {
          const text = pending.prefixed && sent.text.startsWith(assistantLabel) ? sent.text.slice(assistantLabel.length) : sent.text;
          if (isGroup(id))
            confirmed = {
              key,
              who: "\u6211",
              text: sentText(
                s.account,
                id,
                text,
                rows[index]?.group?.sender,
                rows[index]?.group?.mentionedUsers
              )
            };
          else this.memory.append(s.account, id, [{ key, who: "\u6211", text }]);
        }
        this.markSeen([key]);
        if (pending.prefixed && !s.disclosed.includes(id)) s.disclosed.push(id);
        this.recordStat("sent");
      }
      this.log("\u5DF2\u81EA\u52A8\u786E\u8BA4\u8FDF\u5230\u7684\u53D1\u9001\u56DE\u6267\uFF0C\u7EE7\u7EED\u56DE\u590D\u65B0\u6D88\u606F\u3002");
    } else {
      if (!legacy && !outgoing.length && age < receiptGrace) return false;
      if (!s.pending[id]) return true;
      if (!legacy && index >= 0 && !outgoing.length && age < 2 * minute) this.late.set(id, pending);
      if ((legacy || index < 0) && !isGroup(id)) {
        this.listening.delete(id);
        this.historyOnly(id);
      }
      this.log("\u539F\u4F1A\u8BDD\u5DF2\u6838\u5BF9\uFF0C\u672A\u786E\u8BA4\u7684\u56DE\u590D\u4E0D\u91CD\u53D1\uFF0C\u4EC5\u7EE7\u7EED\u5904\u7406\u65B0\u6D88\u606F\u3002");
    }
    delete s.pending[id];
    if (confirmed) return confirmed;
    await this.save();
    return true;
  }
  fail(e) {
    this.cancelWork();
    this.connected = false;
    if (this.alive && this.state.roaming && this.state.account && !["manual", "manualLogin", "login", "verify", "stopped"].includes(this.phase)) {
      const delay = retryDelay(this.retries++);
      this.reconnectAt = this.clock() + delay;
      this.status(
        "starting",
        (e instanceof Notice ? e.message : "\u540E\u53F0\u8FDE\u63A5\u4E2D\u65AD\u3002") + delay / 1e3 + " \u79D2\u540E\u81EA\u52A8\u91CD\u8BD5\u3002"
      );
      if (this.retries <= 4) this.log(this.note);
    } else {
      this.status("error", reason(e));
      this.log(this.note);
    }
  }
  async tick() {
    return this.queue(async () => {
      if (!this.alive) return;
      const epoch = this.epoch;
      const reconnecting = this.reconnectAt > 0 && this.clock() >= this.reconnectAt;
      try {
        if (reconnecting) {
          this.reconnectAt = 0;
          await this.save();
          if (epoch !== this.epoch) return;
          await this.connect("background");
          return;
        }
        if (this.phase === "manualLogin" || this.phase === "manual") {
          if (!this.browser.alive()) return await this.connect("restoring");
          if (this.phase === "manual") {
            const session = await this.browser.hasSession().catch(() => void 0);
            if (epoch === this.epoch && session === false) this.waitForWindowLogin();
            return;
          }
          const complete = await this.browser.loginComplete();
          if (epoch !== this.epoch) return;
          if (complete && this.loginSeen) this.status("manual", "\u5DF2\u68C0\u6D4B\u5230\u767B\u5F55\uFF0C\u7A97\u53E3\u5C06\u4FDD\u6301\u6253\u5F00\u3002");
          this.loginSeen = complete;
        } else if (this.phase === "unconfirmed" || this.phase === "restoring") {
          const elapsed = this.clock() - this.checkSince;
          if (elapsed > 18e4) {
            this.fail(new AccountUnavailable("\u6682\u65F6\u672A\u80FD\u6838\u5BF9\u6296\u97F3\u53F7\u3002"));
            return;
          }
          await this.identify(this.phase === "restoring" && elapsed >= restoreGrace);
        } else if (this.phase === "ready" || this.phase === "running" && this.active) {
          if (!this.feedCanRun()) await this.browser.closeFeedTab?.();
          if (!this.browser.alive()) throw new Error("closed");
          const session = await this.browser.hasSession();
          if (epoch !== this.epoch) return;
          if (!session) return await this.awaitLogin("login");
          if (this.phase === "ready") {
            this.retries = 0;
            if (this.feedCanRun() || this.state.autoReply && this.hasTarget() && this.clock() - this.checked >= 3e4)
              await this.identify(true);
            return;
          }
          if (this.lastPoll && this.clock() - this.lastPoll > 5 * minute) {
            this.listening.clear();
            for (const id of this.batches.keys()) this.cancel(id);
          }
          this.lastPoll = this.clock();
          if (this.clock() - this.checked >= 6e4) {
            try {
              await this.models.check(this.state.settings);
            } catch (e) {
              if (epoch === this.epoch) this.waitForModel(e);
              return;
            }
            if (epoch !== this.epoch) return;
            await this.identify(true);
          }
          const targets = this.state.autoReply ? this.targets() : [];
          const preparation = /* @__PURE__ */ new Map();
          const now = this.clock();
          const prepareChat = this.browser.prepareChat?.bind(this.browser);
          const due = targets.filter((f) => {
            const retry = this.retrying.get(f.id);
            return this.active && f.enabled && f.until <= now && (!retry || now >= retry.at);
          });
          if (prepareChat && due.length) {
            let next = 0;
            const prepareWorker = async () => {
              while (epoch === this.epoch) {
                const f = due[next++];
                if (!f) return;
                try {
                  await prepareChat(f.id, !!this.retrying.get(f.id)?.at);
                  preparation.set(f.id, { ok: true });
                } catch (error) {
                  preparation.set(f.id, { ok: false, error });
                }
              }
            };
            await Promise.all(
              Array.from({ length: Math.min(3, due.length) }, () => prepareWorker())
            );
            if (epoch !== this.epoch) return;
          }
          for (const f of targets) {
            if (epoch !== this.epoch) return;
            const group = isGroup(f.id);
            const pending = this.state.pending[f.id];
            const retry = this.retrying.get(f.id);
            if (retry && this.clock() < retry.at) continue;
            if (!this.active || !f.enabled || f.until > this.clock()) {
              this.listening.delete(f.id);
              if (f.until > this.clock() && this.cancelDueSchedules(f.id, "\u5B9A\u65F6\u65F6\u95F4\u5230\u65F6\u6B63\u5728\u624B\u52A8\u63A5\u7BA1\u4F1A\u8BDD"))
                await this.save();
              continue;
            }
            let rows;
            try {
              const prepared = preparation.get(f.id);
              if (prepared && !prepared.ok) throw prepared.error;
              rows = await this.browser.read(
                f.id,
                !!pending || f.until > 0 || !this.listening.has(f.id),
                !!retry?.at
              );
            } catch (e) {
              if (epoch !== this.epoch) return;
              if (e instanceof LoginRequired) return await this.awaitLogin(e.kind);
              if (e instanceof AccountUnavailable || !this.browser.alive()) throw e;
              if (!this.targets().includes(f)) continue;
              if (!(e instanceof ChatLoading || e instanceof DraftPresent)) {
                this.retryFriend(
                  f.id,
                  e instanceof FriendUnavailable ? e.message : group ? "\u7FA4\u804A\u9875\u9762\u8BFB\u53D6\u5931\u8D25" : "\u5355\u804A\u9875\u9762\u8BFB\u53D6\u5931\u8D25"
                );
                if (!(e instanceof FriendUnavailable) || retry) await this.browser.reopenIfEmpty(f.id);
                continue;
              }
              this.retrying.delete(f.id);
              if (e instanceof DraftPresent) {
                this.historyOnly(f.id);
                this.loadingSince.delete(f.id);
              } else if (!(e instanceof AwaitingReceipt) || !pending) {
                const since = this.loadingSince.get(f.id) ?? this.clock();
                this.loadingSince.set(f.id, since);
                if (this.clock() - since >= 3e4 && await this.browser.reopenIfEmpty(f.id)) {
                  this.loadingSince.delete(f.id);
                  this.log(
                    group ? "\u7FA4\u804A\u52A0\u8F7D\u8D85\u65F6\uFF0C\u6B63\u5728\u91CD\u65B0\u6253\u5F00\u8BE5\u7FA4\u3002" : "\u5355\u804A\u52A0\u8F7D\u8D85\u65F6\uFF0C\u6B63\u5728\u91CD\u65B0\u6253\u5F00\u8FD9\u4F4D\u597D\u53CB\u7684\u4F1A\u8BDD\u3002"
                  );
                }
              }
              this.cancel(f.id);
              this.listening.delete(f.id);
              const kind = e instanceof DraftPresent ? "draft" : "loading";
              if (this.waiting.get(f.id) !== kind) {
                this.waiting.set(f.id, kind);
                this.log(
                  e instanceof DraftPresent ? group ? "\u7FA4\u804A\u6709\u672A\u53D1\u9001\u7684\u8349\u7A3F\uFF0C\u8BF7\u5148\u5904\u7406\u3002\u4EC5\u6682\u505C\u8BE5\u7FA4\u3002" : "\u5355\u804A\u6709\u672A\u53D1\u9001\u7684\u8349\u7A3F\uFF0C\u8BF7\u5148\u5904\u7406\u3002\u4EC5\u6682\u505C\u8FD9\u4F4D\u597D\u53CB\u3002" : e.message + (group ? "\uFF0C\u6B63\u5728\u81EA\u52A8\u91CD\u8BD5\u3002\u53EF\u5728\u300C\u6307\u5B9A\u4F1A\u8BDD\u300D\u67E5\u770B\u3002" : "\uFF0C\u6B63\u5728\u81EA\u52A8\u91CD\u8BD5\u3002\u53EF\u5728\u300C\u6307\u5B9A\u4F1A\u8BDD\u300D\u67E5\u770B\u3002")
                );
              }
              if (e instanceof AwaitingReceipt && pending && typeof pending !== "string" && this.clock() - pending.at >= 3e4 && !this.reopened.has(pending)) {
                if (await this.browser.reopenIfEmpty(f.id)) this.reopened.add(pending);
              }
              continue;
            }
            if (epoch !== this.epoch) return;
            if (pending !== this.state.pending[f.id] || !this.targets().includes(f)) continue;
            const receipt = pending || this.late.has(f.id) ? await this.reconcile(f.id, rows) : true;
            if (!receipt) continue;
            if (epoch !== this.epoch || !this.allowed(f.id)) continue;
            this.loadingSince.delete(f.id);
            if (this.waiting.delete(f.id) || retry?.at)
              this.log(group ? "\u7FA4\u804A\u5DF2\u6838\u5BF9\uFF0C\u5DF2\u6062\u590D\u76D1\u542C\u3002" : "\u5355\u804A\u5DF2\u6838\u5BF9\uFF0C\u5DF2\u6062\u590D\u76D1\u542C\u3002");
            await this.reconcileSchedule(f, rows);
            if (epoch !== this.epoch) return;
            await this.observe(f, rows, receipt === true ? void 0 : receipt);
            if (epoch !== this.epoch) return;
            const b = this.batches.get(f.id);
            if (retry && retry === this.retrying.get(f.id)) {
              if (b) retry.at = 0;
              else this.retrying.delete(f.id);
            }
            if (b && !b.controller && b.due <= this.clock() && this.allowed(f.id)) this.generate(f.id, b);
            await this.runScheduled(f, rows);
          }
          if (this.feedCanRun()) await this.runFeed();
          if (this.active && !this.hasTarget() && !this.feedCanRun()) {
            this.cancelWork();
            this.status(
              "ready",
              this.state.autoReply ? "\u81EA\u52A8\u56DE\u590D\u5DF2\u5F00\u542F\uFF0C\u6B63\u5728\u7B49\u5F85\u6DFB\u52A0\u53EF\u56DE\u590D\u7684\u597D\u53CB\u6216\u7FA4\u804A\u3002" : "\u5F53\u524D\u4E0D\u5728\u81EA\u52A8\u5237\u6D41\u65F6\u95F4\u7A97\u5185\u3002"
            );
            await this.browser.release();
          }
          if (epoch === this.epoch) this.retries = 0;
        }
      } catch (e) {
        if (epoch !== this.epoch) return;
        if (e instanceof LoginRequired) return this.awaitLogin(e.kind);
        this.fail(e);
      }
    });
  }
}
export {
  Roam
};
