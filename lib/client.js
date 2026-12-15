window.__ModuleLoader__.load({ id: "dsh-douyin-roam", factory: (require) => { var module = { exports: {} }; var exports = module.exports;
"use strict";
var __create = Object.create;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getProtoOf = Object.getPrototypeOf;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __export = (target, all) => {
  for (var name2 in all)
    __defProp(target, name2, { get: all[name2], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toESM = (mod, isNodeMode, target) => (target = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(
  // If the importer is in node compatibility mode or this is not an ESM
  // file that has been converted to a CommonJS file using a Babel-
  // compatible transform (i.e. "__esModule" has not been set), then set
  // "default" to the CommonJS "module.exports" for node compatibility.
  isNodeMode || !mod || !mod.__esModule ? __defProp(target, "default", { value: mod, enumerable: true }) : target,
  mod
));
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

// src/client.tsx
var client_exports = {};
__export(client_exports, {
  Panel: () => Panel,
  apply: () => apply,
  inject: () => inject
});
module.exports = __toCommonJS(client_exports);
var React2 = __toESM(require("react"), 1);

// src/client/UpdateHeader.tsx
var React = __toESM(require("react"), 1);

// src/shared.ts
var name = "dsh-douyin-roam";
var route = "/api/" + name;
var defaults = {
  workspace: "",
  provider: "",
  model: "",
  effort: "",
  role: "owner",
  markFirstReply: true,
  persona: "\u4F60\u53EB\u5C0F\u6F2B\uFF0C\u968F\u548C\u3001\u6709\u597D\u5947\u5FC3\uFF0C\u50CF\u670B\u53CB\u4E00\u6837\u8BF4\u8BDD\u3002\u5BF9\u65B9\u5206\u4EAB\u8DA3\u4E8B\u65F6\u4E00\u8D77\u4E50\uFF0C\u5410\u69FD\u65F6\u5148\u542C\u542C\uFF0C\u4E0D\u6025\u7740\u7ED9\u5EFA\u8BAE\u3002\u901A\u5E38\u7528\u4E00\u4E24\u53E5\u77ED\u53E5\u63A5\u8BDD\uFF0C\u5076\u5C14\u5F00\u70B9\u5584\u610F\u7684\u73A9\u7B11\uFF0C\u4E0D\u5FC5\u6BCF\u6B21\u90FD\u8FFD\u95EE\u3002\u8868\u60C5\u9002\u91CF\uFF0C\u4E0D\u4E3B\u52A8\u81EA\u6211\u4ECB\u7ECD\uFF0C\u4E0D\u7528\u5BA2\u670D\u5F0F\u5F00\u573A\u767D\u6216\u843D\u6B3E\u3002",
  mode: "off",
  history: 12,
  merge: 4,
  quietFrom: "",
  quietTo: "",
  hourly: 12,
  daily: 60,
  takeover: 30,
  restore: false
};
var assistantLabel = "\uFF08AI \u52A9\u624B\u56DE\u590D\uFF09";
function firstReplyPrefix(settings) {
  return settings.role === "assistant" && settings.markFirstReply ? assistantLabel : "";
}
function formatReply(prefix, body) {
  return body.startsWith(prefix) ? body : prefix + body;
}
var states = {
  stopped: "\u5DF2\u505C\u6B62",
  starting: "\u8FDE\u63A5\u4E2D",
  restoring: "\u6838\u5BF9\u8D26\u53F7\u4E2D",
  unconfirmed: "\u8D26\u53F7\u5F85\u6838\u5BF9",
  login: "\u7B49\u5F85\u767B\u5F55",
  confirm: "\u7B49\u5F85\u786E\u8BA4",
  verify: "\u9700\u8981\u9A8C\u8BC1",
  ready: "\u5DF2\u6682\u505C",
  manualLogin: "\u7A97\u53E3\u767B\u5F55\u4E2D",
  manual: "\u624B\u52A8\u63A5\u7BA1",
  running: "\u540E\u53F0\u8FD0\u884C\u4E2D",
  error: "\u8FD0\u884C\u4E2D\u65AD"
};

// src/client/updates.ts
var currentVersion = "0.1.0-alpha.2";
var repository = "tayvey/" + name;
var api = "https://api.github.com/repos/" + repository;
var commitPattern = /^[0-9a-f]{40}$/;
var versionPattern = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-(alpha|beta|rc)\.(0|[1-9]\d*))?$/;
var previews = currentVersion.includes("-");
var pinnedGitHub = /^(?:github:|git@github\.com:|(?:git\+)?(?:https?|ssh|git):\/\/(?:git@)?github\.com\/)([^/#]+\/[^/#]+?)(?:\.git)?#[0-9a-f]{40}$/i;
var CheckError = class extends Error {
};
function parts(version) {
  const match = versionPattern.exec(version);
  if (!match) {
    throw new CheckError("\u6682\u65F6\u65E0\u6CD5\u8BC6\u522B GitHub \u4E0A\u7684\u7248\u672C\u53F7\u3002");
  }
  const [, major, minor, patch, stage = "stable", sequence = "0"] = match;
  const rank = ["alpha", "beta", "rc", "stable"].indexOf(stage);
  const values = [Number(major), Number(minor), Number(patch), rank, Number(sequence)];
  if (!values.every(Number.isSafeInteger)) throw new CheckError("\u7248\u672C\u53F7\u65E0\u6548\u3002");
  return values;
}
function compareVersions(version, installed) {
  const left = parts(version);
  const right = parts(installed);
  const first = left.findIndex((part, index) => part !== right[index]);
  return first === -1 ? 0 : left[first] - right[first];
}
async function github(path, signal, { raw = false, optional = false } = {}) {
  const response = await window.fetch(api + path, {
    signal,
    cache: "no-store",
    credentials: "omit",
    redirect: "error",
    referrerPolicy: "no-referrer",
    headers: { Accept: raw ? "application/vnd.github.raw+json" : "application/vnd.github+json" }
  });
  if (response.status === 404) {
    if (optional) return null;
    if (path.startsWith("/tags?"))
      throw new CheckError("\u6682\u65F6\u65E0\u6CD5\u8BBF\u95EE\u66F4\u65B0\u4ED3\u5E93 " + repository + "\uFF08GitHub 404\uFF09\u3002");
    if (path === "/git/ref/heads/main") throw new CheckError("\u66F4\u65B0\u4ED3\u5E93\u6682\u65E0\u6B63\u5F0F\u7248\u6216\u53EF\u7528\u7684 main \u5206\u652F\u3002");
  }
  if (response.status === 403 || response.status === 429) {
    throw new CheckError("GitHub \u6682\u65F6\u9650\u5236\u4E86\u8BBF\u95EE\uFF0C\u8BF7\u7A0D\u540E\u518D\u8BD5\u3002");
  }
  if (!response.ok) throw new CheckError("GitHub \u8FD4\u56DE HTTP " + response.status + "\uFF0C\u8BF7\u7A0D\u540E\u91CD\u8BD5\u3002");
  return response.json();
}
async function releaseTags(signal) {
  const versions = /* @__PURE__ */ new Map();
  for (let page = 1; ; page++) {
    const tags = await github("/tags?per_page=100&page=" + page, signal);
    if (!Array.isArray(tags)) throw new CheckError("\u65E0\u6CD5\u8BFB\u53D6 GitHub \u7248\u672C\u6807\u7B7E\u3002");
    for (const tag of tags) {
      if (typeof tag?.name !== "string") throw new CheckError("\u65E0\u6CD5\u8BC6\u522B GitHub \u7248\u672C\u6807\u7B7E\u3002");
      const version = tag.name.replace(/^v/, "");
      if (!versionPattern.test(version) || versions.has(version) || !previews && version.includes("-"))
        continue;
      if (typeof tag.commit?.sha !== "string" || !commitPattern.test(tag.commit.sha)) {
        throw new CheckError("\u65E0\u6CD5\u786E\u8BA4 GitHub \u4E0A\u7684\u7248\u672C\u63D0\u4EA4\u3002");
      }
      versions.set(version, { name: tag.name, version, sha: tag.commit?.sha });
    }
    if (tags.length < 100) break;
  }
  return [...versions.values()].sort((a, b) => compareVersions(b.version, a.version));
}
async function readNotes(tag, signal) {
  const release = await github("/releases/tags/" + tag.name, signal, { optional: true });
  if (release && release.tag_name !== tag.name) throw new CheckError("\u66F4\u65B0\u8BF4\u660E\u4E0E\u6240\u9009\u7248\u672C\u4E0D\u4E00\u81F4\u3002");
  if (typeof release?.body === "string" && release.body.trim()) return release.body.trim();
  const ref = await github("/git/ref/tags/" + tag.name, signal);
  if (ref?.object?.type === "commit") {
    if (ref.object.sha !== tag.sha) throw new CheckError("\u7248\u672C\u6807\u7B7E\u5DF2\u53D8\u66F4\uFF0C\u8BF7\u91CD\u65B0\u68C0\u67E5\u66F4\u65B0\u3002");
    return "";
  }
  if (ref?.object?.type !== "tag" || !commitPattern.test(ref.object.sha)) {
    throw new CheckError("\u65E0\u6CD5\u8BFB\u53D6\u7248\u672C\u6807\u7B7E\u3002");
  }
  const annotation = await github("/git/tags/" + ref.object.sha, signal);
  if (annotation?.tag !== tag.name || annotation.object?.type !== "commit" || annotation.object.sha !== tag.sha) {
    throw new CheckError("\u7248\u672C\u6807\u7B7E\u5DF2\u53D8\u66F4\uFF0C\u8BF7\u91CD\u65B0\u68C0\u67E5\u66F4\u65B0\u3002");
  }
  const text = typeof annotation.message === "string" ? annotation.message.trim() : "";
  const [title, ...body] = text.split(/\r?\n/);
  return title === name + " " + tag.name || title === tag.name ? body.join("\n").trim() : text;
}
var reinstall = "\u5F53\u524D\u5B89\u88C5\u65B9\u5F0F\u4E0D\u652F\u6301\u76F4\u63A5\u66F4\u65B0\u3002\u8BF7\u590D\u5236\u65B0\u7248\u5730\u5740\uFF0C\u4FDD\u5B58\u8BBE\u7F6E\u5E76\u505C\u6B62\u540E\u53F0\uFF0C\u5728\u300C\u63D2\u4EF6\u300D\u4E2D\u5378\u8F7D\u65E7\u7248\u540E\u91CD\u65B0\u5B89\u88C5\u3002";
function createUpdates(manager) {
  let state = { phase: "idle", message: "" };
  const listeners = /* @__PURE__ */ new Set();
  const lifetime = new AbortController();
  let cached;
  function publish(next) {
    if (lifetime.signal.aborted) return;
    state = next;
    for (const listener of listeners) listener();
  }
  function message(text) {
    publish({ phase: "message", message: text });
  }
  async function latest() {
    const signal = AbortSignal.any([lifetime.signal, AbortSignal.timeout(1e4)]);
    const tags = await releaseTags(signal);
    const tag = tags[0];
    let sha = tag?.sha;
    if (!tag) {
      const ref = await github("/git/ref/heads/main", signal);
      if (ref?.object?.type === "commit") sha = ref.object.sha;
    }
    if (typeof sha !== "string" || !commitPattern.test(sha)) {
      throw new CheckError("\u65E0\u6CD5\u786E\u8BA4 GitHub \u4E0A\u7684\u6700\u65B0\u63D0\u4EA4\u3002");
    }
    const spec = "github:" + repository + "#" + sha;
    const source = !tag ? "main" : tag.version.includes("-") ? "\u9884\u53D1\u5E03\u7248" : "\u6B63\u5F0F\u7248";
    if (cached?.spec !== spec) {
      const pkg = await github("/contents/package.json?ref=" + sha, signal, { raw: true });
      if (pkg?.name !== name || typeof pkg.version !== "string" || typeof pkg.dsh?.bundle?.patch !== "string" || !pkg.dsh.bundle.patch.trim()) {
        throw new CheckError("GitHub \u4E0A\u7684\u63D2\u4EF6\u4FE1\u606F\u4E0D\u5B8C\u6574\uFF0C\u8BF7\u7A0D\u540E\u91CD\u8BD5\u3002");
      }
      parts(pkg.version);
      cached = { spec, version: pkg.version };
    }
    if (tag && tag.version !== cached.version) throw new CheckError("\u7248\u672C\u6807\u7B7E\u4E0E\u63D2\u4EF6\u7248\u672C\u4E0D\u4E00\u81F4\uFF0C\u5DF2\u505C\u6B62\u66F4\u65B0\u3002");
    if (!previews && cached.version.includes("-")) throw new CheckError("\u6682\u65E0\u53EF\u7528\u7684\u6B63\u5F0F\u7248\u3002");
    return { ...cached, source, tags };
  }
  async function loadNotes(tag, cancelled) {
    const signal = AbortSignal.any([lifetime.signal, cancelled, AbortSignal.timeout(1e4)]);
    try {
      return { text: await readNotes(tag, signal) };
    } catch (error) {
      return { error: error instanceof CheckError ? error.message : "\u8BFB\u53D6\u66F4\u65B0\u5185\u5BB9\u5931\u8D25\uFF0C\u8BF7\u68C0\u67E5\u7F51\u7EDC\u540E\u91CD\u8BD5\u3002" };
    }
  }
  async function check() {
    if (state.phase === "checking" || state.phase === "installing" || lifetime.signal.aborted) return;
    publish({ phase: "checking", message: "\u6B63\u5728\u68C0\u67E5\u66F4\u65B0\u2026" });
    let release;
    try {
      release = await latest();
      if (compareVersions(release.version, currentVersion) <= 0) {
        return publish({
          phase: "current",
          release,
          message: release.version === currentVersion ? "\u5DF2\u662F\u6700\u65B0\u7248\u672C \xB7 " + release.source : "\u5F53\u524D\u7248\u672C\u9AD8\u4E8E " + release.source + " v" + release.version + "\uFF0C\u65E0\u9700\u66F4\u65B0\u3002"
        });
      }
    } catch (error) {
      return message(
        error instanceof CheckError ? error.message : "\u68C0\u67E5\u66F4\u65B0\u5931\u8D25\uFF0C\u8BF7\u68C0\u67E5\u7F51\u7EDC\u548C GitHub \u4EE3\u7406\u540E\u91CD\u8BD5\u3002"
      );
    }
    try {
      if (lifetime.signal.aborted) return;
      const service = manager();
      const result = await service?.listBundles({ names: [name] });
      const bundle = result?.ok && result.value.find((item) => item.name === name);
      if (bundle && bundle.version && bundle.version !== currentVersion) {
        return message("\u5DF2\u5B89\u88C5\u7684\u7248\u672C\u4E0E\u5F53\u524D\u8FD0\u884C\u7248\u672C\u4E0D\u540C\uFF0C\u8BF7\u91CD\u542F DSH \u540E\u518D\u68C0\u67E5\u3002");
      }
      if (service && bundle && bundle.version === currentVersion && bundle.update === "git" && pinnedGitHub.exec(bundle.source ?? "")?.[1] === repository && typeof service.updateBundle === "function") {
        return publish({ phase: "available", release, message: "DSH \u5B89\u88C5\u66F4\u65B0\u65F6\u53EF\u80FD\u4F1A\u6682\u65F6\u5173\u95ED\u8BBE\u7F6E\u9875\u3002" });
      }
      if (bundle) return publish({ phase: "manual", release, message: reinstall });
    } catch {
    }
    publish({
      phase: "manual",
      release,
      message: "\u5F53\u524D\u65E0\u6CD5\u4F7F\u7528\u63D2\u4EF6\u7BA1\u7406\u5668\u66F4\u65B0\uFF0C\u8BF7\u5728\u6709\u7BA1\u7406\u6743\u9650\u7684 DSH \u4E2D\u7528\u4E0B\u65B9\u5730\u5740\u91CD\u65B0\u5B89\u88C5\u3002"
    });
  }
  async function install(stopBrowser) {
    if (state.phase !== "available" || lifetime.signal.aborted) return;
    const { release } = state;
    publish({ phase: "installing", message: "\u6B63\u5728\u5B89\u88C5 v" + release.version + "\uFF0C\u8BF7\u7A0D\u5019\u2026" });
    try {
      const service = manager();
      if (!service?.updateBundle) return publish({ phase: "manual", release, message: reinstall });
      if (stopBrowser) {
        const stopped = await stopBrowser().catch(() => false);
        if (lifetime.signal.aborted) return;
        if (!stopped)
          return publish({
            phase: "available",
            release,
            message: "\u672A\u80FD\u505C\u6B62\u540E\u53F0\uFF0C\u5DF2\u53D6\u6D88\u66F4\u65B0\u3002\u8BF7\u5148\u70B9\u51FB\u300C\u505C\u6B62\u300D\u518D\u8BD5\u3002"
          });
      }
      const answer = await service.updateBundle(name, release.version, { spec: release.spec });
      if (!answer.ok) return message("\u672A\u80FD\u786E\u8BA4\u66F4\u65B0\u7ED3\u679C\uFF0C\u8BF7\u5728\u300C\u63D2\u4EF6\u300D\u4E2D\u67E5\u770B\u5B89\u88C5\u72B6\u6001\u3002");
      const { step, result, restore } = answer.value;
      if (step === "install" && result.application === "restart-required") {
        return message("\u5DF2\u5B89\u88C5 v" + release.version + "\uFF0C\u8BF7\u5B8C\u5168\u9000\u51FA\u5E76\u91CD\u542F DSH\u3002");
      }
      if (step === "install" && result.application === "applied") {
        return message("\u5DF2\u5B89\u88C5 v" + release.version + "\u3002\u82E5\u7248\u672C\u53F7\u672A\u5237\u65B0\uFF0C\u8BF7\u91CD\u542F DSH\u3002");
      }
      if (restore?.application === "applied" || restore?.application === "restart-required") {
        return message("\u66F4\u65B0\u5931\u8D25\uFF0CDSH \u5DF2\u6062\u590D\u65E7\u7248\u3002\u8BF7\u91CD\u542F\u540E\u518D\u8BD5\u3002");
      }
      if (restore)
        return publish({
          phase: "manual",
          release,
          message: "\u66F4\u65B0\u5931\u8D25\uFF0CDSH \u672A\u80FD\u6062\u590D\u65E7\u7248\u3002\u8BF7\u5728\u300C\u63D2\u4EF6\u300D\u4E2D\u68C0\u67E5\u5B89\u88C5\u72B6\u6001\uFF0C\u4F7F\u7528\u4E0B\u65B9\u5730\u5740\u91CD\u65B0\u5B89\u88C5\u3002"
        });
      if (result.failedAt === "spec-host") return message("DSH \u65E0\u6CD5\u8BBF\u95EE GitHub\uFF0C\u8BF7\u68C0\u67E5 Git \u4EE3\u7406\u540E\u91CD\u8BD5\u3002");
      publish({
        phase: "manual",
        release,
        message: "\u66F4\u65B0\u672A\u5B8C\u6210\uFF0C\u8BF7\u5148\u5728\u300C\u63D2\u4EF6\u300D\u4E2D\u68C0\u67E5\u5B89\u88C5\u72B6\u6001\uFF0C\u5FC5\u8981\u65F6\u7528\u4E0B\u65B9\u5730\u5740\u91CD\u65B0\u5B89\u88C5\u3002"
      });
    } catch {
      message("\u66F4\u65B0\u8FDE\u63A5\u4E2D\u65AD\uFF0C\u8BF7\u5728\u300C\u63D2\u4EF6\u300D\u4E2D\u67E5\u770B\u5B89\u88C5\u72B6\u6001\u3002");
    }
  }
  return {
    getSnapshot: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    check,
    install,
    loadNotes,
    dispose() {
      lifetime.abort();
      listeners.clear();
    }
  };
}

// src/client/UpdateHeader.tsx
function Notes({ tags, updates }) {
  const id = React.useId();
  const [open, setOpen] = React.useState(false);
  const [tag, setTag] = React.useState(tags[0]);
  const [cache, setCache] = React.useState({});
  const notes = cache[tag.name];
  React.useEffect(() => {
    if (!open || notes) return;
    const request = new AbortController();
    void updates.loadNotes(tag, request.signal).then((result) => {
      if (!request.signal.aborted) setCache((previous) => ({ ...previous, [tag.name]: result }));
    });
    return () => request.abort();
  }, [open, notes, tag, updates]);
  return /* @__PURE__ */ React.createElement(React.Fragment, null, /* @__PURE__ */ React.createElement(
    "button",
    {
      type: "button",
      className: "notes-toggle",
      "aria-controls": id,
      "aria-expanded": open,
      onClick: () => setOpen(!open)
    },
    open ? "\u6536\u8D77\u66F4\u65B0\u5185\u5BB9" : "\u67E5\u770B\u66F4\u65B0\u5185\u5BB9"
  ), /* @__PURE__ */ React.createElement("div", { hidden: !open, id, className: "release-notes" }, open && /* @__PURE__ */ React.createElement(React.Fragment, null, tags.length === 1 ? /* @__PURE__ */ React.createElement("strong", null, "v", tag.version) : /* @__PURE__ */ React.createElement(
    "select",
    {
      "aria-label": "\u66F4\u65B0\u5185\u5BB9\u7248\u672C",
      value: tag.name,
      onChange: (e) => setTag(tags[e.currentTarget.selectedIndex])
    },
    tags.map((item) => /* @__PURE__ */ React.createElement("option", { key: item.name, value: item.name }, "v", item.version, item.version === currentVersion ? "\uFF08\u5F53\u524D\uFF09" : item === tags[0] ? "\uFF08\u6700\u65B0\uFF09" : ""))
  ), /* @__PURE__ */ React.createElement("div", { role: "status" }, !notes ? "\u6B63\u5728\u8BFB\u53D6\u66F4\u65B0\u5185\u5BB9\u2026" : "error" in notes ? /* @__PURE__ */ React.createElement(React.Fragment, null, notes.error, " ", /* @__PURE__ */ React.createElement("button", { type: "button", onClick: () => setCache({ ...cache, [tag.name]: void 0 }) }, "\u91CD\u8BD5")) : notes.text || "\u6B64\u7248\u672C\u6682\u65E0\u66F4\u65B0\u8BF4\u660E\u3002"))));
}
function UpdateHeader({ updates, state, phase, busy, changed, stop }) {
  const [copyStatus, setCopyStatus] = React.useState("");
  const checking = state.phase === "checking" || state.phase === "installing";
  React.useEffect(() => {
    void updates.check();
  }, [updates]);
  const check = () => {
    setCopyStatus("");
    void updates.check();
  };
  const copy = async (spec) => {
    try {
      await window.navigator.clipboard.writeText(spec);
      setCopyStatus("\u5DF2\u590D\u5236");
    } catch {
      setCopyStatus("\u8BF7\u624B\u52A8\u590D\u5236\u4E0B\u65B9\u5730\u5740");
    }
  };
  return /* @__PURE__ */ React.createElement("header", { className: "updates" }, /* @__PURE__ */ React.createElement("div", { className: "bar" }, /* @__PURE__ */ React.createElement("h2", null, "\u6296\u97F3\u6F2B\u6E38"), /* @__PURE__ */ React.createElement("small", { className: "grow", "aria-label": "\u5F53\u524D\u7248\u672C " + currentVersion }, "v", currentVersion), /* @__PURE__ */ React.createElement(
    "span",
    {
      className: "tag " + (phase === "running" ? "success" : ["verify", "error"].includes(phase) ? "danger" : "")
    },
    states[phase]
  ), /* @__PURE__ */ React.createElement("button", { type: "button", disabled: checking, onClick: check }, "\u68C0\u67E5\u66F4\u65B0")), (state.phase === "available" || state.phase === "manual") && /* @__PURE__ */ React.createElement("div", { className: "bar new-release" }, /* @__PURE__ */ React.createElement("strong", { className: "grow", role: "status" }, "\u53D1\u73B0\u65B0\u7248\u672C v", state.release.version, " \xB7 ", state.release.source), state.phase === "available" ? /* @__PURE__ */ React.createElement(
    "button",
    {
      type: "button",
      className: "main",
      disabled: busy || changed,
      onClick: () => void updates.install(phase === "stopped" ? void 0 : stop)
    },
    "\u66F4\u65B0\u81F3 v",
    state.release.version
  ) : /* @__PURE__ */ React.createElement("button", { type: "button", onClick: () => void copy(state.release.spec) }, copyStatus || "\u590D\u5236\u5B89\u88C5\u5730\u5740")), /* @__PURE__ */ React.createElement("div", { className: "bar" }, /* @__PURE__ */ React.createElement("small", { role: "status" }, state.message), "release" in state && state.release.tags.length > 0 && /* @__PURE__ */ React.createElement(Notes, { key: state.release.spec, tags: state.release.tags, updates })), state.phase === "available" && changed && /* @__PURE__ */ React.createElement("p", null, "\u8BF7\u5148\u4FDD\u5B58\u8BBE\u7F6E\u6216\u653E\u5F03\u66F4\u6539\uFF0C\u518D\u5B89\u88C5\u66F4\u65B0\u3002"), state.phase === "available" && phase !== "stopped" && /* @__PURE__ */ React.createElement("p", null, "\u66F4\u65B0\u4F1A\u505C\u6B62\u540E\u53F0\u5E76\u6E05\u9664\u672A\u53D1\u56DE\u590D\uFF0C\u4FDD\u7559\u672C\u673A\u767B\u5F55\u3002\u66F4\u65B0\u540E\u8BF7\u624B\u52A8\u6062\u590D\u8FD0\u884C\u3002"), state.phase === "manual" && /* @__PURE__ */ React.createElement("code", null, state.release.spec));
}

// src/client.tsx
async function call(body) {
  const res = await window.fetch(new URL(route.slice(1), document.baseURI), {
    cache: "no-store",
    mode: "same-origin",
    ...body ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : {}
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || "\u64CD\u4F5C\u5931\u8D25");
  return data;
}
var css = `
.dy-roam{--line:var(--dsw-alias-border-l2,#8893a439);--soft:color-mix(in srgb,currentColor 4%,transparent);--mute:var(--dsw-alias-label-secondary,#828894);--act:var(--dsw-alias-accent-primary,#3569de);font-size:13px;line-height:1.6;max-width:740px;overflow-wrap:anywhere;padding-bottom:30px}
.dy-roam *{box-sizing:border-box}
.dy-roam h2,.dy-roam h3,.dy-roam p{margin:0}
.dy-roam h2{font-size:19px;font-weight:600}.dy-roam h3,.dy-roam summary{font-size:14px;font-weight:600}
.dy-roam .bar{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.dy-roam .grow{flex:1 1 auto;min-width:0}
.dy-roam .box{margin:14px 0;border:1px solid var(--line);border-radius:14px;padding:16px;display:grid;gap:12px}
.dy-roam .grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(200px,100%),1fr));gap:12px}
.dy-roam .row{border-top:1px solid var(--line);padding-top:12px}
.dy-roam .muted,.dy-roam small{font-size:12px;color:var(--mute);font-weight:400}
.dy-roam button,.dy-roam input,.dy-roam textarea,.dy-roam select{color:inherit;font:inherit;background:transparent;border:1px solid var(--line);border-radius:8px;padding:7px 10px;max-width:100%;min-width:0}
.dy-roam label{display:grid;gap:4px;min-width:0}
.dy-roam input:not([type=checkbox]),.dy-roam select,.dy-roam textarea{width:100%;background:var(--soft)}
.dy-roam input[type=checkbox]{accent-color:var(--act);width:16px;height:16px;margin:0}
.dy-roam select option{background:Canvas;color:CanvasText}
.dy-roam button,.dy-roam summary{cursor:pointer}
.dy-roam button:hover:not(:disabled){border-color:var(--act)}
.dy-roam button:disabled{opacity:.48;cursor:default}
.dy-roam .main{background:var(--act);border-color:transparent;color:white;font-weight:500}
.dy-roam .danger{color:#d84c4c}
.dy-roam .tag{display:inline-flex;align-items:center;gap:6px;border-radius:16px;background:var(--soft);padding:3px 10px;font-size:12px}
.dy-roam .tag:before{display:block;content:'';width:7px;height:7px;background:currentColor;border-radius:50%}
.dy-roam .success{color:#13a178}
.dy-roam textarea{resize:vertical;line-height:1.65}
.dy-roam .numbers{display:flex;justify-content:space-between;flex-wrap:wrap;gap:10px;padding:12px 16px;background:var(--soft);border-radius:10px}
.dy-roam .numbers strong{display:block;font-size:17px;font-variant-numeric:tabular-nums}
.dy-roam .bubble{background:var(--soft);padding:10px 14px;border-radius:10px;white-space:pre-wrap;user-select:text}
.dy-roam details[open]>summary{margin-bottom:12px}
.dy-roam .notice{position:sticky;top:0;z-index:1;background:Canvas;color:CanvasText;border:1px solid var(--line);border-radius:9px;margin-top:8px;padding:10px}
.dy-roam .qr{display:block;background:white;border:10px solid white;border-radius:8px;max-width:185px;margin:auto}
.dy-roam .verification{padding:10px 12px;border-left:3px solid #d98c22;border-radius:6px;background:color-mix(in srgb,#d98c22 10%,transparent)}
.dy-roam .updates{display:grid;gap:5px}
.dy-roam .updates button{padding:4px 10px}
.dy-roam .new-release{margin-top:5px}
.dy-roam .updates .notes-toggle{color:var(--act);border:0;padding:0;font-size:12px}
.dy-roam .release-notes,.dy-roam .updates code{padding:10px 12px;border:1px solid var(--line);border-radius:9px;flex:0 0 100%;min-width:0}
.dy-roam .release-notes select{width:auto;padding:3px 8px}
.dy-roam .release-notes [role=status]{margin-top:6px;white-space:pre-wrap;max-height:240px;overflow:auto;user-select:text}
.dy-roam .updates code{user-select:all;font-size:12px;background:var(--soft)}
`;
var time = (t) => new Date(t).toLocaleTimeString("zh-CN", { hour12: false });
function Icon({ size = 18, active }) {
  return /* @__PURE__ */ React2.createElement(
    "svg",
    {
      width: size,
      height: size,
      viewBox: "0 0 24 24",
      "aria-hidden": "true",
      fill: "none",
      stroke: "currentColor",
      strokeWidth: active ? 2 : 1.7,
      strokeLinecap: "round",
      strokeLinejoin: "round"
    },
    /* @__PURE__ */ React2.createElement("path", { d: "M21 11a9 9 0 0 1-9 9H4l1.6-3A9 9 0 1 1 21 11Z" }),
    /* @__PURE__ */ React2.createElement("path", { d: "M9 13v-3m3 5V7m3 6v-3" })
  );
}
function DraftCard({ draft, peer, run, busy }) {
  const [text, set] = React2.useState(draft.text);
  return /* @__PURE__ */ React2.createElement("div", { className: "row" }, /* @__PURE__ */ React2.createElement("strong", null, peer), " ", /* @__PURE__ */ React2.createElement("small", null, time(draft.expires), " \u524D\u6709\u6548"), /* @__PURE__ */ React2.createElement("div", { className: "bubble" }, draft.input), /* @__PURE__ */ React2.createElement(
    "textarea",
    {
      "aria-label": "\u7F16\u8F91\u56DE\u590D\u7ED9" + peer,
      rows: 3,
      value: text,
      maxLength: 300,
      onChange: (e) => set(e.target.value)
    }
  ), draft.prefix && text.trim() && /* @__PURE__ */ React2.createElement("div", null, /* @__PURE__ */ React2.createElement("small", null, "\u53D1\u9001\u9884\u89C8"), /* @__PURE__ */ React2.createElement("div", { className: "bubble", "aria-label": "\u53D1\u9001\u9884\u89C8" }, formatReply(draft.prefix, text.trim()))), /* @__PURE__ */ React2.createElement("div", { className: "bar" }, /* @__PURE__ */ React2.createElement("button", { disabled: busy, onClick: () => run({ op: "draft", key: draft.id }) }, "\u4E22\u5F03"), /* @__PURE__ */ React2.createElement(
    "button",
    {
      disabled: busy || !text.trim(),
      className: "main",
      onClick: () => run({ op: "draft", key: draft.id, text })
    },
    "\u786E\u8BA4\u53D1\u9001\u7ED9 ",
    peer
  )));
}
function Panel({ updates }) {
  const updateState = React2.useSyncExternalStore(updates.subscribe, updates.getSnapshot);
  const installing = updateState.phase === "installing";
  const [v, view] = React2.useState();
  const [s, edit] = React2.useState({ ...defaults });
  const revision = React2.useRef(-1);
  const dirty = React2.useRef(false);
  const [cat, catalog] = React2.useState({ workspaces: [], models: [] });
  const [efforts, setEfforts] = React2.useState([]);
  const [error, report] = React2.useState("");
  const [message, notify] = React2.useState("");
  const [busy, loading] = React2.useState(false);
  const [link, setLink] = React2.useState("");
  const [input, question] = React2.useState("");
  const [answer, reply] = React2.useState("");
  React2.useEffect(() => reply(""), [s.role, s.markFirstReply]);
  const [confirmLogout, confirm] = React2.useState(false);
  const [consent, consented] = React2.useState(false);
  const sequence = React2.useRef(0);
  const accept = (data, reset = false) => {
    view(data);
    if (reset || !dirty.current && revision.current !== data.revision) {
      dirty.current = false;
      edit(data.settings);
      revision.current = data.revision;
    }
  };
  const update = (k, value) => {
    dirty.current = true;
    edit((prev) => ({ ...prev, [k]: value }));
    notify("");
  };
  const refresh = () => call({ op: "catalog" }).then(catalog).catch((e) => report(e.message));
  React2.useEffect(() => {
    let done = false, timer;
    const poll = async () => {
      const current = sequence.current;
      try {
        const data = await call();
        if (!done && current === sequence.current) accept(data);
      } catch {
        if (!done) report("\u6682\u65F6\u65E0\u6CD5\u8FDE\u63A5 DSH \u5BBF\u4E3B\uFF0C\u8BF7\u68C0\u67E5\u63D2\u4EF6\u662F\u5426\u5DF2\u52A0\u8F7D\u3002");
      }
      if (!done) timer = window.setTimeout(poll, 2e3);
    };
    void poll();
    void refresh();
    return () => {
      done = true;
      window.clearTimeout(timer);
    };
  }, []);
  React2.useEffect(() => {
    let done = false;
    setEfforts([]);
    if (s.model && s.provider)
      void call({ op: "efforts", model: s.model, provider: s.provider }).then((list) => {
        if (!done) setEfforts(list);
      }).catch(() => {
        if (!done) report("\u65E0\u6CD5\u8BFB\u53D6\u8BE5\u6A21\u578B\u7684\u601D\u8003\u5F3A\u5EA6\u3002");
      });
    return () => {
      done = true;
    };
  }, [s.model, s.provider]);
  const run = async (data, success = "") => {
    const { op } = data;
    sequence.current++;
    loading(true);
    report("");
    notify("");
    try {
      const next = await call(data);
      sequence.current++;
      accept(next, op === "configure" || op === "logout");
      if (op === "stop" && next.phase !== "stopped") throw new Error("\u540E\u53F0\u5C1A\u672A\u505C\u6B62\uFF0C\u8BF7\u91CD\u8BD5\u3002");
      if (op === "logout") {
        confirm(false);
        reply("");
        question("");
        consented(false);
      }
      notify(success);
      return true;
    } catch (e) {
      report(e.message);
      return false;
    } finally {
      loading(false);
    }
  };
  const tryChat = async () => {
    loading(true);
    report("");
    reply("");
    try {
      const d = await call({ op: "trial", settings: s, input });
      reply(d.text ?? (d.action === "skip" ? "\u8FD9\u6761\u6D88\u606F\u53EF\u4EE5\u4E0D\u56DE\u590D\u3002" : "\u8FD9\u6761\u6D88\u606F\u5EFA\u8BAE\u7531\u672C\u4EBA\u5904\u7406\u3002"));
    } catch (e) {
      report(e.message);
    } finally {
      loading(false);
    }
  };
  if (!v) return /* @__PURE__ */ React2.createElement("div", { role: "status" }, error || "\u6B63\u5728\u8FDE\u63A5\u6296\u97F3\u6F2B\u6E38\u2026");
  const running = v.phase === "running";
  const ready = v.phase === "ready";
  const connecting = v.phase === "starting" || v.phase === "restoring";
  const active = v.phase === "manual" || v.phase === "manualLogin";
  const verifying = v.phase === "verify";
  const confirming = v.phase === "confirm";
  const modelIndex = cat.models.findIndex((m) => m.provider === s.provider && m.id === s.model);
  const changed = dirty.current;
  const numeric = (k, label, min, max) => /* @__PURE__ */ React2.createElement("label", null, label, /* @__PURE__ */ React2.createElement(
    "input",
    {
      type: "number",
      min,
      max,
      value: s[k],
      onChange: (e) => update(k, Number(e.target.value))
    }
  ));
  return /* @__PURE__ */ React2.createElement("section", { className: "dy-roam" }, /* @__PURE__ */ React2.createElement("style", null, css), /* @__PURE__ */ React2.createElement(
    UpdateHeader,
    {
      updates,
      state: updateState,
      phase: v.phase,
      busy,
      changed,
      stop: () => run({ op: "stop" })
    }
  ), (error || message || busy) && /* @__PURE__ */ React2.createElement("div", { className: "notice bar", role: error ? "alert" : "status" }, /* @__PURE__ */ React2.createElement("span", { className: "grow " + (error ? "danger" : "") }, error || (busy ? "\u6B63\u5728\u5904\u7406\u2026" : message)), !busy && /* @__PURE__ */ React2.createElement(
    "button",
    {
      onClick: () => {
        report("");
        notify("");
      }
    },
    "\u5173\u95ED"
  )), /* @__PURE__ */ React2.createElement("div", { className: "box", inert: installing }, /* @__PURE__ */ React2.createElement("div", { className: "bar" }, /* @__PURE__ */ React2.createElement("h3", { className: "grow" }, v.account || "\u8FDE\u63A5\u6296\u97F3\u8D26\u53F7"), v.account && /* @__PURE__ */ React2.createElement("button", { disabled: busy, onClick: () => confirm(!confirmLogout) }, "\u9000\u51FA / \u6362\u53F7")), verifying ? /* @__PURE__ */ React2.createElement("div", { role: "alert", className: "verification" }, /* @__PURE__ */ React2.createElement("strong", null, v.note), /* @__PURE__ */ React2.createElement("p", null, "\u9A8C\u8BC1\u7801\u53EA\u5728\u6296\u97F3\u5B98\u65B9\u9875\u9762\u8F93\u5165\uFF0C\u63D2\u4EF6\u4E0D\u4F1A\u5411\u4F60\u7D22\u53D6\u9A8C\u8BC1\u7801\u3002")) : /* @__PURE__ */ React2.createElement("p", { role: "status" }, v.note), v.phase === "login" && v.qr && /* @__PURE__ */ React2.createElement("img", { className: "qr", alt: "\u8BF7\u7528\u6296\u97F3\u626B\u7801\u767B\u5F55", src: v.qr }), (v.phase === "login" || confirming) && /* @__PURE__ */ React2.createElement("small", null, "\u624B\u673A\u5DF2\u786E\u8BA4\u5374\u4ECD\u672A\u767B\u5F55\uFF1F\u53EF\u80FD\u8FD8\u6709\u77ED\u4FE1\u6216\u5B89\u5168\u9A8C\u8BC1\uFF0C\u8BF7\u6253\u5F00\u6D4F\u89C8\u5668\u63A5\u7BA1\u67E5\u770B\u3002"), /* @__PURE__ */ React2.createElement("div", { className: "bar" }, running ? /* @__PURE__ */ React2.createElement("button", { className: "main", onClick: () => run({ op: "pause" }) }, "\u7ACB\u5373\u6682\u505C") : connecting ? null : ready ? /* @__PURE__ */ React2.createElement(
    "button",
    {
      className: "main",
      disabled: busy || changed || !consent || s.mode === "off" || !v.friends.some((f) => f.enabled),
      onClick: () => run({ op: "start" })
    },
    s.mode === "auto" ? "\u5F00\u59CB\u81EA\u52A8\u56DE\u590D" : "\u5F00\u59CB\u8FD0\u884C"
  ) : verifying || confirming ? /* @__PURE__ */ React2.createElement("button", { className: "main", disabled: busy, onClick: () => run({ op: "manual" }) }, verifying ? "\u6253\u5F00\u6D4F\u89C8\u5668\u9A8C\u8BC1" : "\u6253\u5F00\u6D4F\u89C8\u5668\u63A5\u7BA1") : active ? /* @__PURE__ */ React2.createElement(
    "button",
    {
      className: v.phase === "manual" ? "main" : void 0,
      disabled: busy,
      onClick: () => run({ op: "connect" })
    },
    v.phase === "manualLogin" ? "\u624B\u52A8\u6062\u590D\u540E\u53F0" : "\u6062\u590D\u540E\u53F0"
  ) : /* @__PURE__ */ React2.createElement("button", { className: "main", disabled: busy, onClick: () => run({ op: "connect" }) }, v.phase === "unconfirmed" ? "\u91CD\u65B0\u6838\u5BF9\u8D26\u53F7" : v.phase === "login" ? "\u5237\u65B0\u767B\u5F55" : v.account || v.phase === "error" ? "\u8FDE\u63A5\u540E\u53F0" : "\u626B\u7801\u767B\u5F55"), !active && !verifying && !confirming && !connecting && /* @__PURE__ */ React2.createElement("button", { disabled: busy, onClick: () => run({ op: "manual" }) }, "\u6253\u5F00\u6D4F\u89C8\u5668\u63A5\u7BA1"), v.phase !== "stopped" && /* @__PURE__ */ React2.createElement("button", { onClick: () => run({ op: "stop" }) }, "\u505C\u6B62")), ready && /* @__PURE__ */ React2.createElement("label", { className: "bar" }, /* @__PURE__ */ React2.createElement("input", { type: "checkbox", checked: consent, onChange: (e) => consented(e.target.checked) }), "\u6211\u540C\u610F\u5411\u6240\u9009\u6A21\u578B\u63D0\u4F9B\u65B9\u53D1\u9001\u6307\u5B9A\u597D\u53CB\u7684\u804A\u5929\u6587\u672C\u3002\u6253\u5F00\u4F1A\u8BDD\u53EF\u80FD\u6539\u53D8\u5DF2\u8BFB\u72B6\u6001\u3002"), confirmLogout && /* @__PURE__ */ React2.createElement("div", { className: "row" }, /* @__PURE__ */ React2.createElement("p", null, "\u5C06\u5173\u95ED\u4E13\u7528\u6D4F\u89C8\u5668\u5E76\u6E05\u9664\u672C\u673A\u767B\u5F55\u3001\u597D\u53CB\u3001\u8BBE\u7F6E\u548C\u8BB0\u5FC6\uFF0C\u4E0D\u80FD\u64A4\u9500\u3002\u5176\u4ED6\u8BBE\u5907\u4E0D\u53D7\u5F71\u54CD\u3002"), /* @__PURE__ */ React2.createElement("button", { disabled: busy, className: "danger", onClick: () => run({ op: "logout" }) }, "\u786E\u8BA4\u6E05\u9664\u5E76\u9000\u51FA"), " ", /* @__PURE__ */ React2.createElement("button", { onClick: () => confirm(false) }, "\u53D6\u6D88")), /* @__PURE__ */ React2.createElement("div", { className: "numbers" }, [
    ["\u4ECA\u65E5\u6536\u5230", v.stats.received],
    ["\u5DF2\u56DE\u590D", v.stats.sent],
    ["\u6A21\u578B\u8C03\u7528", v.stats.calls],
    ["Token", v.stats.tokens]
  ].map(([label, n]) => /* @__PURE__ */ React2.createElement("div", { key: label }, /* @__PURE__ */ React2.createElement("small", null, label), /* @__PURE__ */ React2.createElement("strong", null, n)))), /* @__PURE__ */ React2.createElement("small", null, "\u72EC\u7ACB\u6D4F\u89C8\u5668 \xB7 \u540E\u53F0\u9759\u97F3 \xB7 ", v.checked ? "\u4E0A\u6B21\u68C0\u67E5 " + time(v.checked) : "\u5C1A\u672A\u786E\u8BA4\u767B\u5F55", "\u3002\u4EC5\u5728\u7B26\u5408\u5E73\u53F0\u89C4\u5219\u5E76\u83B7\u5F97\u6388\u6743\u65F6\u542F\u7528\u3002")), !!v.drafts.length && /* @__PURE__ */ React2.createElement("div", { className: "box", inert: installing }, /* @__PURE__ */ React2.createElement("h3", null, "\u5F85\u786E\u8BA4\u56DE\u590D \xB7 ", v.drafts.length), v.drafts.map((d) => /* @__PURE__ */ React2.createElement(
    DraftCard,
    {
      key: d.id,
      draft: d,
      peer: v.friends.find((f) => f.id === d.peer)?.name ?? "",
      run,
      busy
    }
  ))), /* @__PURE__ */ React2.createElement("div", { className: "box", inert: installing }, /* @__PURE__ */ React2.createElement("h3", null, "\u6307\u5B9A\u597D\u53CB \xB7 ", v.friends.filter((f) => f.enabled).length, " \u4EBA\u542F\u7528"), /* @__PURE__ */ React2.createElement("p", { className: "muted" }, "\u6682\u505C\u72B6\u6001\u4E0B\u7C98\u8D34\u4E92\u5173\u597D\u53CB\u7684\u7F51\u9875\u7248\u4E3B\u9875\u94FE\u63A5\uFF0C\u9A8C\u8BC1\u540E\u518D\u542F\u7528\u3002\u53EA\u5904\u7406\u65B0\u6587\u5B57\u79C1\u4FE1\uFF0C\u8DF3\u8FC7\u7FA4\u804A\u548C\u964C\u751F\u4EBA\u3002"), /* @__PURE__ */ React2.createElement("div", { className: "bar", style: { flexWrap: "nowrap" } }, /* @__PURE__ */ React2.createElement(
    "input",
    {
      className: "grow",
      placeholder: "https://www.douyin.com/user/\u2026",
      "aria-label": "\u597D\u53CB\u4E3B\u9875\u94FE\u63A5",
      value: link,
      onChange: (e) => setLink(e.target.value)
    }
  ), /* @__PURE__ */ React2.createElement(
    "button",
    {
      style: { flexShrink: 0 },
      disabled: busy || !ready || !link.trim(),
      onClick: async () => {
        if (await run({ op: "add", link })) setLink("");
      }
    },
    "\u9A8C\u8BC1\u5E76\u6DFB\u52A0"
  )), v.friends.map((f) => {
    const action = (action2) => run({ op: "friend", id: f.id, action: action2 });
    const pending = v.uncertain.includes(f.id);
    return /* @__PURE__ */ React2.createElement("div", { className: "bar row", key: f.id }, /* @__PURE__ */ React2.createElement("div", { className: "grow" }, /* @__PURE__ */ React2.createElement("strong", null, f.name), " ", /* @__PURE__ */ React2.createElement("small", null, "\u2026", f.id.slice(-6)), /* @__PURE__ */ React2.createElement("p", { className: "muted" }, pending ? "\u53D1\u9001\u7ED3\u679C\u4E0D\u660E\uFF0C\u8BF7\u5148\u5728\u6296\u97F3\u6838\u5BF9" : f.until > Date.now() && f.enabled ? "\u672C\u4EBA\u63A5\u7BA1\u81F3 " + time(f.until) : f.enabled ? "\u5DF2\u542F\u7528" : "\u5DF2\u6682\u505C")), pending ? /* @__PURE__ */ React2.createElement("button", { disabled: busy, onClick: () => action("resolve") }, "\u6211\u5DF2\u6838\u5BF9\uFF0C\u4FDD\u6301\u6682\u505C") : /* @__PURE__ */ React2.createElement(
      "button",
      {
        disabled: busy,
        onClick: () => action(f.enabled && f.until <= Date.now() ? "disable" : "enable")
      },
      f.enabled && f.until <= Date.now() ? "\u6682\u505C" : "\u542F\u7528"
    ), /* @__PURE__ */ React2.createElement("button", { disabled: busy, onClick: () => action("forget") }, "\u6E05\u7A7A\u8BB0\u5FC6"), /* @__PURE__ */ React2.createElement("button", { disabled: busy || pending, onClick: () => action("remove") }, "\u79FB\u9664"));
  })), /* @__PURE__ */ React2.createElement("div", { className: "box", inert: installing }, /* @__PURE__ */ React2.createElement("div", { className: "bar" }, /* @__PURE__ */ React2.createElement("h3", { className: "grow" }, "\u8FD0\u884C\u914D\u7F6E"), /* @__PURE__ */ React2.createElement("button", { onClick: refresh }, "\u5237\u65B0\u5217\u8868")), /* @__PURE__ */ React2.createElement("label", null, "\u5DE5\u4F5C\u533A", /* @__PURE__ */ React2.createElement("select", { value: s.workspace, onChange: (e) => update("workspace", e.target.value) }, /* @__PURE__ */ React2.createElement("option", { value: "" }, "\u9009\u62E9\u5DE5\u4F5C\u533A"), cat.workspaces.map((w) => /* @__PURE__ */ React2.createElement("option", { key: w.id, value: w.id }, w.name)))), /* @__PURE__ */ React2.createElement("div", { className: "grid" }, /* @__PURE__ */ React2.createElement("label", null, "\u63D0\u4F9B\u65B9 / \u6A21\u578B", /* @__PURE__ */ React2.createElement(
    "select",
    {
      value: modelIndex,
      onChange: (e) => {
        const m = cat.models[Number(e.target.value)];
        update("provider", m?.provider ?? "");
        update("model", m?.id ?? "");
        update("effort", "");
        consented(false);
      }
    },
    /* @__PURE__ */ React2.createElement("option", { value: -1 }, "\u9009\u62E9\u6A21\u578B"),
    cat.models.map((m, i) => /* @__PURE__ */ React2.createElement("option", { key: i, value: i }, m.providerName, " / ", m.name))
  )), !!efforts.length && /* @__PURE__ */ React2.createElement("label", null, "\u601D\u8003\u5F3A\u5EA6", /* @__PURE__ */ React2.createElement("select", { value: s.effort, onChange: (e) => update("effort", e.target.value) }, /* @__PURE__ */ React2.createElement("option", { value: "" }, "\u6A21\u578B\u9ED8\u8BA4"), efforts.map((e) => /* @__PURE__ */ React2.createElement("option", { key: e.id, value: e.id }, e.name))))), /* @__PURE__ */ React2.createElement("small", null, "\u53EA\u4F7F\u7528\u6A21\u578B\u804A\u5929\u80FD\u529B\uFF0C\u4E0D\u5411\u597D\u53CB\u5F00\u653E\u5DE5\u4F5C\u533A\u6587\u4EF6\u3001\u547D\u4EE4\u3001\u6280\u80FD\u6216\u5176\u4ED6\u4F1A\u8BDD\u3002"), /* @__PURE__ */ React2.createElement("label", null, "\u8D26\u53F7\u89D2\u8272", /* @__PURE__ */ React2.createElement(
    "select",
    {
      value: s.role,
      disabled: busy,
      onChange: (e) => {
        update("role", e.target.value);
        consented(false);
      }
    },
    /* @__PURE__ */ React2.createElement("option", { value: "owner" }, "\u8D26\u53F7\u4E3B\u4EBA \xB7 AI \u4E13\u7528\u5C0F\u53F7"),
    /* @__PURE__ */ React2.createElement("option", { value: "assistant" }, "AI \u52A9\u624B \xB7 \u672C\u4EBA\u5E38\u7528\u53F7")
  )), s.role === "assistant" ? /* @__PURE__ */ React2.createElement(React2.Fragment, null, /* @__PURE__ */ React2.createElement("small", null, "AI \u5E2E\u4F60\u4EE3\u56DE\u6D88\u606F\u3002\u597D\u53CB\u95EE\u8D77\u8EAB\u4EFD\u65F6\uFF0C\u4F1A\u8BF4\u660E\u81EA\u5DF1\u662F\u4F60\u7684 AI \u52A9\u624B\u3002"), /* @__PURE__ */ React2.createElement("label", { className: "bar" }, /* @__PURE__ */ React2.createElement(
    "input",
    {
      type: "checkbox",
      checked: s.markFirstReply,
      disabled: busy,
      onChange: (e) => update("markFirstReply", e.target.checked)
    }
  ), "\u9996\u6B21\u56DE\u590D\u6BCF\u4F4D\u597D\u53CB\u65F6\uFF0C\u5728\u5F00\u5934\u52A0\u4E0A\u300C", assistantLabel, "\u300D")) : /* @__PURE__ */ React2.createElement("small", null, "AI \u628A\u8FD9\u4E2A\u8D26\u53F7\u5F53\u4F5C\u81EA\u5DF1\u7684\uFF0C\u7528\u8BBE\u5B9A\u7684\u540D\u5B57\u548C\u6027\u683C\u804A\u5929\u3002\u56DE\u590D\u4E0D\u52A0\u52A9\u624B\u524D\u7F00\u3002"), s.role !== v.settings.role && /* @__PURE__ */ React2.createElement("small", null, "\u4FDD\u5B58\u65B0\u89D2\u8272\u540E\uFF0C\u4F1A\u6E05\u7A7A\u539F\u89D2\u8272\u7684\u5BF9\u8BDD\u8BB0\u5FC6\u548C\u5F85\u53D1\u56DE\u590D\u3002"), /* @__PURE__ */ React2.createElement("label", null, "\u56DE\u590D\u65B9\u5F0F", /* @__PURE__ */ React2.createElement(
    "select",
    {
      value: s.mode,
      onChange: (e) => {
        update("mode", e.target.value);
        consented(false);
      }
    },
    /* @__PURE__ */ React2.createElement("option", { value: "off" }, "\u5173\u95ED"),
    /* @__PURE__ */ React2.createElement("option", { value: "draft" }, "\u4EC5\u751F\u6210\u8349\u7A3F \xB7 \u53D1\u9001\u524D\u786E\u8BA4"),
    /* @__PURE__ */ React2.createElement("option", { value: "auto" }, "\u81EA\u52A8\u56DE\u590D \xB7 \u65E0\u9700\u9010\u6761\u786E\u8BA4")
  )), /* @__PURE__ */ React2.createElement("p", { className: "muted" }, "\u5EFA\u8BAE\u5148\u7528\u300C\u4EC5\u751F\u6210\u8349\u7A3F\u300D\u770B\u770B\u8BED\u6C14\u662F\u5426\u5408\u9002\uFF0C\u518D\u5F00\u542F\u81EA\u52A8\u56DE\u590D\u3002"), /* @__PURE__ */ React2.createElement("div", { className: "bar row" }, /* @__PURE__ */ React2.createElement("h3", { className: "grow" }, "\u6027\u683C\u4E0E\u8BF4\u8BDD\u4E60\u60EF"), /* @__PURE__ */ React2.createElement("button", { onClick: () => update("persona", defaults.persona) }, "\u6062\u590D\u9ED8\u8BA4")), /* @__PURE__ */ React2.createElement(
    "textarea",
    {
      "aria-label": "\u6027\u683C",
      value: s.persona,
      rows: 4,
      maxLength: 2e3,
      onChange: (e) => update("persona", e.target.value)
    }
  ), /* @__PURE__ */ React2.createElement("div", { className: "bar", style: { flexWrap: "nowrap" } }, /* @__PURE__ */ React2.createElement(
    "input",
    {
      placeholder: "\u6A21\u62DF\u4E00\u6761\u597D\u53CB\u6D88\u606F",
      "aria-label": "\u6A21\u62DF\u6D88\u606F",
      maxLength: 1500,
      value: input,
      onChange: (e) => question(e.target.value)
    }
  ), /* @__PURE__ */ React2.createElement(
    "button",
    {
      style: { flexShrink: 0 },
      disabled: busy || !input.trim() || modelIndex < 0 || !s.workspace,
      onClick: tryChat
    },
    "\u8BD5\u804A"
  )), /* @__PURE__ */ React2.createElement("small", null, "\u8BD5\u804A\u4F7F\u7528\u5F53\u524D\u8868\u5355\u548C\u771F\u5B9E\u6A21\u578B\uFF0C\u4F1A\u6D88\u8017\u989D\u5EA6\uFF0C\u4E0D\u4F1A\u53D1\u5230\u6296\u97F3\u3002", firstReplyPrefix(s) && "\u8BD5\u804A\u6309\u9996\u6B21\u56DE\u590D\u9884\u89C8\uFF0C\u4E0D\u5F71\u54CD\u597D\u53CB\u7684\u6807\u8BB0\u8BB0\u5F55\u3002"), answer && /* @__PURE__ */ React2.createElement("div", { className: "bubble" }, answer), /* @__PURE__ */ React2.createElement("details", { className: "row" }, /* @__PURE__ */ React2.createElement("summary", null, "\u9AD8\u7EA7\u8BBE\u7F6E"), /* @__PURE__ */ React2.createElement("div", { className: "grid" }, numeric("history", "\u6BCF\u4EBA\u4FDD\u7559\u6D88\u606F\u6570", 0, 40), numeric("merge", "\u5408\u5E76\u8FDE\u53D1\uFF08\u79D2\uFF09", 0, 12), numeric("hourly", "\u6BCF\u4EBA\u6BCF\u5C0F\u65F6\u56DE\u590D\u4E0A\u9650", 1, 100), numeric("daily", "\u6BCF\u65E5\u603B\u56DE\u590D\u4E0A\u9650", 1, 500), numeric("takeover", "\u672C\u4EBA\u63A5\u7BA1\uFF08\u5206\u949F\uFF09", 1, 1440), /* @__PURE__ */ React2.createElement("label", null, "\u9759\u9ED8\u5F00\u59CB", /* @__PURE__ */ React2.createElement("input", { type: "time", value: s.quietFrom, onChange: (e) => update("quietFrom", e.target.value) })), /* @__PURE__ */ React2.createElement("label", null, "\u9759\u9ED8\u7ED3\u675F", /* @__PURE__ */ React2.createElement("input", { type: "time", value: s.quietTo, onChange: (e) => update("quietTo", e.target.value) }))), /* @__PURE__ */ React2.createElement("label", { className: "bar", style: { marginTop: 12 } }, /* @__PURE__ */ React2.createElement("input", { type: "checkbox", checked: s.restore, onChange: (e) => update("restore", e.target.checked) }), "\u4E0B\u6B21\u542F\u52A8 DSH \u65F6\u6062\u590D\u4E0A\u6B21\u4ECD\u5728\u8FD0\u884C\u7684\u56DE\u590D\u4EFB\u52A1")), /* @__PURE__ */ React2.createElement("div", { className: "bar row" }, /* @__PURE__ */ React2.createElement("span", { className: "muted grow" }, changed ? running ? "\u4FDD\u5B58\u540E\u4F1A\u6682\u505C\u5E76\u6E05\u9664\u5F85\u53D1\u5185\u5BB9" : "\u6709\u672A\u4FDD\u5B58\u7684\u4FEE\u6539" : "\u8BBE\u7F6E\u5DF2\u540C\u6B65"), changed && /* @__PURE__ */ React2.createElement("button", { onClick: () => accept(v, true) }, "\u653E\u5F03\u66F4\u6539"), /* @__PURE__ */ React2.createElement(
    "button",
    {
      className: "main",
      disabled: !changed || busy,
      onClick: () => run({ op: "configure", settings: s, revision: revision.current }, "\u8BBE\u7F6E\u5DF2\u4FDD\u5B58")
    },
    "\u4FDD\u5B58\u8BBE\u7F6E"
  ))), /* @__PURE__ */ React2.createElement("div", { className: "box", inert: installing }, /* @__PURE__ */ React2.createElement("div", { className: "bar" }, /* @__PURE__ */ React2.createElement("h3", { className: "grow" }, "\u8FD0\u884C\u8BB0\u5F55"), /* @__PURE__ */ React2.createElement("button", { disabled: busy, onClick: () => run({ op: "forgetAll" }) }, "\u6E05\u7A7A\u5168\u90E8\u8BB0\u5FC6\u548C\u8349\u7A3F")), /* @__PURE__ */ React2.createElement("small", null, "\u6700\u8FD1 25 \u6761\u8BB0\u5F55\u4EC5\u4FDD\u7559\u5728\u672C\u6B21\u8FD0\u884C\u4E2D\uFF0C\u4E0D\u8BB0\u5F55\u804A\u5929\u6B63\u6587\u3002"), v.logs.map((log, i) => /* @__PURE__ */ React2.createElement("div", { key: i }, /* @__PURE__ */ React2.createElement("small", null, time(log.at)), "\u3000", log.message))));
}
var inject = ["slots"];
function apply(ctx) {
  const updates = createUpdates(() => ctx.get("remote.pluginManager"));
  ctx.effect(() => updates.dispose, name + ": updates");
  ctx.slots.inject(
    "settings.section",
    () => ctx.slots.register({ name: "settings.section", id: name, order: 65, label: "\u6296\u97F3\u6F2B\u6E38" }, () => /* @__PURE__ */ React2.createElement(Panel, { updates }))
  );
  ctx.slots.inject(
    "settings.section.icon",
    () => ctx.slots.register({ name: "settings.section.icon", id: name }, Icon)
  );
}
/*!
 * Update code adapted from dsh-wsl-bridge.
 * MIT License
 *
 * Copyright (c) 2026 tayvey
 *
 * Permission is hereby granted, free of charge, to any person obtaining a copy
 * of this software and associated documentation files (the "Software"), to deal
 * in the Software without restriction, including without limitation the rights
 * to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
 * copies of the Software, and to permit persons to whom the Software is
 * furnished to do so, subject to the following conditions:
 *
 * The above copyright notice and this permission notice shall be included in all
 * copies or substantial portions of the Software.
 *
 * THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
 * IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
 * FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
 * AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
 * LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
 * OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
 * SOFTWARE.
 */
return module.exports; } });
