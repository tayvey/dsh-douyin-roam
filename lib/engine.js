import { randomUUID } from "node:crypto";
import { latest, peerId } from "./browser.js";
import { restrictedAction, sensitive } from "./model.js";
import { day, digest, freshStats, initial, Notice, quiet, reason } from "./state.js";
import { firstReplyPrefix, formatReply } from "./shared.js";
const minute = 6e4;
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
  qr;
  checked = 0;
  logs = [];
  memory = /* @__PURE__ */ new Map();
  cursors = /* @__PURE__ */ new Map();
  batches = /* @__PURE__ */ new Map();
  drafts = /* @__PURE__ */ new Map();
  sent = /* @__PURE__ */ new Map();
  writes = Promise.resolve();
  jobs = Promise.resolve();
  epoch = 0;
  alive = true;
  active = false;
  retries = 0;
  reconnectAt = 0;
  loginSince = 0;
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
      account: s.accountName,
      qr: this.qr,
      revision: s.revision,
      settings: s.settings,
      friends: s.friends,
      stats: this.today(),
      checked: this.checked,
      logs: this.logs,
      uncertain: Object.keys(s.pending),
      drafts: s.settings.mode === "draft" ? [...this.drafts.values()].filter((d) => d.expires > this.clock()).map(({ anchor, ...d }) => d) : []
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
    this.qr = void 0;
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
    this.drafts.delete(id);
  }
  stopNow() {
    this.epoch++;
    this.reconnectAt = 0;
    this.active = false;
    this.state.resume = false;
    for (const id of this.batches.keys()) this.cancel(id);
    this.drafts.clear();
    this.cursors.clear();
    this.sent.clear();
    this.qr = void 0;
    this.trial?.abort();
    this.trial = void 0;
  }
  allowed(id) {
    const f = this.state.friends.find((f2) => f2.id === id);
    return this.phase === "running" && this.active && this.state.settings.mode !== "off" && !!f?.enabled && f.until <= this.clock() && !this.state.pending[id];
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
    const loggingIn = this.phase !== "unconfirmed" && (!this.state.account || ["login", "confirm", "verify", "manualLogin"].includes(this.phase));
    const takingOver = this.phase === "manualLogin" || this.phase === "manual";
    this.stopNow();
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
          if (op === "manual") await this.connect(loggingIn ? "manualLogin" : "manual");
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
  assertConfigured() {
    if (!this.state.account) throw new Notice("\u8BF7\u5148\u626B\u7801\u767B\u5F55\u5E76\u786E\u8BA4\u8D26\u53F7\u3002");
    if (this.state.settings.mode === "off") throw new Notice("\u8BF7\u5728\u56DE\u590D\u8BBE\u7F6E\u4E2D\u9009\u62E9\u8349\u7A3F\u6216\u81EA\u52A8\u56DE\u590D\u5E76\u4FDD\u5B58\u3002");
    if (!this.state.friends.some((f) => f.enabled && !this.state.pending[f.id]))
      throw new Notice("\u8BF7\u5148\u542F\u7528\u81F3\u5C11\u4E00\u4F4D\u5DF2\u786E\u8BA4\u7684\u4E92\u5173\u597D\u53CB\u3002");
  }
  async connect(mode) {
    const epoch = this.epoch;
    this.connected = false;
    if (mode === "restoring") this.status(mode, "\u6B63\u5728\u6062\u590D\u540E\u53F0\u5E76\u6838\u5BF9\u767B\u5F55\u8D26\u53F7\u2026");
    else this.status("starting", "\u6B63\u5728\u542F\u52A8\u4E13\u7528\u6D4F\u89C8\u5668\u2026");
    await this.browser.open(this.state.directory, mode === "manual" || mode === "manualLogin");
    if (epoch !== this.epoch) return;
    this.loginSince = this.clock();
    if (mode === "manualLogin") {
      this.status(
        mode,
        "\u8BF7\u5728\u4E13\u7528\u7A97\u53E3\u5B8C\u6210\u767B\u5F55\u6216\u9A8C\u8BC1\u3002\u5982\u518D\u6B21\u51FA\u73B0\u4E8C\u7EF4\u7801\uFF0C\u8BF7\u5728\u7A97\u53E3\u5185\u626B\u7801\u3002\u767B\u5F55\u6210\u529F\u540E\u7A97\u53E3\u4F1A\u81EA\u52A8\u5173\u95ED\u5E76\u6062\u590D\u540E\u53F0\u3002"
      );
    } else if (mode === "manual") {
      this.status(mode, "\u5DF2\u6682\u505C\u56DE\u590D\u3002\u5173\u95ED\u4E13\u7528\u7A97\u53E3\u6216\u70B9\u51FB\u300C\u6062\u590D\u540E\u53F0\u300D\u540E\uFF0C\u63D2\u4EF6\u4F1A\u91CD\u65B0\u6838\u5BF9\u8D26\u53F7\u3002");
    } else {
      this.connected = true;
      await this.identify(this.active);
    }
  }
  async identify(refresh) {
    const epoch = this.epoch;
    const who = await this.browser.identity(refresh);
    if (epoch !== this.epoch) return;
    if (this.phase === "restoring" && (who.kind === "login" || who.kind === "unconfirmed") && this.clock() - this.loginSince < 6e3)
      return;
    if (who.kind !== "ready") {
      if (this.phase === "running" || this.active) {
        this.stopNow();
        this.loginSince = this.clock();
        await this.browser.release();
        await this.save();
      }
      if (who.kind === "unconfirmed") {
        this.status(
          "unconfirmed",
          "\u6682\u65F6\u65E0\u6CD5\u4ECE\u4E2A\u4EBA\u4E3B\u9875\u6838\u5BF9\u6296\u97F3\u53F7\uFF0C\u6B63\u5728\u81EA\u52A8\u91CD\u8BD5\u3002\u4F60\u4E5F\u53EF\u4EE5\u6253\u5F00\u6D4F\u89C8\u5668\u67E5\u770B\u300C\u6211\u300D\u9875\u9762\u3002"
        );
      } else if (who.kind === "verify") {
        const method = who.method === "sms" ? "\u77ED\u4FE1\u9A8C\u8BC1" : "\u5B89\u5168\u9A8C\u8BC1";
        this.status("verify", `\u6296\u97F3\u9700\u8981${method}\u3002\u8BF7\u6253\u5F00\u4E13\u7528\u6D4F\u89C8\u5668\u5B8C\u6210\u9A8C\u8BC1\uFF0C\u767B\u5F55\u6210\u529F\u540E\u4F1A\u81EA\u52A8\u6062\u590D\u540E\u53F0\u3002`);
      } else if (who.kind === "confirm") {
        if (this.phase !== "confirm") this.loginSince = this.clock();
        this.status(
          "confirm",
          who.mobile ? "\u5DF2\u626B\u7801\uFF0C\u8BF7\u5728\u624B\u673A\u4E0A\u7684\u6296\u97F3 App \u786E\u8BA4\u767B\u5F55\u3002" : "\u6B63\u5728\u786E\u8BA4\u767B\u5F55\u7ED3\u679C\uFF0C\u8BF7\u7A0D\u5019\u3002"
        );
      } else {
        this.status(
          "login",
          who.qr ? "\u8BF7\u7528\u6296\u97F3\u626B\u7801\u5E76\u5728\u624B\u673A\u786E\u8BA4\u3002" : "\u6296\u97F3\u663E\u793A\u4E86\u767B\u5F55\u5165\u53E3\uFF0C\u6B63\u5728\u83B7\u53D6\u4E8C\u7EF4\u7801\u3002\u4E5F\u53EF\u4EE5\u6253\u5F00\u6D4F\u89C8\u5668\u767B\u5F55\u3002"
        );
        this.qr = who.qr;
      }
      return;
    }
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
    }
    this.checked = this.clock();
    if (this.active) {
      this.assertConfigured();
      this.status(
        "running",
        this.state.settings.mode === "draft" ? "\u4EC5\u751F\u6210\u8349\u7A3F\uFF0C\u7B49\u5F85\u4F60\u786E\u8BA4\u3002" : "\u81EA\u52A8\u56DE\u590D\u5DF2\u542F\u7528\uFF0C\u4EC5\u5904\u7406\u6307\u5B9A\u597D\u53CB\u3002"
      );
      this.state.resume = this.state.settings.restore;
      await this.save();
    } else this.status("ready", "\u8D26\u53F7\u5DF2\u767B\u5F55\uFF0C\u70B9\u51FB\u300C\u5F00\u59CB\u8FD0\u884C\u300D\u540E\u624D\u4F1A\u8BFB\u53D6\u6307\u5B9A\u4F1A\u8BDD\u3002");
  }
  async configure(settings, revision) {
    if (this.state.revision !== revision) throw new Notice("\u914D\u7F6E\u5DF2\u66F4\u65B0\uFF0C\u8BF7\u5237\u65B0\u8BBE\u7F6E\u518D\u4FDD\u5B58\u3002");
    if (settings.model || settings.provider || settings.workspace || settings.mode !== "off")
      await this.models.check(settings);
    if (revision !== this.state.revision) throw new Notice("\u914D\u7F6E\u5DF2\u53D8\u66F4\uFF0C\u8BF7\u5237\u65B0\u3002");
    if (this.phase === "running" || this.active) await this.control("pause");
    if (revision !== this.state.revision) throw new Notice("\u914D\u7F6E\u5DF2\u53D8\u66F4\uFF0C\u8BF7\u5237\u65B0\u3002");
    if (settings.role !== this.state.settings.role || settings.workspace !== this.state.settings.workspace || settings.provider !== this.state.settings.provider || settings.model !== this.state.settings.model || settings.history !== this.state.settings.history)
      this.memory.clear();
    this.state.settings = settings;
    this.state.revision++;
    await this.save();
  }
  async add(link) {
    const id = peerId(link);
    const epoch = this.epoch;
    await this.queue(async () => {
      if (this.phase !== "ready" || !this.connected || !this.state.account)
        throw new Notice("\u8BF7\u5728\u540E\u53F0\u767B\u5F55\u540E\u6682\u505C\u8FD0\u884C\uFF0C\u518D\u6DFB\u52A0\u597D\u53CB\u3002");
      if (this.state.friends.some((f) => f.id === id)) throw new Notice("\u6B64\u597D\u53CB\u5DF2\u6DFB\u52A0\u3002");
      const account = await this.browser.identity(true);
      if (account.kind !== "ready" || account.id !== this.state.account)
        throw new Notice("\u8BF7\u91CD\u65B0\u786E\u8BA4\u5F53\u524D\u767B\u5F55\u3002");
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
    this.cursors.delete(id);
    if (action === "forget" || action === "remove") this.memory.delete(id);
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
    await this.save();
    await this.queue(() => this.browser.release(id));
  }
  forgetAll() {
    for (const id of this.batches.keys()) this.cancel(id);
    this.memory.clear();
    this.drafts.clear();
    this.log("\u5DF2\u6E05\u7A7A\u672C\u6B21\u8FD0\u884C\u7684\u804A\u5929\u8BB0\u5FC6\u548C\u8349\u7A3F");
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
  async observe(id, rows) {
    if (!this.allowed(id)) return;
    const last = latest(rows);
    const old = this.cursors.get(id);
    this.cursors.set(id, last);
    if (!old || old === last) return;
    const index = old === "empty" ? -1 : rows.map((r) => r.id).lastIndexOf(old);
    if (index < 0 && old !== "empty") {
      this.cancel(id);
      this.log("\u6D88\u606F\u5217\u8868\u53D1\u751F\u53D8\u5316\uFF0C\u5DF2\u91CD\u65B0\u5B9A\u4F4D\uFF0C\u4E0D\u8865\u53D1\u3002");
      return;
    }
    for (const r of rows.slice(index + 1)) {
      const key = digest(this.state.account, id, r.id);
      if (this.state.seen.includes(key)) continue;
      this.state.seen = [...this.state.seen.slice(-999), key];
      if (r.side !== "in") {
        if (r.side === "out" && this.sent.get(id) === r.id) {
          this.sent.delete(id);
          continue;
        }
        this.cancel(id);
        const f = this.state.friends.find((f2) => f2.id === id);
        f.until = this.clock() + this.state.settings.takeover * minute;
        this.log("\u68C0\u6D4B\u5230\u672C\u4EBA\u53D1\u8A00\u6216\u65B9\u5411\u4E0D\u660E\uFF0C\u5DF2\u6682\u505C\u8BE5\u4F1A\u8BDD\u3002");
        await this.save();
        return;
      }
      this.today().received++;
      if (optOut.test(r.text)) {
        this.cancel(id);
        this.state.friends.find((f) => f.id === id).enabled = false;
        this.log("\u597D\u53CB\u8981\u6C42\u505C\u6B62\u81EA\u52A8\u56DE\u590D\uFF0C\u5DF2\u505C\u7528\u3002");
        await this.save();
        return;
      }
      if (!r.text || r.text.length > 1500 || this.limit(id) || r.time && this.clock() - r.time > 5 * minute) {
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
      const started = prev?.started ?? this.clock();
      const input = prev ? prev.input + "\n" + r.text : r.text;
      if (input.length > 3e3) continue;
      this.batches.set(id, {
        input,
        started,
        due: Math.min(started + 12e3, this.clock() + this.state.settings.merge * 1e3),
        anchor: r.id
      });
    }
    await this.save();
  }
  generate(id, b) {
    const epoch = this.epoch;
    const ctrl = b.controller = new AbortController();
    const valid = () => !ctrl.signal.aborted && this.allowed(id) && this.batches.get(id) === b && this.cursors.get(id) === b.anchor;
    const s = this.state.settings;
    this.today().calls++;
    void this.models.reply(s, this.memory.get(id) ?? [], b.input, ctrl.signal, (n) => {
      if (valid()) this.today().tokens += n;
    }).then(
      (result) => this.queue(async () => {
        if (!valid()) return;
        this.batches.delete(id);
        await this.save();
        if (result.action !== "reply" || this.limit(id)) {
          this.logNoReply(result.action === "reply" ? "skip" : result.action);
          return;
        }
        if (!this.allowed(id) || ctrl.signal.aborted || this.cursors.get(id) !== b.anchor) return;
        const d = {
          id: randomUUID(),
          peer: id,
          input: b.input,
          text: result.text,
          prefix: this.state.disclosed.includes(id) ? "" : firstReplyPrefix(s),
          expires: this.clock() + 5 * minute,
          anchor: b.anchor
        };
        this.drafts.set(id, d);
        if (s.mode === "auto") await this.deliver(d, d.text);
        else this.log("\u65B0\u8349\u7A3F\u5F85\u786E\u8BA4\u3002");
      })
    ).catch((e) => {
      if (epoch === this.epoch && !ctrl.signal.aborted && this.alive) this.fail(e);
    });
  }
  async draft(key, text) {
    return this.queue(async () => {
      const d = [...this.drafts.values()].find((d2) => d2.id === key);
      if (!d) throw new Notice("\u8349\u7A3F\u5DF2\u5931\u6548\u3002");
      if (text === void 0) this.drafts.delete(d.peer);
      else await this.deliver(d, text);
    });
  }
  async deliver(d, body) {
    const id = d.peer;
    const s = this.state;
    const epoch = this.epoch;
    const valid = () => this.alive && this.active && epoch === this.epoch && this.drafts.get(id) === d && this.clock() < d.expires && !this.limit(id) && s.friends.some((f) => f.id === id && f.enabled && f.until <= this.clock());
    if (!this.allowed(id) || !valid() || sensitive(body))
      throw new Notice("\u8349\u7A3F\u5DF2\u5931\u6548\u6216\u5305\u542B\u9700\u8981\u4EBA\u5DE5\u5904\u7406\u7684\u5185\u5BB9\u3002");
    await this.models.check(s.settings);
    if (!valid()) return;
    s.pending[id] = digest(id, d.anchor);
    await this.save();
    try {
      const text = formatReply(d.prefix, body);
      const ok = valid() && await this.browser.send(id, s.account, d.anchor, text, valid);
      if (ok) {
        this.sent.set(id, ok);
        if (d.prefix) s.disclosed.push(id);
        this.today().sent++;
        s.hourly[id] = [...(s.hourly[id] ?? []).filter((t) => this.clock() - t < 60 * minute), this.clock()];
        this.remember(id, { who: "\u597D\u53CB", text: d.input }, { who: "\u6211", text: body });
        this.log("\u5DF2\u5728\u539F\u4F1A\u8BDD\u786E\u8BA4\u56DE\u590D\u3002");
      } else this.log("\u4F1A\u8BDD\u6216\u72B6\u6001\u53D1\u751F\u53D8\u5316\uFF0C\u5DF2\u53D6\u6D88\u65E7\u56DE\u590D\u3002");
      delete s.pending[id];
    } catch {
      this.log("\u53D1\u9001\u7ED3\u679C\u4E0D\u660E\uFF0C\u6682\u505C\u8BE5\u597D\u53CB\uFF0C\u8BF7\u4EBA\u5DE5\u6838\u5BF9\u3002");
      throw new Notice("\u672A\u786E\u8BA4\u53D1\u9001\u7ED3\u679C\uFF0C\u5DF2\u505C\u6B62\u8BE5\u4F1A\u8BDD\uFF0C\u4E0D\u4F1A\u91CD\u53D1\u3002");
    } finally {
      this.drafts.delete(id);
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
    if (!this.alive) return;
    return this.queue(async () => {
      const epoch = this.epoch;
      try {
        if (this.reconnectAt && this.clock() >= this.reconnectAt) {
          this.reconnectAt = 0;
          await this.connect("background");
          return;
        }
        if (this.phase === "manualLogin" || this.phase === "manual") {
          const closed = !this.browser.alive();
          if (!closed && (this.phase === "manual" || !await this.browser.loginComplete())) return;
          if (epoch === this.epoch && this.alive) await this.connect("restoring");
        } else if (this.phase === "login" || this.phase === "confirm" || this.phase === "verify" || this.phase === "unconfirmed" || this.phase === "restoring") {
          if (this.phase === "verify") this.loginSince = this.clock();
          else if (this.clock() - this.loginSince > 18e4) {
            await this.browser.close();
            if (this.phase === "unconfirmed")
              this.status(
                "error",
                "\u672A\u80FD\u4ECE\u4E2A\u4EBA\u4E3B\u9875\u6838\u5BF9\u6296\u97F3\u53F7\uFF0C\u5DF2\u505C\u6B62\u91CD\u8BD5\u3002\u8BF7\u68C0\u67E5\u7F51\u7EDC\u6216\u6253\u5F00\u6D4F\u89C8\u5668\u67E5\u770B\u300C\u6211\u300D\u9875\u9762\u3002"
              );
            else
              this.status("stopped", "\u767B\u5F55\u8D85\u65F6\u3002\u82E5\u626B\u7801\u540E\u8FD8\u9700\u77ED\u4FE1\u6216\u5B89\u5168\u9A8C\u8BC1\uFF0C\u8BF7\u6253\u5F00\u6D4F\u89C8\u5668\u63A5\u7BA1\u5E76\u5728\u7A97\u53E3\u5185\u767B\u5F55\u3002");
            return;
          }
          await this.identify(false);
        } else if (this.phase === "running" && this.active) {
          if (!this.browser.alive()) throw new Error("closed");
          if (this.clock() - this.checked >= 6e4) {
            await this.models.check(this.state.settings);
            await this.identify(true);
          }
          for (const f of this.state.friends) {
            if (epoch !== this.epoch) return;
            if (!this.allowed(f.id)) {
              this.cursors.delete(f.id);
              continue;
            }
            const rows = await this.browser.read(f.id);
            if (epoch !== this.epoch) return;
            await this.observe(f.id, rows);
            const b = this.batches.get(f.id);
            if (b && !b.controller && b.due <= this.clock() && this.allowed(f.id)) this.generate(f.id, b);
            if ((this.drafts.get(f.id)?.expires ?? Infinity) <= this.clock()) this.drafts.delete(f.id);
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
