import { peerId } from "./browser.js";
import { restrictedAction, sensitive } from "./model.js";
import { day, digest, freshStats, initial, Notice, quiet, reason } from "./state.js";
import {
  firstReplyPrefix,
  formatReply,
  needsLogin
} from "./shared.js";
const minute = 6e4;
const restoreGrace = 6e3;
const optOut = /别再?自动回|不要自动回|停止自动回|别回了|别再发了|别用AI回/i;
class Roam {
  constructor(state, persist, browser, models, clock = Date.now) {
    this.state = state;
    this.persist = persist;
    this.browser = browser;
    this.models = models;
    this.clock = clock;
  }
  state;
  persist;
  browser;
  models;
  clock;
  phase = "stopped";
  note = "\u540E\u53F0\u6D4F\u89C8\u5668\u672A\u8FD0\u884C";
  checked = 0;
  logs = [];
  memory = /* @__PURE__ */ new Map();
  listening = /* @__PURE__ */ new Set();
  batches = /* @__PURE__ */ new Map();
  writes = Promise.resolve();
  jobs = Promise.resolve();
  epoch = 0;
  alive = true;
  active = false;
  // Only for the current browser takeover. Restarting DSH uses state.resume separately.
  resumeAfterTakeover = false;
  retries = 0;
  reconnectAt = 0;
  checkSince = 0;
  loginSeen = false;
  trial;
  today() {
    if (this.state.stats.day !== day(this.clock())) this.state.stats = freshStats(this.clock());
    return this.state.stats;
  }
  view() {
    const s = this.state;
    return structuredClone({
      phase: this.phase,
      note: this.note,
      resumeAfterTakeover: this.resumeAfterTakeover,
      account: s.accountName,
      revision: s.revision,
      settings: s.settings,
      friends: s.friends,
      stats: this.today(),
      checked: this.checked,
      logs: this.logs,
      uncertain: Object.keys(s.pending)
    });
  }
  log(message) {
    this.logs.unshift({ at: this.clock(), message });
    this.logs.length = Math.min(this.logs.length, 25);
  }
  logNoReply(action) {
    this.log(action === "human" ? "\u6B64\u6D88\u606F\u5EFA\u8BAE\u7531\u672C\u4EBA\u5904\u7406\u3002" : "\u672C\u8F6E\u672A\u56DE\u590D\u3002");
  }
  status(phase, note) {
    this.phase = phase;
    this.note = note;
  }
  save() {
    const copy = structuredClone(this.state);
    const write = this.writes.then(() => this.persist(copy));
    this.writes = write.catch(() => {
      this.stopNow();
      this.status("error", "\u4FDD\u5B58\u672C\u5730\u72B6\u6001\u5931\u8D25\uFF0C\u5DF2\u6682\u505C\u3002");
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
  stopNow() {
    this.epoch++;
    this.reconnectAt = 0;
    this.active = false;
    this.resumeAfterTakeover = false;
    this.state.resume = false;
    for (const id of this.batches.keys()) this.cancel(id);
    this.listening.clear();
    this.trial?.abort();
    this.trial = void 0;
  }
  allowed(id) {
    const f = this.state.friends.find((f2) => f2.id === id);
    return this.phase === "running" && this.active && !!f?.enabled && f.until <= this.clock() && !this.state.pending[id];
  }
  limit(id) {
    const s = this.state.settings;
    return quiet(s, this.clock()) || this.today().sent >= s.daily || (this.state.hourly[id] ?? []).filter((t) => this.clock() - t < 60 * minute).length >= s.hourly;
  }
  async boot() {
    if (this.state.resume && this.state.settings.restore && this.state.account) {
      this.active = true;
      try {
        await this.queue(async () => {
          this.assertConfigured();
          await this.models.check(this.state.settings);
          if (this.alive && this.active) await this.connect("background");
        });
      } catch (e) {
        this.fail(e);
      }
    }
  }
  async dispose() {
    this.alive = false;
    const resume = this.state.resume;
    this.stopNow();
    this.state.resume = resume;
    await this.queue(() => this.browser.close());
    await this.writes;
    this.memory.clear();
  }
  async control(op) {
    const login = needsLogin(this.phase, this.state.account);
    const takingOver = this.phase === "manualLogin" || this.phase === "manual";
    if (takingOver) {
      if (op === "pause") this.resumeAfterTakeover = false;
      if (op === "manual" || op === "pause") return;
      if (op === "start") throw new Notice("\u4F60\u6B63\u5728\u63A5\u7BA1\u6D4F\u89C8\u5668\uFF0C\u8BF7\u5148\u5173\u95ED\u4E13\u7528\u7A97\u53E3\u3002");
    }
    if (op === "connect" && (this.phase === "restoring" || this.phase === "running")) return;
    const resume = op === "manual" && this.phase === "running" && this.active || (op === "connect" || op === "manual") && this.resumeAfterTakeover;
    this.stopNow();
    this.resumeAfterTakeover = resume;
    const epoch = this.epoch;
    this.status(op === "stop" || op === "logout" ? "stopped" : "starting", "\u6B63\u5728\u5207\u6362\u8FD0\u884C\u72B6\u6001\u2026");
    return this.queue(async () => {
      if (epoch !== this.epoch) return;
      await this.save();
      try {
        if (op === "stop" || op === "logout") {
          await this.browser.close();
          if (op === "logout") {
            await this.browser.erase(this.state.directory);
            this.memory.clear();
            this.logs = [];
            this.checked = 0;
            const previous = this.state;
            this.state = { ...initial(), revision: previous.revision + 1 };
            await this.save();
          }
          this.status("stopped", op === "logout" ? "\u5DF2\u6E05\u9664\u672C\u673A\u767B\u5F55\u548C\u8D26\u53F7\u8BBE\u7F6E\u3002" : "\u5DF2\u505C\u6B62\uFF0C\u4FDD\u7559\u672C\u673A\u767B\u5F55\u3002");
        } else if (op === "pause") {
          await this.browser.release();
          if (!this.browser.alive()) this.status("stopped", "\u5DF2\u6682\u505C");
          else this.status("ready", "\u5DF2\u6682\u505C\uFF0C\u5F85\u53D1\u5185\u5BB9\u5DF2\u53D6\u6D88\u3002");
        } else if (op === "start") {
          this.assertConfigured();
          await this.models.check(this.state.settings);
          if (epoch !== this.epoch) return;
          this.active = true;
          await this.browser.release();
          if (this.browser.alive() && this.connected) await this.identify(true);
          else await this.connect("background");
        } else {
          this.retries = 0;
          if (login) await this.connect("manualLogin");
          else if (op === "manual") await this.connect("manual");
          else await this.connect(takingOver ? "restoring" : "background");
        }
      } catch (e) {
        if (epoch === this.epoch) {
          this.stopNow();
          this.status("error", reason(e));
        }
        throw e;
      }
    });
  }
  connected = false;
  hasEnabledFriend() {
    return this.state.friends.some((f) => f.enabled && !this.state.pending[f.id]);
  }
  assertConfigured() {
    if (!this.state.account) throw new Notice("\u8BF7\u5148\u5728\u4E13\u7528\u6D4F\u89C8\u5668\u4E2D\u767B\u5F55\u5E76\u786E\u8BA4\u8D26\u53F7\u3002");
    if (!this.hasEnabledFriend()) throw new Notice("\u8BF7\u5148\u542F\u7528\u81F3\u5C11\u4E00\u4F4D\u5DF2\u786E\u8BA4\u7684\u4E92\u5173\u597D\u53CB\u3002");
  }
  waitForWindowLogin() {
    this.resumeAfterTakeover = false;
    this.loginSeen = false;
    this.status("manualLogin", "\u8BF7\u5728\u4E13\u7528\u7A97\u53E3\u5B8C\u6210\u767B\u5F55\u548C\u9A8C\u8BC1\u3002");
  }
  async connect(mode) {
    const epoch = this.epoch;
    this.connected = false;
    if (mode === "restoring") this.status(mode, "\u6B63\u5728\u6062\u590D\u540E\u53F0\u8FDE\u63A5\u5E76\u6838\u5BF9\u8D26\u53F7\uFF0CAI \u56DE\u590D\u4ECD\u5904\u4E8E\u6682\u505C\u72B6\u6001\u3002");
    else this.status("starting", "\u6B63\u5728\u542F\u52A8\u4E13\u7528\u6D4F\u89C8\u5668\u2026");
    await this.browser.open(this.state.directory, mode === "manual" || mode === "manualLogin");
    if (epoch !== this.epoch) return;
    this.checkSince = this.clock();
    if (mode === "manualLogin") this.waitForWindowLogin();
    else if (mode === "manual") this.status(mode, "\u4F60\u53EF\u4EE5\u7EE7\u7EED\u4F7F\u7528\u4E13\u7528\u7A97\u53E3\u3002");
    else {
      this.connected = true;
      await this.identify(this.active);
    }
  }
  async awaitLogin(kind) {
    if (this.active) {
      this.stopNow();
      if (kind === "unconfirmed") await this.browser.release();
      await this.save();
    }
    if (kind === "unconfirmed") {
      if (this.phase !== "unconfirmed") this.checkSince = this.clock();
      this.status(kind, "\u5DF2\u68C0\u6D4B\u5230\u767B\u5F55\u4F1A\u8BDD\uFF0C\u6B63\u5728\u91CD\u8BD5\u6838\u5BF9\u6296\u97F3\u53F7\u3002\u4F60\u4E5F\u53EF\u4EE5\u6253\u5F00\u6D4F\u89C8\u5668\u67E5\u770B\u300C\u6211\u300D\u9875\u9762\u3002");
      return;
    }
    this.resumeAfterTakeover = false;
    this.connected = false;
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
      this.stopNow();
      this.memory.clear();
      await this.browser.close();
      this.status("error", "\u68C0\u6D4B\u5230\u8D26\u53F7\u53D8\u66F4\u3002\u8BF7\u5148\u6E05\u9664\u65E7\u8D26\u53F7\u6570\u636E\uFF0C\u518D\u91CD\u65B0\u767B\u5F55\u3002");
      await this.save();
      return;
    }
    if (this.state.account !== who.id || this.state.accountName !== who.label) {
      this.state.account = who.id;
      this.state.accountName = who.label;
      this.state.revision++;
      await this.save();
      if (epoch !== this.epoch) return;
    }
    this.checked = this.clock();
    if (this.resumeAfterTakeover) {
      await this.models.check(this.state.settings);
      if (epoch !== this.epoch) return;
      this.active = this.resumeAfterTakeover;
      this.resumeAfterTakeover = false;
    }
    if (this.active) {
      this.assertConfigured();
      this.status("running", "\u81EA\u52A8\u56DE\u590D\u5DF2\u542F\u7528\uFF0C\u4EC5\u5904\u7406\u6307\u5B9A\u597D\u53CB\u3002");
      this.state.resume = this.state.settings.restore;
      await this.save();
    } else this.status("ready", "\u540E\u53F0\u5DF2\u8FDE\u63A5\uFF0CAI \u56DE\u590D\u5DF2\u6682\u505C\u3002\u5F00\u542F\u540E\u53EA\u5904\u7406\u65B0\u6D88\u606F\u3002");
  }
  async configure(settings, revision) {
    if (this.state.revision !== revision) throw new Notice("\u914D\u7F6E\u5DF2\u66F4\u65B0\uFF0C\u8BF7\u5237\u65B0\u8BBE\u7F6E\u518D\u4FDD\u5B58\u3002");
    if (settings.model || settings.provider || settings.workspace) await this.models.check(settings);
    if (revision !== this.state.revision) throw new Notice("\u914D\u7F6E\u5DF2\u53D8\u66F4\uFF0C\u8BF7\u5237\u65B0\u3002");
    if (this.phase === "running" || this.active) await this.control("pause");
    if (revision !== this.state.revision) throw new Notice("\u914D\u7F6E\u5DF2\u53D8\u66F4\uFF0C\u8BF7\u5237\u65B0\u3002");
    if (settings.role !== this.state.settings.role || settings.workspace !== this.state.settings.workspace || settings.provider !== this.state.settings.provider || settings.model !== this.state.settings.model || settings.history !== this.state.settings.history) {
      this.memory.clear();
      this.state.positions = {};
    }
    this.resumeAfterTakeover = false;
    this.state.settings = settings;
    this.state.revision++;
    await this.save();
  }
  async add(link) {
    const id = peerId(link);
    const epoch = this.epoch;
    await this.queue(async () => {
      if (this.phase !== "ready" || !this.connected || !this.state.account)
        throw new Notice("\u8BF7\u5728\u4E13\u7528\u6D4F\u89C8\u5668\u4E2D\u767B\u5F55\uFF0C\u5F85\u540E\u53F0\u663E\u793A\u300C\u5DF2\u6682\u505C\u300D\u540E\u518D\u6DFB\u52A0\u597D\u53CB\u3002");
      if (this.state.friends.some((f) => f.id === id)) throw new Notice("\u6B64\u597D\u53CB\u5DF2\u6DFB\u52A0\u3002");
      await this.identify(true);
      if (epoch !== this.epoch || this.phase !== "ready") throw new Notice(this.note);
      const name = await this.browser.inspect(id);
      if (epoch !== this.epoch) return;
      this.state.friends.push({ name, id, enabled: false, until: 0 });
      await this.save();
    });
  }
  async friend(id, action) {
    const f = this.state.friends.find((f2) => f2.id === id);
    if (!f) throw new Notice("\u597D\u53CB\u4E0D\u5B58\u5728\u3002");
    this.cancel(id);
    this.listening.delete(id);
    if (action === "forget" || action === "remove") {
      this.memory.delete(id);
      delete this.state.positions[id];
    }
    if (action === "resolve") {
      delete this.state.pending[id];
      f.enabled = false;
    }
    if (action === "remove") {
      if (this.state.pending[id]) throw new Notice("\u8BF7\u5148\u6838\u5BF9\u672A\u786E\u8BA4\u7684\u53D1\u9001\u3002");
      this.state.friends = this.state.friends.filter((v) => v.id !== id);
    }
    if (action === "enable" || action === "disable") {
      f.enabled = action === "enable";
      f.until = 0;
    }
    if (!this.hasEnabledFriend()) this.resumeAfterTakeover = false;
    await this.save();
    await this.queue(() => this.browser.release(id));
  }
  async forgetAll() {
    for (const id of this.batches.keys()) this.cancel(id);
    this.memory.clear();
    this.state.positions = {};
    this.listening.clear();
    this.log("\u5DF2\u6E05\u7A7A\u5168\u90E8\u804A\u5929\u8BB0\u5FC6\u548C\u5F85\u53D1\u56DE\u590D\u3002");
    await this.save();
  }
  async trialReply(s, input) {
    if (this.trial) throw new Notice("\u8BD5\u804A\u6B63\u5728\u751F\u6210\u4E2D\u3002");
    const ctrl = this.trial = new AbortController();
    const state = this.state;
    try {
      this.today().calls++;
      const result = await this.models.reply(s, [], input, ctrl.signal, (n) => {
        if (this.state === state) this.today().tokens += n;
      });
      ctrl.signal.throwIfAborted();
      return result.action === "reply" ? { ...result, text: formatReply(firstReplyPrefix(s), result.text) } : result;
    } finally {
      if (this.trial === ctrl) this.trial = void 0;
      if (this.state === state) await this.save();
    }
  }
  remember(id, ...lines) {
    const n = this.state.settings.history;
    if (n) this.memory.set(id, [...this.memory.get(id) ?? [], ...lines].slice(-n));
  }
  markSeen(key) {
    this.state.seen = [...this.state.seen.slice(-999), key];
  }
  async observe(f, rows) {
    const { id } = f;
    if (!this.allowed(id)) return;
    const now = this.clock();
    const key = (r) => digest(this.state.account, id, r.id);
    const last = rows.length ? key(rows.at(-1)) : "empty";
    const previous = this.state.positions[id];
    const recheck = f.until > 0;
    const resuming = recheck || !this.listening.has(id);
    if (!resuming && previous?.last === last) return;
    this.listening.add(id);
    this.state.positions[id] = { last, at: now };
    if (!previous && !recheck) return this.save();
    const index = previous?.last === "empty" ? -1 : rows.findLastIndex((r) => key(r) === previous?.last);
    const gap = index < 0 && previous?.last !== "empty";
    const duration = this.state.settings.takeover * minute;
    const seen = new Set(this.state.seen);
    const fresh = [];
    let manualAt;
    let latestDated = 0;
    for (const [i, r] of rows.entries()) {
      const after = gap ? previous && r.time !== void 0 && r.time >= previous.at : i > index;
      const recent = recheck && r.side === "out" && r.time && r.time > now - duration && r.time <= now;
      if (!after && !recent) continue;
      const hash = key(r);
      if (seen.has(hash)) continue;
      seen.add(hash);
      if (after) fresh.push(r);
      if (r.side === "in") continue;
      if (r.time && r.time <= now) {
        latestDated = Math.max(latestDated, r.time);
        manualAt = latestDated;
      } else manualAt = now;
    }
    const historyOnly = resuming || gap || manualAt !== void 0;
    if (historyOnly) this.cancel(id);
    if (gap && previous) this.log("\u6D88\u606F\u5217\u8868\u53D1\u751F\u53D8\u5316\uFF0C\u5DF2\u91CD\u65B0\u5B9A\u4F4D\uFF0C\u4E0D\u8865\u53D1\u3002");
    if (recheck || !resuming && manualAt !== void 0) {
      f.until = manualAt !== void 0 && manualAt + duration > now ? manualAt + duration : 0;
      if (f.until)
        this.log(
          recheck ? "\u68C0\u6D4B\u5230\u65B0\u7684\u672C\u4EBA\u53D1\u8A00\uFF0C\u5DF2\u5EF6\u957F\u8BE5\u4F1A\u8BDD\u7684\u6682\u505C\u65F6\u95F4\u3002" : "\u68C0\u6D4B\u5230\u672C\u4EBA\u53D1\u8A00\u6216\u65B9\u5411\u4E0D\u660E\uFF0C\u5DF2\u6682\u505C\u8BE5\u4F1A\u8BDD\u3002"
        );
      else if (recheck) this.log("\u672C\u4EBA\u63A5\u7BA1\u5DF2\u7ED3\u675F\uFF0C\u8BE5\u4F1A\u8BDD\u5DF2\u6062\u590D\u81EA\u52A8\u56DE\u590D\u3002");
    }
    for (const r of fresh) {
      this.markSeen(key(r));
      if (r.side === "unknown") continue;
      if (r.side === "in" && optOut.test(r.text)) {
        this.cancel(id);
        f.enabled = false;
        f.until = 0;
        this.log("\u597D\u53CB\u8981\u6C42\u505C\u6B62\u81EA\u52A8\u56DE\u590D\uFF0C\u5DF2\u505C\u7528\u3002");
        break;
      }
      if (historyOnly) {
        if (r.text && r.text.length <= 1500 && !sensitive(r.text))
          this.remember(id, { who: r.side === "in" ? "\u597D\u53CB" : "\u672C\u8D26\u53F7\u624B\u52A8\u53D1\u9001", text: r.text });
        continue;
      }
      this.today().received++;
      if (!r.text || r.text.length > 1500 || this.limit(id) || r.time && now - r.time > 5 * minute) {
        this.cancel(id);
        this.log("\u5DF2\u8DF3\u8FC7\u975E\u6587\u5B57\u3001\u8FC7\u671F\u6216\u8D85\u51FA\u9650\u5236\u7684\u6D88\u606F\u3002");
        continue;
      }
      if (sensitive(r.text)) {
        this.cancel(id);
        this.logNoReply(restrictedAction(this.state.settings.role));
        continue;
      }
      const prev = this.batches.get(id);
      this.cancel(id);
      const started = prev?.started ?? now;
      const input = prev ? prev.input + "\n" + r.text : r.text;
      if (input.length > 3e3) continue;
      const context = prev?.context ?? this.memory.get(id) ?? [];
      this.remember(id, { who: "\u597D\u53CB", text: r.text });
      this.batches.set(id, {
        context,
        input,
        started,
        due: Math.min(started + 12e3, now + this.state.settings.merge * 1e3),
        anchor: r.id
      });
    }
    await this.save();
  }
  generate(id, b) {
    const epoch = this.epoch;
    const ctrl = b.controller = new AbortController();
    const valid = () => !ctrl.signal.aborted && epoch === this.epoch && this.alive && this.batches.get(id) === b;
    const s = this.state.settings;
    this.today().calls++;
    void this.models.reply(s, b.context, b.input, ctrl.signal, (n) => {
      if (valid()) this.today().tokens += n;
    }).then(
      (result) => this.queue(async () => {
        if (!valid() || !this.allowed(id)) return;
        try {
          await this.save();
          if (!valid() || !this.allowed(id)) return;
          if (result.action !== "reply" || this.limit(id) || sensitive(result.text)) {
            this.logNoReply(result.action === "reply" ? "skip" : result.action);
            return;
          }
          await this.deliver(id, b.anchor, result.text, valid);
        } finally {
          if (this.batches.get(id) === b) this.batches.delete(id);
        }
      })
    ).catch((e) => {
      if (epoch === this.epoch && !ctrl.signal.aborted && this.alive) this.fail(e);
    });
  }
  async deliver(id, anchor, body, current) {
    const s = this.state;
    const valid = () => current() && this.active && !this.limit(id) && s.friends.some((f) => f.id === id && f.enabled && f.until <= this.clock());
    await this.models.check(s.settings);
    const session = await this.browser.hasSession();
    if (!valid()) return;
    if (!session) return this.awaitLogin("login");
    s.pending[id] = digest(id, anchor);
    await this.save();
    try {
      const prefix = s.disclosed.includes(id) ? "" : firstReplyPrefix(s.settings);
      const text = formatReply(prefix, body);
      const ok = valid() && await this.browser.send(id, s.account, anchor, text, valid);
      if (ok) {
        this.markSeen(digest(s.account, id, ok));
        if (prefix) s.disclosed.push(id);
        this.today().sent++;
        s.hourly[id] = [...(s.hourly[id] ?? []).filter((t) => this.clock() - t < 60 * minute), this.clock()];
        if (current()) this.remember(id, { who: "\u6211", text: body });
        this.log("\u5DF2\u5728\u539F\u4F1A\u8BDD\u786E\u8BA4\u56DE\u590D\u3002");
      } else this.log("\u4F1A\u8BDD\u6216\u72B6\u6001\u53D1\u751F\u53D8\u5316\uFF0C\u5DF2\u53D6\u6D88\u65E7\u56DE\u590D\u3002");
      delete s.pending[id];
    } catch {
      this.log("\u53D1\u9001\u7ED3\u679C\u4E0D\u660E\uFF0C\u6682\u505C\u8BE5\u597D\u53CB\uFF0C\u8BF7\u4EBA\u5DE5\u6838\u5BF9\u3002");
      throw new Notice("\u672A\u786E\u8BA4\u53D1\u9001\u7ED3\u679C\uFF0C\u5DF2\u505C\u6B62\u8BE5\u4F1A\u8BDD\uFF0C\u4E0D\u4F1A\u91CD\u53D1\u3002");
    } finally {
      await this.save();
    }
  }
  fail(e) {
    this.stopNow();
    this.status("error", reason(e));
    this.log(this.note);
    void this.save().catch(() => {
    });
  }
  async tick() {
    return this.queue(async () => {
      if (!this.alive) return;
      const epoch = this.epoch;
      try {
        if (this.reconnectAt && this.clock() >= this.reconnectAt) {
          this.reconnectAt = 0;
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
            this.resumeAfterTakeover = false;
            await this.browser.close();
            this.status("error", "\u672A\u80FD\u4ECE\u4E2A\u4EBA\u4E3B\u9875\u6838\u5BF9\u6296\u97F3\u53F7\uFF0C\u5DF2\u505C\u6B62\u91CD\u8BD5\u3002\u8BF7\u68C0\u67E5\u7F51\u7EDC\u6216\u6253\u5F00\u6D4F\u89C8\u5668\u67E5\u770B\u300C\u6211\u300D\u9875\u9762\u3002");
            return;
          }
          await this.identify(this.phase === "restoring" && elapsed >= restoreGrace);
        } else if (this.phase === "ready" || this.phase === "running" && this.active) {
          if (!this.browser.alive()) throw new Error("closed");
          const session = await this.browser.hasSession();
          if (epoch !== this.epoch) return;
          if (!session) return await this.awaitLogin("login");
          if (this.phase === "ready") return;
          if (this.clock() - this.checked >= 6e4) {
            await this.models.check(this.state.settings);
            await this.identify(true);
          }
          for (const f of this.state.friends) {
            if (epoch !== this.epoch) return;
            if (!this.allowed(f.id)) {
              this.listening.delete(f.id);
              continue;
            }
            const rows = await this.browser.read(f.id, f.until > 0 || !this.listening.has(f.id));
            if (epoch !== this.epoch) return;
            await this.observe(f, rows);
            const b = this.batches.get(f.id);
            if (b && !b.controller && b.due <= this.clock() && this.allowed(f.id)) this.generate(f.id, b);
          }
          if (epoch === this.epoch) this.retries = 0;
        }
      } catch (e) {
        if (epoch !== this.epoch) return;
        if (this.active && !(e instanceof Notice) && this.retries < 3) {
          this.stopNow();
          this.active = true;
          this.reconnectAt = this.clock() + [5e3, 15e3, 6e4][this.retries++];
          this.status("starting", "\u8FDE\u63A5\u4E2D\u65AD\uFF0C\u7A0D\u540E\u91CD\u65B0\u8FDE\u63A5\u2026");
        } else this.fail(e);
      }
    });
  }
}
export {
  Roam
};
