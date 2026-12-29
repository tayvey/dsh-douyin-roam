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
var React6 = __toESM(require("react"), 1);

// src/client/BrowserSettings.tsx
var React = __toESM(require("react"), 1);

// src/shared.ts
var name = "dsh-douyin-roam";
var route = "/api/" + name;
var browserNames = { edge: "Microsoft Edge", chrome: "Google Chrome", chromium: "Chromium" };
function sameBrowser(a, b) {
  return a.mode === b.mode && (a.mode !== "custom" || b.mode === "custom" && a.path === b.path);
}
var maxPersonaLength = 2e3;
var maxRequirementsLength = 1e3;
var maxAiNameLength = 32;
var defaults = {
  workspace: "",
  provider: "",
  model: "",
  effort: "",
  role: "owner",
  aiName: "\u5C0F\u6F2B",
  markFirstReply: true,
  persona: "\u968F\u548C\u3001\u6709\u597D\u5947\u5FC3\uFF0C\u50CF\u670B\u53CB\u4E00\u6837\u8BF4\u8BDD\u3002\u5BF9\u65B9\u5206\u4EAB\u8DA3\u4E8B\u65F6\u4E00\u8D77\u4E50\uFF0C\u5410\u69FD\u65F6\u5148\u542C\u542C\uFF0C\u4E0D\u6025\u7740\u7ED9\u5EFA\u8BAE\u3002\u901A\u5E38\u7528\u4E00\u4E24\u53E5\u77ED\u53E5\u63A5\u8BDD\uFF0C\u5076\u5C14\u5F00\u70B9\u5584\u610F\u7684\u73A9\u7B11\uFF0C\u4E0D\u5FC5\u6BCF\u6B21\u90FD\u8FFD\u95EE\u3002\u8868\u60C5\u9002\u91CF\uFF0C\u4E0D\u4E3B\u52A8\u81EA\u6211\u4ECB\u7ECD\uFF0C\u4E0D\u7528\u5BA2\u670D\u5F0F\u5F00\u573A\u767D\u6216\u843D\u6B3E\u3002",
  merge: 4,
  takeover: 30,
  logMaxMb: 500,
  feedWindows: [],
  feedMaxVideos: 0,
  feedDedupDays: 30,
  feedLike: true,
  feedFavorite: true,
  feedComment: false
};
var isGroup = (id) => id.startsWith("group:");
var maxFriendSelection = 50;
var assistantLabel = "\uFF08AI \u52A9\u624B\u56DE\u590D\uFF09";
function firstReplyPrefix(settings) {
  return settings.role === "assistant" && settings.markFirstReply ? assistantLabel : "";
}
function needsLogin(phase, account) {
  return phase === "login" || phase === "verify" || !account && (phase === "stopped" || phase === "error");
}
var states = {
  stopped: "\u5DF2\u505C\u6B62",
  starting: "\u8FDE\u63A5\u4E2D",
  restoring: "\u6838\u5BF9\u8D26\u53F7\u4E2D",
  unconfirmed: "\u8D26\u53F7\u5F85\u6838\u5BF9",
  login: "\u9700\u8981\u767B\u5F55",
  verify: "\u9700\u8981\u9A8C\u8BC1",
  ready: "\u56DE\u590D\u5DF2\u6682\u505C",
  manualLogin: "\u7A97\u53E3\u767B\u5F55\u4E2D",
  manual: "\u624B\u52A8\u63A5\u7BA1",
  running: "\u540E\u53F0\u8FD0\u884C\u4E2D",
  error: "\u8FD0\u884C\u4E2D\u65AD"
};

// src/client/BrowserSettings.tsx
var labels = {
  auto: "\u81EA\u52A8\u68C0\u6D4B",
  edge: browserNames.edge,
  chrome: browserNames.chrome,
  custom: "\u81EA\u5B9A\u4E49\u6D4F\u89C8\u5668\u8DEF\u5F84"
};
function BrowserSettings({
  view,
  draft,
  edit,
  save,
  busy
}) {
  const [expanded, expand] = React.useState(!!draft);
  const id = React.useId();
  const choice = draft?.browser ?? view.browser;
  const update = (browser) => {
    edit(
      sameBrowser(browser, view.browser) ? void 0 : { previous: draft?.previous ?? view.browser, browser }
    );
  };
  const current = view.activeBrowser && browserNames[view.activeBrowser];
  return /* @__PURE__ */ React.createElement("div", { className: "browser-settings row" }, /* @__PURE__ */ React.createElement("button", { className: "bar", "aria-expanded": expanded, "aria-controls": id, onClick: () => expand(!expanded) }, /* @__PURE__ */ React.createElement("span", null, "\u9AD8\u7EA7\u8BBE\u7F6E"), /* @__PURE__ */ React.createElement("small", { className: "grow" }, current ? "\u5F53\u524D\u4F7F\u7528 " + current : "\u4E13\u7528\u6D4F\u89C8\u5668 \xB7 " + labels[choice.mode], draft ? " \xB7 \u672A\u4FDD\u5B58" : view.browserPending ? " \xB7 \u4E0B\u6B21\u542F\u52A8\u751F\u6548" : ""), /* @__PURE__ */ React.createElement("svg", { width: "16", height: "16", viewBox: "0 0 16 16", "aria-hidden": "true" }, /* @__PURE__ */ React.createElement(
    "path",
    {
      d: expanded ? "M3 10l5-5 5 5" : "M3 6l5 5 5-5",
      fill: "none",
      stroke: "currentColor",
      strokeWidth: "1.5"
    }
  ))), /* @__PURE__ */ React.createElement("div", { id, hidden: !expanded }, expanded && /* @__PURE__ */ React.createElement("div", { className: "browser-fields" }, /* @__PURE__ */ React.createElement("label", null, "\u4E13\u7528\u6D4F\u89C8\u5668", /* @__PURE__ */ React.createElement(
    "select",
    {
      value: choice.mode,
      disabled: busy,
      onChange: (e) => {
        const mode = e.target.value;
        update(
          mode === "custom" ? { mode, path: view.browser.mode === "custom" ? view.browser.path : "" } : { mode }
        );
      }
    },
    Object.entries(labels).map(([value, label]) => /* @__PURE__ */ React.createElement("option", { key: value, value }, label))
  )), choice.mode === "custom" && /* @__PURE__ */ React.createElement("label", null, "\u6D4F\u89C8\u5668\u53EF\u6267\u884C\u6587\u4EF6\u8DEF\u5F84", /* @__PURE__ */ React.createElement(
    "input",
    {
      autoComplete: "off",
      spellCheck: false,
      disabled: busy,
      placeholder: "\u586B\u5199\u672C\u673A Edge\u3001Chrome \u6216 Chromium \u7684\u5B8C\u6574\u8DEF\u5F84",
      value: choice.path,
      maxLength: 4096,
      onChange: (e) => update({ mode: "custom", path: e.target.value })
    }
  )), /* @__PURE__ */ React.createElement("small", null, choice.mode === "auto" && "\u81EA\u52A8\u67E5\u627E\u5DF2\u5B89\u88C5\u7684 Edge\u3001Chrome \u6216 Chromium\u3002", choice.mode === "custom" && "\u8BF7\u9009\u62E9\u8FD0\u884C DSH \u7684\u7535\u8111\u4E0A\u7684\u6D4F\u89C8\u5668\u7A0B\u5E8F\uFF0C\u4F8B\u5982 msedge.exe \u6216 chrome.exe\u3002", "\u4E0D\u6539\u53D8\u7CFB\u7EDF\u9ED8\u8BA4\u6D4F\u89C8\u5668\u3002\u5207\u6362\u6D4F\u89C8\u5668\u540E\u53EF\u80FD\u9700\u8981\u91CD\u65B0\u767B\u5F55\u539F\u6296\u97F3\u8D26\u53F7\u3002"), (draft || view.browserPending) && current && /* @__PURE__ */ React.createElement("p", { className: "guide" }, "\u672C\u6B21\u6F2B\u6E38\u548C\u4EBA\u5DE5\u63A5\u7BA1\u7EE7\u7EED\u4F7F\u7528 ", current, "\u3002\u65B0\u9009\u62E9\u5C06\u5728\u505C\u6B62\u540E\u518D\u6B21\u5F00\u59CB\u6F2B\u6E38\u6216\u91CD\u542F DSH \u65F6\u751F\u6548\u3002"), draft && /* @__PURE__ */ React.createElement("div", { className: "bar" }, /* @__PURE__ */ React.createElement(
    "button",
    {
      className: "main",
      disabled: busy || choice.mode === "custom" && !choice.path.trim(),
      onClick: () => save(draft)
    },
    "\u4FDD\u5B58\u6D4F\u89C8\u5668\u8BBE\u7F6E"
  ), /* @__PURE__ */ React.createElement("button", { disabled: busy, onClick: () => edit() }, "\u653E\u5F03\u66F4\u6539")))));
}

// src/client/FriendPicker.tsx
var React2 = __toESM(require("react"), 1);
function FriendPicker({ group = false, friends, busy, revision, load, run }) {
  const label = group ? "\u7FA4\u804A" : "\u4E92\u5173\u597D\u53CB";
  const unit = group ? "\u4E2A\u7FA4" : "\u4EBA";
  const [list, setList] = React2.useState();
  const [loading, setLoading] = React2.useState(false);
  const [error, setError] = React2.useState("");
  const [query, setQuery] = React2.useState("");
  const [selected, select] = React2.useState([]);
  const request = React2.useRef(0);
  const clear = () => {
    request.current++;
    setLoading(false);
    setError("");
    setQuery("");
    select([]);
    setList(void 0);
  };
  const refresh = async () => {
    clear();
    const current = request.current;
    setLoading(true);
    try {
      const result = await load();
      if (current === request.current) setList(result);
    } catch (e) {
      if (current === request.current) setError(e.message);
    } finally {
      if (current === request.current) setLoading(false);
    }
  };
  if (!list && !loading && !error) {
    return /* @__PURE__ */ React2.createElement("div", { className: "bar" }, /* @__PURE__ */ React2.createElement("button", { className: "main", disabled: busy, onClick: refresh }, "\u9009\u62E9", label));
  }
  const existing = new Set(friends.map((f) => f.id));
  const ids = selected.filter((id) => !existing.has(id));
  const search = query.trim().toLowerCase();
  const choices = list?.items.filter(
    (f) => f.name.toLowerCase().includes(search) || f.id.slice(-6).toLowerCase().includes(search)
  );
  return /* @__PURE__ */ React2.createElement("div", { className: "picker" }, /* @__PURE__ */ React2.createElement("div", { className: "bar" }, /* @__PURE__ */ React2.createElement("strong", { className: "grow" }, label, list && " \xB7 " + list.items.length + " " + unit), !loading && /* @__PURE__ */ React2.createElement("button", { className: "jump", disabled: busy, onClick: refresh }, error ? "\u91CD\u8BD5" : "\u5237\u65B0"), /* @__PURE__ */ React2.createElement("button", { className: "jump", disabled: busy, onClick: clear }, "\u6536\u8D77")), loading && /* @__PURE__ */ React2.createElement("p", { className: "muted", role: "status" }, "\u6B63\u5728\u4ECE\u6296\u97F3\u8BFB\u53D6", label, "\u2026"), error && /* @__PURE__ */ React2.createElement("p", { className: "danger", role: "alert" }, error), list?.partial && /* @__PURE__ */ React2.createElement("p", { className: "muted", role: "status" }, group ? "\u53EA\u8BFB\u5230\u4E86\u90E8\u5206\u4F1A\u8BDD\u3002\u627E\u4E0D\u5230\u7FA4\u804A\u65F6\uFF0C\u8BF7\u70B9\u51FB\u300C\u5237\u65B0\u300D\u91CD\u8BD5\u3002" : "\u53EA\u8BFB\u5230\u4E86\u90E8\u5206\u5173\u6CE8\u5217\u8868\u3002\u627E\u4E0D\u5230\u597D\u53CB\u65F6\uFF0C\u8BF7\u70B9\u51FB\u300C\u5237\u65B0\u300D\u91CD\u8BD5\u3002"), list && (!list.items.length ? /* @__PURE__ */ React2.createElement("p", { className: "muted", role: "status" }, "\u5F53\u524D\u5217\u8868\u4E2D\u6CA1\u6709\u53EF\u786E\u8BA4\u7684", label, "\u3002") : /* @__PURE__ */ React2.createElement(React2.Fragment, null, /* @__PURE__ */ React2.createElement(
    "input",
    {
      type: "search",
      "aria-label": "\u641C\u7D22" + label,
      placeholder: group ? "\u641C\u7D22\u7FA4\u540D\u6216\u7FA4 ID \u5C3E\u53F7" : "\u641C\u7D22\u6635\u79F0\u6216\u4E3B\u9875\u5C3E\u53F7",
      value: query,
      onChange: (e) => setQuery(e.target.value)
    }
  ), /* @__PURE__ */ React2.createElement("div", { className: "choices", role: "group", "aria-label": label + "\u5217\u8868" }, choices?.map(({ id, name: name2, members }) => {
    const added = existing.has(id);
    const checked = ids.includes(id);
    return /* @__PURE__ */ React2.createElement("label", { key: id }, /* @__PURE__ */ React2.createElement(
      "input",
      {
        type: "checkbox",
        disabled: busy || added || !checked && ids.length >= maxFriendSelection,
        checked: added || checked,
        onChange: () => select(checked ? ids.filter((item) => item !== id) : [...ids, id])
      }
    ), /* @__PURE__ */ React2.createElement("span", { className: "grow" }, name2, " ", /* @__PURE__ */ React2.createElement("small", null, members ? members + " \u4EBA \xB7 " : "", "\u2026", id.slice(-6))), added && /* @__PURE__ */ React2.createElement("small", null, "\u5DF2\u6DFB\u52A0"));
  }), !choices?.length && /* @__PURE__ */ React2.createElement("p", { className: "empty muted" }, "\u6CA1\u6709\u5339\u914D\u7684", group ? "\u7FA4\u804A" : "\u597D\u53CB")), /* @__PURE__ */ React2.createElement("div", { className: "bar" }, /* @__PURE__ */ React2.createElement("small", { className: "grow" }, "\u5DF2\u9009 ", ids.length, " ", unit, ids.length === maxFriendSelection && " \xB7 \u5DF2\u8FBE\u5355\u6B21\u6DFB\u52A0\u4E0A\u9650"), /* @__PURE__ */ React2.createElement(
    "button",
    {
      className: "main",
      disabled: busy || !ids.length,
      onClick: async () => {
        if (await run(
          { op: group ? "addGroups" : "addFriends", ids, revision },
          "\u5DF2\u6DFB\u52A0 " + ids.length + (group ? " \u4E2A\u7FA4\u804A\u3002" : " \u4F4D\u597D\u53CB\u3002")
        ))
          clear();
      }
    },
    "\u6DFB\u52A0\u6240\u9009",
    group ? "\u7FA4\u804A" : "\u597D\u53CB"
  )))));
}

// src/client/PersonaEditor.tsx
var React3 = __toESM(require("react"), 1);
function usePersonaWriter(settings, account, write) {
  const [draft, edit] = React3.useState();
  const [writing, setWriting] = React3.useState(false);
  const { workspace, provider, model, effort, role, persona } = settings;
  React3.useEffect(() => edit(void 0), [account]);
  React3.useEffect(() => {
    edit((d) => d && { requirements: d.requirements, reference: d.reference && !!persona.trim() });
  }, [workspace, provider, model, effort, role, persona]);
  const generate = async () => {
    if (writing || !draft?.requirements.trim()) return;
    const pending = { ...draft, error: void 0 };
    edit(pending);
    setWriting(true);
    try {
      const result = await write({
        workspace,
        provider,
        model,
        effort,
        requirements: draft.requirements.trim(),
        current: draft.reference ? persona.trim() : void 0
      });
      edit((d) => d === pending ? { ...d, preview: result.persona } : d);
    } catch (e) {
      edit((d) => d === pending ? { ...d, error: e.message } : d);
    } finally {
      setWriting(false);
    }
  };
  return { draft, edit, writing, generate };
}
function PersonaEditor({
  writer,
  value,
  onChange,
  available,
  busy
}) {
  const { draft, edit, writing, generate } = writer;
  const id = React3.useId();
  const field = React3.useRef(null);
  const preview = draft?.preview;
  return /* @__PURE__ */ React3.createElement(React3.Fragment, null, /* @__PURE__ */ React3.createElement("div", { className: "bar" }, /* @__PURE__ */ React3.createElement("span", { className: "grow" }, "\u6027\u683C\u4E0E\u8BF4\u8BDD\u4E60\u60EF"), /* @__PURE__ */ React3.createElement(
    "button",
    {
      className: draft ? "" : "assist",
      "aria-expanded": !!draft,
      "aria-controls": draft ? id : void 0,
      onClick: () => edit(draft ? void 0 : { requirements: "", reference: false })
    },
    !draft && /* @__PURE__ */ React3.createElement(
      "svg",
      {
        "aria-hidden": "true",
        width: "16",
        height: "16",
        viewBox: "0 0 24 24",
        fill: "none",
        stroke: "currentColor",
        strokeWidth: "1.7",
        strokeLinejoin: "round"
      },
      /* @__PURE__ */ React3.createElement("path", { d: "M10 4c1.2 6.4 2.6 7.8 9 9-6.4 1.2-7.8 2.6-9 9-1.2-6.4-2.6-7.8-9-9 6.4-1.2 7.8-2.6 9-9ZM19 1v7m-3.5-3.5h7" })
    ),
    draft ? "\u653E\u5F03\u7F16\u5199" : "AI \u5E2E\u6211\u5199"
  ), /* @__PURE__ */ React3.createElement("button", { onClick: () => onChange(defaults.persona) }, "\u6062\u590D\u9ED8\u8BA4")), /* @__PURE__ */ React3.createElement(
    "textarea",
    {
      ref: field,
      "aria-label": "\u6027\u683C",
      value,
      rows: 4,
      maxLength: maxPersonaLength,
      placeholder: "\u76F4\u63A5\u5199\u4E0B\u6027\u683C\u4E0E\u8BF4\u8BDD\u4E60\u60EF\uFF0C\u6216\u70B9\u300CAI \u5E2E\u6211\u5199\u300D",
      onChange: (e) => onChange(e.target.value)
    }
  ), draft && /* @__PURE__ */ React3.createElement("div", { id, className: "writer" }, /* @__PURE__ */ React3.createElement("label", null, "\u4F60\u5E0C\u671B\u5B83\u600E\u4E48\u8BF4\u8BDD\uFF1F", /* @__PURE__ */ React3.createElement(
    "textarea",
    {
      autoFocus: true,
      "aria-label": "\u6027\u683C\u8981\u6C42",
      rows: 2,
      maxLength: maxRequirementsLength,
      placeholder: "\u6BD4\u5982\uFF0C\u6162\u70ED\uFF0C\u719F\u4E86\u7231\u63A5\u6897\uFF0C\u56DE\u6D88\u606F\u5C3D\u91CF\u7B80\u77ED\uFF0C\u5C11\u7528\u8868\u60C5",
      value: draft.requirements,
      onChange: (e) => edit({ requirements: e.target.value, reference: draft.reference })
    }
  )), /* @__PURE__ */ React3.createElement("label", { className: "check" }, /* @__PURE__ */ React3.createElement(
    "input",
    {
      type: "checkbox",
      checked: draft.reference,
      disabled: !value.trim(),
      onChange: (e) => edit({ requirements: draft.requirements, reference: e.target.checked })
    }
  ), "\u53C2\u8003\u5F53\u524D\u6027\u683C"), preview && /* @__PURE__ */ React3.createElement("div", { role: "status" }, /* @__PURE__ */ React3.createElement("div", { className: "preview-label" }, "AI \u751F\u6210\u9884\u89C8"), /* @__PURE__ */ React3.createElement("div", { className: "bubble", "aria-label": "\u6027\u683C\u9884\u89C8" }, preview)), draft.error && /* @__PURE__ */ React3.createElement("p", { className: "danger", role: "alert" }, draft.error), /* @__PURE__ */ React3.createElement("div", { className: "bar" }, /* @__PURE__ */ React3.createElement("small", { className: "grow" }, !available ? "\u8BF7\u5148\u9009\u62E9\u5DE5\u4F5C\u533A\u548C\u6A21\u578B\u3002" : preview ? "\u91C7\u7528\u540E\u53EF\u7EE7\u7EED\u7F16\u8F91\uFF0C\u4FDD\u5B58\u8BBE\u7F6E\u540E\u751F\u6548\u3002" : "\u4F7F\u7528\u6240\u9009\u6A21\u578B\uFF0C\u4F1A\u6D88\u8017\u989D\u5EA6\u3002\u751F\u6210\u540E\u53EF\u5148\u9884\u89C8\u3002"), /* @__PURE__ */ React3.createElement(
    "button",
    {
      className: preview ? "" : "main",
      disabled: busy || writing || !available || !draft.requirements.trim(),
      onClick: generate
    },
    writing ? "\u751F\u6210\u4E2D\u2026" : preview ? "\u91CD\u65B0\u751F\u6210" : "\u751F\u6210\u6027\u683C"
  ), preview && /* @__PURE__ */ React3.createElement(
    "button",
    {
      className: "main",
      disabled: busy || writing,
      onClick: () => {
        onChange(preview);
        edit(void 0);
        field.current?.focus();
      }
    },
    "\u91C7\u7528\u8FD9\u7248"
  ))));
}

// src/client/SettingsTabs.tsx
var React4 = __toESM(require("react"), 1);
var tabs = [
  [
    "account",
    "\u8D26\u53F7\u767B\u5F55",
    "M16 21v-2a5 5 0 0 0-5-5H8a5 5 0 0 0-5 5v2M13.5 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0ZM16 11l2 2 4-5"
  ],
  [
    "config",
    "\u8FD0\u884C\u914D\u7F6E",
    "M3 7h4m4 0h10M3 17h10m4 0h4M11 7a2 2 0 1 1-4 0 2 2 0 1 1 4 0Zm6 10a2 2 0 1 1-4 0 2 2 0 1 1 4 0Z"
  ],
  ["contacts", "\u6307\u5B9A\u4F1A\u8BDD", "M3 4h14v11H8l-5 4V4ZM7 9h.1M10 9h.1M13 9h.1M20 8h1v13l-4-3h-6"],
  ["reply", "\u81EA\u52A8\u56DE\u590D", "M21 12a9 9 0 0 1-9 9H3l1.6-4A9 9 0 1 1 21 12ZM11 8l-3 3 3 3m-3-3h5a3 3 0 0 1 3 3v1"],
  ["feed", "\u81EA\u52A8\u5237\u6D41", "M4 5h16v14H4zM8 9h8M8 13h5M8 17h3"],
  ["logs", "\u7EDF\u8BA1", "M3 11a9 9 0 1 1 2 7M3 5v6h6m3-4v5l3 2"]
];
function SettingsTabs({ current, onSelect, dirty, children }) {
  const id = React4.useId();
  const navigate = (event, index) => {
    let next;
    switch (event.key) {
      case "ArrowLeft":
        next = (index + tabs.length - 1) % tabs.length;
        break;
      case "ArrowRight":
        next = (index + 1) % tabs.length;
        break;
      case "Home":
        next = 0;
        break;
      case "End":
        next = tabs.length - 1;
        break;
      default:
        return;
    }
    event.preventDefault();
    const tab = tabs[next][0];
    onSelect(tab);
    document.getElementById(id + tab)?.focus();
  };
  return /* @__PURE__ */ React4.createElement(React4.Fragment, null, /* @__PURE__ */ React4.createElement("div", { role: "tablist", "aria-label": "\u6296\u97F3\u6F2B\u6E38\u8BBE\u7F6E" }, tabs.map(([tab, label, icon], i) => /* @__PURE__ */ React4.createElement(
    "button",
    {
      type: "button",
      key: tab,
      role: "tab",
      id: id + tab,
      "aria-controls": id + "-panel-" + tab,
      "aria-selected": tab === current,
      tabIndex: tab === current ? 0 : -1,
      title: dirty.has(tab) ? "\u6709\u672A\u4FDD\u5B58\u7684\u4FEE\u6539" : void 0,
      onClick: () => onSelect(tab),
      onKeyDown: (e) => navigate(e, i)
    },
    /* @__PURE__ */ React4.createElement(
      "svg",
      {
        "aria-hidden": "true",
        width: "17",
        height: "17",
        viewBox: "0 0 24 24",
        fill: "none",
        stroke: "currentColor",
        strokeWidth: "1.8",
        strokeLinecap: "round",
        strokeLinejoin: "round"
      },
      /* @__PURE__ */ React4.createElement("path", { d: icon })
    ),
    label
  ))), tabs.map(([tab]) => /* @__PURE__ */ React4.createElement(
    "div",
    {
      key: tab,
      role: "tabpanel",
      id: id + "-panel-" + tab,
      "aria-labelledby": id + tab,
      hidden: tab !== current,
      tabIndex: 0
    },
    tab === current && children
  )));
}

// src/client/UpdateHeader.tsx
var React5 = __toESM(require("react"), 1);

// src/client/updates.ts
var currentVersion = "0.1.0-alpha.37";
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
var reinstall = "\u5F53\u524D\u5B89\u88C5\u65B9\u5F0F\u4E0D\u652F\u6301\u76F4\u63A5\u66F4\u65B0\u3002\u8BF7\u590D\u5236\u65B0\u7248\u5730\u5740\uFF0C\u4FDD\u5B58\u8BBE\u7F6E\u5E76\u70B9\u51FB\u300C\u505C\u6B62\u6296\u97F3\u6F2B\u6E38\u300D\uFF0C\u5728\u300C\u63D2\u4EF6\u300D\u4E2D\u5378\u8F7D\u65E7\u7248\u540E\u91CD\u65B0\u5B89\u88C5\u3002";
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
      const bundle = result?.ok ? result.value.find((item) => item.name === name) : void 0;
      let newerThanInstalled = false;
      if (bundle?.version) {
        try {
          newerThanInstalled = compareVersions(release.version, bundle.version) > 0;
        } catch {
        }
      }
      if (bundle?.version && bundle.version !== currentVersion && !newerThanInstalled) {
        return message("\u5DF2\u5B89\u88C5\u7248\u672C\u4E0D\u4F4E\u4E8E\u53EF\u7528\u66F4\u65B0\uFF0C\u8BF7\u91CD\u542F DSH \u540E\u518D\u68C0\u67E5\u3002");
      }
      if (service && bundle && (bundle.version === currentVersion || newerThanInstalled) && bundle.update === "git" && pinnedGitHub.exec(bundle.source ?? "")?.[1] === repository && typeof service.updateBundle === "function") {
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
            message: "\u4E13\u7528\u6D4F\u89C8\u5668\u672A\u5173\u95ED\uFF0C\u5DF2\u53D6\u6D88\u66F4\u65B0\u3002\u8BF7\u5728\u300C\u8D26\u53F7\u767B\u5F55\u300D\u4E2D\u70B9\u51FB\u300C\u505C\u6B62\u6296\u97F3\u6F2B\u6E38\u300D\u540E\u91CD\u8BD5\u3002"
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
  const id = React5.useId();
  const [open, setOpen] = React5.useState(false);
  const [tag, setTag] = React5.useState(tags[0]);
  const [cache, setCache] = React5.useState({});
  const notes = cache[tag.name];
  React5.useEffect(() => {
    if (!open || notes) return;
    const request = new AbortController();
    void updates.loadNotes(tag, request.signal).then((result) => {
      if (!request.signal.aborted) setCache((previous) => ({ ...previous, [tag.name]: result }));
    });
    return () => request.abort();
  }, [open, notes, tag, updates]);
  return /* @__PURE__ */ React5.createElement(React5.Fragment, null, /* @__PURE__ */ React5.createElement(
    "button",
    {
      type: "button",
      className: "notes-toggle",
      "aria-controls": id,
      "aria-expanded": open,
      onClick: () => setOpen(!open)
    },
    open ? "\u6536\u8D77\u66F4\u65B0\u5185\u5BB9" : "\u67E5\u770B\u66F4\u65B0\u5185\u5BB9"
  ), /* @__PURE__ */ React5.createElement("div", { hidden: !open, id, className: "release-notes" }, open && /* @__PURE__ */ React5.createElement(React5.Fragment, null, tags.length === 1 ? /* @__PURE__ */ React5.createElement("strong", null, "v", tag.version) : /* @__PURE__ */ React5.createElement(
    "select",
    {
      "aria-label": "\u66F4\u65B0\u5185\u5BB9\u7248\u672C",
      value: tag.name,
      onChange: (e) => setTag(tags[e.currentTarget.selectedIndex])
    },
    tags.map((item) => /* @__PURE__ */ React5.createElement("option", { key: item.name, value: item.name }, "v", item.version, item.version === currentVersion ? "\uFF08\u5F53\u524D\uFF09" : item === tags[0] ? "\uFF08\u6700\u65B0\uFF09" : ""))
  ), /* @__PURE__ */ React5.createElement("div", { role: "status" }, !notes ? "\u6B63\u5728\u8BFB\u53D6\u66F4\u65B0\u5185\u5BB9\u2026" : "error" in notes ? /* @__PURE__ */ React5.createElement(React5.Fragment, null, notes.error, " ", /* @__PURE__ */ React5.createElement("button", { type: "button", onClick: () => setCache({ ...cache, [tag.name]: void 0 }) }, "\u91CD\u8BD5")) : notes.text || "\u6B64\u7248\u672C\u6682\u65E0\u66F4\u65B0\u8BF4\u660E\u3002"))));
}
function UpdateHeader({ updates, state, phase, autoReply, busy, changed, stop }) {
  const [copyStatus, setCopyStatus] = React5.useState("");
  const checking = state.phase === "checking" || state.phase === "installing";
  React5.useEffect(() => {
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
  return /* @__PURE__ */ React5.createElement("header", { className: "updates" }, /* @__PURE__ */ React5.createElement("div", { className: "bar" }, /* @__PURE__ */ React5.createElement("h2", null, "\u6296\u97F3\u6F2B\u6E38"), /* @__PURE__ */ React5.createElement("small", { className: "grow", "aria-label": "\u5F53\u524D\u7248\u672C " + currentVersion }, "v", currentVersion), /* @__PURE__ */ React5.createElement(
    "span",
    {
      className: "tag " + (phase === "running" ? "success" : ["verify", "error"].includes(phase) ? "danger" : "")
    },
    phase === "ready" && autoReply ? "\u81EA\u52A8\u56DE\u590D\u5F85\u6062\u590D" : states[phase]
  ), /* @__PURE__ */ React5.createElement("button", { type: "button", disabled: checking, onClick: check }, "\u68C0\u67E5\u66F4\u65B0")), (state.phase === "available" || state.phase === "manual") && /* @__PURE__ */ React5.createElement("div", { className: "bar new-release" }, /* @__PURE__ */ React5.createElement("strong", { className: "grow", role: "status" }, "\u53D1\u73B0\u65B0\u7248\u672C v", state.release.version, " \xB7 ", state.release.source), state.phase === "available" ? /* @__PURE__ */ React5.createElement(
    "button",
    {
      type: "button",
      className: "main",
      disabled: busy || changed,
      onClick: () => void updates.install(phase === "stopped" ? void 0 : stop)
    },
    "\u66F4\u65B0\u81F3 v",
    state.release.version
  ) : /* @__PURE__ */ React5.createElement("button", { type: "button", onClick: () => void copy(state.release.spec) }, copyStatus || "\u590D\u5236\u5B89\u88C5\u5730\u5740")), /* @__PURE__ */ React5.createElement("div", { className: "bar" }, /* @__PURE__ */ React5.createElement("small", { role: "status" }, state.message), "release" in state && state.release.tags.length > 0 && /* @__PURE__ */ React5.createElement(Notes, { key: state.release.spec, tags: state.release.tags, updates })), state.phase === "available" && changed && /* @__PURE__ */ React5.createElement("p", null, "\u8BF7\u5148\u4FDD\u5B58\u8BBE\u7F6E\u6216\u653E\u5F03\u66F4\u6539\uFF0C\u518D\u5B89\u88C5\u66F4\u65B0\u3002"), state.phase === "available" && phase !== "stopped" && /* @__PURE__ */ React5.createElement("p", null, "\u66F4\u65B0\u4F1A\u5173\u95ED\u4E13\u7528\u6D4F\u89C8\u5668\u5E76\u6E05\u9664\u672A\u53D1\u56DE\u590D\uFF0C\u4FDD\u7559\u672C\u673A\u767B\u5F55\u3002\u91CD\u65B0\u52A0\u8F7D\u540E\u6309\u539F\u6765\u7684\u5F00\u5173\u72B6\u6001\u6062\u590D\u3002"), state.phase === "manual" && /* @__PURE__ */ React5.createElement("code", null, state.release.spec));
}

// src/client.tsx
async function call(requestBody) {
  const res = await window.fetch(new URL(route.slice(1), document.baseURI), {
    cache: "no-store",
    mode: "same-origin",
    ...requestBody ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(requestBody) } : {}
  });
  const body = await res.text();
  let data;
  try {
    data = JSON.parse(body);
  } catch {
    throw new Error(res.ok ? "DSH \u8FD4\u56DE\u4E86\u65E0\u6CD5\u8BC6\u522B\u7684\u6570\u636E\u3002" : "\u6682\u65F6\u65E0\u6CD5\u8FDE\u63A5 DSH \u5BBF\u4E3B\uFF0C\u8BF7\u68C0\u67E5\u63D2\u4EF6\u662F\u5426\u5DF2\u52A0\u8F7D\u3002");
  }
  if (!res.ok) {
    const message = data && typeof data === "object" && "error" in data && typeof data.error === "string" ? data.error : "\u64CD\u4F5C\u5931\u8D25";
    throw new Error(message);
  }
  return data;
}
var css = `
.dy-roam{
  --line:var(--dsw-alias-border-l2,#8893a439);
  --soft:color-mix(in srgb,currentColor 4%,transparent);
  --mute:var(--dsw-alias-label-secondary,light-dark(#656d7b,#adb5c3));
  --act:var(--dsw-alias-accent-primary,#3569de);
  --link:var(--dsw-alias-accent-primary,light-dark(#275ac4,#81aaff));
  container:roam / inline-size;width:100%;min-width:0;max-width:740px;
  font-size:13px;line-height:1.6;overflow-wrap:anywhere;padding-bottom:30px
}
.dy-roam *{box-sizing:border-box}
.dy-roam h2,.dy-roam h3,.dy-roam p{margin:0}
.dy-roam h2{font-size:19px;font-weight:600}.dy-roam h3{font-size:14px;font-weight:600}
.dy-roam .bar{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.dy-roam .grow{flex:1 1 auto;min-width:0;overflow-wrap:anywhere}
.dy-roam .box{margin:16px 0;border:1px solid var(--line);border-radius:14px;padding:18px;display:grid;grid-template-columns:minmax(0,1fr);gap:12px}
.dy-roam .grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(200px,100%),1fr));gap:12px}
.dy-roam .rules{grid-template-columns:repeat(2,minmax(0,1fr))}
.dy-roam .row{border-top:1px solid var(--line);padding-top:12px}
.dy-roam .muted,.dy-roam small{font-size:12px;color:var(--mute);font-weight:400}
.dy-roam button,.dy-roam input,.dy-roam textarea,.dy-roam select{color:inherit;font:inherit;background:transparent;border:1px solid var(--line);border-radius:8px;padding:7px 10px;max-width:100%;min-width:0}
.dy-roam label{display:grid;gap:4px;min-width:0}
.dy-roam input:not([type=checkbox]),.dy-roam select,.dy-roam textarea{width:100%;background:var(--soft)}
.dy-roam input[type=checkbox]{accent-color:var(--act);width:16px;height:16px;margin:0}
.dy-roam select option{background:Canvas;color:CanvasText}
.dy-roam button[role=switch]{display:inline-flex;align-items:center;gap:8px;border:none;padding:6px 0;font-weight:500}
.dy-roam button[role=switch]:before{content:'';width:32px;height:18px;border-radius:12px;background:radial-gradient(circle at 9px 50%,white 6px,transparent 7px) var(--mute)}
.dy-roam button[role=switch][aria-checked=true]:before{background:radial-gradient(circle at 23px 50%,white 6px,transparent 7px) var(--act)}
.dy-roam button{cursor:pointer}
.dy-roam button:hover:not(:disabled){border-color:var(--act)}
.dy-roam button:disabled{opacity:.48;cursor:default}
.dy-roam [role=tablist]{display:flex;flex-wrap:wrap;gap:4px;margin-top:16px;box-shadow:inset 0 -1px var(--line)}
.dy-roam button[role=tab]{position:relative;flex:1 1 120px;display:flex;align-items:center;justify-content:center;gap:7px;white-space:nowrap;padding:11px 8px;border:0;border-radius:7px;color:var(--mute);font-weight:500}
.dy-roam [role=tab]:hover{color:inherit;background:var(--soft)}
.dy-roam [role=tab][aria-selected=true]{color:var(--link);box-shadow:inset 0 -2px currentColor;font-weight:600}
.dy-roam [role=tab]:focus-visible{outline:2px solid var(--act);outline-offset:-3px}
.dy-roam [role=tab][title]:after{content:'';position:absolute;top:6px;right:6px;width:6px;height:6px;background:var(--link);border-radius:50%}
.dy-roam .guide{padding:9px 12px;border-radius:8px;background:var(--soft)}
.dy-roam .jump{border:none;color:var(--link);padding:0}
.dy-roam .jump:hover{text-decoration:underline}
.dy-roam .check{display:flex;gap:8px;align-items:flex-start}
.dy-roam .check input[type=checkbox]{flex-shrink:0;margin-top:2px}
.dy-roam .save{display:grid;gap:8px}
.dy-roam .main{background:var(--act);border-color:transparent;color:white;font-weight:500}
.dy-roam .danger{color:#d84c4c}
.dy-roam button.danger{color:light-dark(#bd2936,#ff858e);border-color:color-mix(in srgb,currentColor 55%,transparent)}
.dy-roam button.danger:hover:not(:disabled){background:color-mix(in srgb,currentColor 10%,transparent);border-color:currentColor}
.dy-roam button.main.danger{background:#c73542;border-color:transparent;color:white}
.dy-roam button.main.danger:hover:not(:disabled){background:#b52936;border-color:transparent}
.dy-roam .tag{display:inline-flex;align-items:center;gap:6px;border-radius:16px;background:var(--soft);padding:3px 10px;font-size:12px}
.dy-roam .tag:before{display:block;content:'';width:7px;height:7px;background:currentColor;border-radius:50%}
.dy-roam .success{color:#13a178}
.dy-roam textarea{resize:vertical;line-height:1.65}
.dy-roam .numbers{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:12px;padding:14px 16px;background:var(--soft);border-radius:10px}
.dy-roam .feed-numbers{grid-template-columns:repeat(auto-fit,minmax(76px,1fr))}
.dy-roam .numbers strong{display:block;font-size:20px;font-weight:600;font-variant-numeric:tabular-nums}
.dy-roam .log{display:grid;grid-template-columns:auto 1fr;gap:16px;align-items:baseline}
.dy-roam .log small{font-variant-numeric:tabular-nums}
.dy-roam .empty{text-align:center;padding:20px 0}
.dy-roam .browser-settings button[aria-expanded]{border:0;padding:0;width:100%;text-align:left;font-weight:500}
.dy-roam .browser-settings button[aria-expanded]:hover{color:var(--link)}
.dy-roam .browser-settings button[aria-expanded] small{text-align:right}
.dy-roam .browser-fields{display:grid;gap:10px;grid-template-columns:minmax(0,1fr);margin-top:12px}
.dy-roam .picker{display:grid;gap:10px;background:var(--soft);border-radius:10px;padding:12px;grid-template-columns:minmax(0,1fr)}
.dy-roam .picker .bar{gap:14px}
.dy-roam .choices{max-height:245px;overflow:auto;overscroll-behavior:contain}
.dy-roam .choices label{display:flex;align-items:center;gap:10px;padding:9px 6px;border-radius:6px}
.dy-roam .choices label:has(input:enabled){cursor:pointer}
.dy-roam .choices label:has(input:disabled){color:var(--mute)}
.dy-roam .choices label:has(input:enabled):hover{background:var(--soft)}
.dy-roam .choices label:has(input:checked:enabled){background:color-mix(in srgb,var(--act) 9%,transparent)}
.dy-roam .choices input,.dy-roam .choices label>small{flex-shrink:0}
@container roam (max-width:510px){
  .dy-roam [role=tab] svg{display:none}
  .dy-roam [role=tablist]{gap:0}
  .dy-roam button[role=tab]{font-size:12px;padding:11px 3px}
  .dy-roam .box{padding:14px}
  .dy-roam .numbers{grid-template-columns:repeat(2,minmax(0,1fr))}
}
.dy-roam .bubble{background:var(--soft);padding:10px 14px;border-radius:10px;white-space:pre-wrap;user-select:text}
.dy-roam button.assist{display:inline-flex;align-items:center;gap:5px;color:var(--link)}
.dy-roam .writer{display:grid;grid-template-columns:minmax(0,1fr);gap:10px;padding:12px;border-radius:10px;background:color-mix(in srgb,var(--act) 6%,transparent)}
.dy-roam .writer textarea,.dy-roam .writer .bubble{background:Canvas;color:CanvasText}
.dy-roam .writer .preview-label{color:var(--link);margin-bottom:5px;font-weight:500}
.dy-roam .writer small{flex-basis:220px}
.dy-roam .notice{position:sticky;top:0;z-index:1;background:Canvas;color:CanvasText;border:1px solid var(--line);border-radius:9px;margin-top:8px;padding:10px}
.dy-roam .notice .grow{flex-basis:250px}
.dy-roam .notice .bar{margin-left:auto}
.dy-roam .takeover{display:grid;gap:4px;padding:10px 12px;border-left:3px solid var(--act);border-radius:6px;background:color-mix(in srgb,var(--act) 7%,transparent)}
.dy-roam .feed-window{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr) auto;gap:12px;align-items:end}
.dy-roam .updates{display:grid;gap:5px}
.dy-roam .updates button{padding:4px 10px}
.dy-roam .new-release{margin-top:5px}
.dy-roam .updates .notes-toggle{color:var(--link);border:0;padding:0;font-size:12px}
.dy-roam .release-notes,.dy-roam .updates code{padding:10px 12px;border:1px solid var(--line);border-radius:9px;flex:0 0 100%;min-width:0}
.dy-roam .release-notes select{width:auto;padding:3px 8px}
.dy-roam .release-notes [role=status]{margin-top:6px;white-space:pre-wrap;max-height:240px;overflow:auto;user-select:text}
.dy-roam .updates code{user-select:all;font-size:12px;background:var(--soft)}
`;
var time = (t) => new Date(t).toLocaleTimeString("zh-CN", { hour12: false });
function Icon({ size = 18, active }) {
  return /* @__PURE__ */ React6.createElement(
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
    /* @__PURE__ */ React6.createElement("path", { d: "M21 11a9 9 0 0 1-9 9H4l1.6-3A9 9 0 1 1 21 11Z" }),
    /* @__PURE__ */ React6.createElement("path", { d: "M9 13v-3m3 5V7m3 6v-3" })
  );
}
function Panel({ updates }) {
  const takeoverHint = React6.useId();
  const replyHint = React6.useId();
  const memoryHint = React6.useId();
  const updateState = React6.useSyncExternalStore(updates.subscribe, updates.getSnapshot);
  const installing = updateState.phase === "installing";
  const [v, view] = React6.useState();
  const [s, edit] = React6.useState({ ...defaults });
  const [browserDraft, editBrowser] = React6.useState();
  const revision = React6.useRef(-1);
  const [tab, setTab] = React6.useState("account");
  const dirty = React6.useRef(/* @__PURE__ */ new Set());
  const [cat, catalog] = React6.useState({ workspaces: [], models: [] });
  const [efforts, setEfforts] = React6.useState([]);
  const [statsRange, setStatsRange] = React6.useState("24h");
  const [stats, setStats] = React6.useState({
    received: 0,
    sent: 0,
    calls: 0,
    tokens: 0,
    feed: { videos: 0, likes: 0, favorites: 0, comments: 0, shares: 0, failures: 0 }
  });
  const [statsError, setStatsError] = React6.useState("");
  const [notice, setNotice] = React6.useState();
  const report = (text) => setNotice({ kind: "error", text });
  const error = notice?.kind === "error" ? notice.text : "";
  const [busy, loading] = React6.useState(false);
  const [input, question] = React6.useState("");
  const [answer, reply] = React6.useState("");
  const writer = usePersonaWriter(s, v?.account, (request) => call({ op: "writePersona", ...request }));
  React6.useEffect(() => reply(""), [s.role, s.aiName, s.markFirstReply, s.persona]);
  const sequence = React6.useRef(0);
  const accept = (data, reset = false) => {
    view(data);
    if (reset || !dirty.current.size && revision.current !== data.revision) {
      dirty.current.clear();
      edit(data.settings);
      revision.current = data.revision;
    }
  };
  const update = (k, value) => {
    dirty.current.add(tab);
    edit((prev) => ({ ...prev, [k]: value }));
    if (notice?.kind === "success") setNotice(void 0);
  };
  const refresh = () => call({ op: "catalog" }).then(catalog).catch((e) => report(e.message));
  React6.useEffect(() => {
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
  React6.useEffect(() => {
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
  React6.useEffect(() => {
    if (tab !== "logs") return;
    let done = false;
    let timer = 0;
    const load = async () => {
      try {
        const next = await call({ op: "statistics", range: statsRange });
        if (!done) {
          setStats(next);
          setStatsError("");
        }
      } catch (e) {
        if (!done) setStatsError(e.message);
      }
    };
    void load();
    timer = window.setInterval(load, 5e3);
    return () => {
      done = true;
      window.clearInterval(timer);
    };
  }, [tab, statsRange]);
  const run = async (data, success = "") => {
    const { op } = data;
    sequence.current++;
    loading(true);
    setNotice(void 0);
    try {
      const next = await call(data);
      sequence.current++;
      accept(next, op === "configure" || op === "logout");
      if (op === "setBrowser" || op === "logout") editBrowser(void 0);
      if ((op === "stop" || op === "prepareUpdate") && next.phase !== "stopped")
        throw new Error("\u4E13\u7528\u6D4F\u89C8\u5668\u5C1A\u672A\u5173\u95ED\uFF0C\u8BF7\u91CD\u8BD5\u3002");
      if (op === "logout") {
        writer.edit(void 0);
        reply("");
        question("");
      }
      if (success) setNotice({ kind: "success", text: success });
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
    setNotice(void 0);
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
  const openLogFile = async () => {
    loading(true);
    setNotice(void 0);
    try {
      await call({ op: "openLogs" });
      setNotice({ kind: "success", text: "\u5DF2\u6253\u5F00\u8FD0\u884C\u8BB0\u5F55\u65E5\u5FD7\u6587\u4EF6\u3002" });
    } catch (e) {
      report(e.message);
    } finally {
      loading(false);
    }
  };
  if (!v) return /* @__PURE__ */ React6.createElement("div", { role: "status" }, error || "\u6B63\u5728\u8FDE\u63A5\u6296\u97F3\u6F2B\u6E38\u2026");
  const running = v.phase === "running";
  const ready = v.phase === "ready";
  const connecting = v.phase === "starting" || v.phase === "restoring";
  const active = v.phase === "manual" || v.phase === "manualLogin";
  const stopped = v.phase === "stopped" && !!v.account;
  const login = needsLogin(v.phase, v.account);
  const confirmLogout = notice?.kind === "logout" && notice.account === v.account;
  const forget = notice?.kind === "forget" && notice.revision === v.revision ? notice : void 0;
  const feedClear = notice?.kind === "feedClear" && notice.revision === v.revision;
  const confirm = confirmLogout || forget || feedClear;
  const message = notice?.kind === "success" ? notice.text : "";
  const connectLabel = v.phase === "manual" ? "\u6062\u590D\u540E\u53F0" : v.phase === "unconfirmed" ? "\u91CD\u65B0\u6838\u5BF9\u8D26\u53F7" : "\u5F00\u59CB\u6296\u97F3\u6F2B\u6E38";
  const historyHint = "\u63A5\u7BA1\u671F\u95F4\u7684\u5BF9\u8BDD\u53EA\u7528\u4F5C\u4E0A\u4E0B\u6587\uFF0C\u4E0D\u8865\u53D1\u3002";
  const resumeHint = "\u6838\u5BF9\u539F\u8D26\u53F7\u540E\u4F1A\u6062\u590D\u81EA\u52A8\u56DE\u590D\u3002" + historyHint;
  const modelIndex = cat.models.findIndex((m) => m.provider === s.provider && m.id === s.model);
  const canPreview = modelIndex >= 0 && cat.workspaces.some((w) => w.id === s.workspace);
  const changed = dirty.current.size > 0;
  const pendingBrowser = !!browserDraft && !v.activeBrowser && !active;
  const selectTab = (next) => {
    if (next === tab) return;
    setNotice(void 0);
    setTab(next);
  };
  const groups = v.groups ?? [];
  const contacts = [...v.friends, ...groups];
  const hasReplyTarget = contacts.some((f) => f.enabled);
  const pendingChats = v.uncertain.filter(
    (id) => !v.withDraft?.includes(id) && !v.waiting?.includes(id) && !v.retrying?.includes(id)
  );
  const goTo = (target, label) => /* @__PURE__ */ React6.createElement("button", { type: "button", className: "jump", onClick: () => selectTab(target) }, label);
  const links = (ids) => ids.length ? goTo("contacts", "\u67E5\u770B\u6307\u5B9A\u4F1A\u8BDD") : null;
  const connectionHint = /* @__PURE__ */ React6.createElement(React6.Fragment, null, active ? "\u63A5\u7BA1\u671F\u95F4\uFF0CAI \u56DE\u590D\u5DF2\u6682\u505C\u3002\u5173\u95ED\u4E13\u7528\u7A97\u53E3\u540E\u81EA\u52A8\u6062\u590D\u540E\u53F0\u8FDE\u63A5\u3002" : connecting ? v.note || "\u6B63\u5728\u8FDE\u63A5\u540E\u53F0\uFF0C\u8BF7\u7A0D\u5019\u3002" : stopped ? "\u6F2B\u6E38\u5DF2\u505C\u6B62\u3002\u8BF7\u5148\u5F00\u59CB\u6296\u97F3\u6F2B\u6E38\u3002" : v.phase === "error" && v.note ? v.note : "\u8BF7\u5148\u767B\u5F55\u6296\u97F3\u8D26\u53F7\u5E76\u8FDE\u63A5\u540E\u53F0\u3002", v.resumeAfterTakeover && resumeHint, !connecting && goTo("account", "\u524D\u5F80\u8D26\u53F7\u767B\u5F55"));
  const numeric = (k, label, min, max) => /* @__PURE__ */ React6.createElement("label", null, label, /* @__PURE__ */ React6.createElement(
    "input",
    {
      type: "number",
      min,
      max,
      value: s[k],
      onChange: (e) => update(k, Number(e.target.value))
    }
  ));
  return /* @__PURE__ */ React6.createElement("section", { className: "dy-roam" }, /* @__PURE__ */ React6.createElement("style", null, css), /* @__PURE__ */ React6.createElement(
    UpdateHeader,
    {
      updates,
      state: updateState,
      phase: v.phase,
      autoReply: v.autoReply,
      busy: busy || writer.writing,
      changed: changed || !!browserDraft,
      stop: () => run({ op: "prepareUpdate" })
    }
  ), /* @__PURE__ */ React6.createElement("div", { inert: installing }, /* @__PURE__ */ React6.createElement(
    SettingsTabs,
    {
      current: tab,
      onSelect: selectTab,
      dirty: browserDraft ? /* @__PURE__ */ new Set([...dirty.current, "account"]) : dirty.current
    },
    (error || message || busy || confirm) && /* @__PURE__ */ React6.createElement("div", { className: "notice bar", role: error || confirm ? "alert" : "status" }, confirm ? /* @__PURE__ */ React6.createElement(React6.Fragment, null, /* @__PURE__ */ React6.createElement("span", { className: "grow" }, forget ? /* @__PURE__ */ React6.createElement(React6.Fragment, null, forget.friend ? `\u5C06\u6E05\u7A7A\u4E0E\u300C${forget.friend.name}\u300D\uFF08\u5C3E\u53F7 ${forget.friend.id.slice(-6)}\uFF09\u7684\u672C\u673A\u8BB0\u5FC6` : "\u5C06\u6E05\u7A7A\u5F53\u524D\u8D26\u53F7\u7684\u5168\u90E8\u672C\u673A\u8BB0\u5FC6\uFF0C\u5305\u62EC\u5DF2\u79FB\u9664\u7684\u597D\u53CB\u548C\u7FA4\u804A", "\uFF0C\u5E76\u53D6\u6D88\u76F8\u5E94\u7684\u5F85\u53D1\u56DE\u590D\u3002\u6B64\u64CD\u4F5C\u65E0\u6CD5\u64A4\u9500\uFF0C\u4E0D\u5F71\u54CD\u6296\u97F3\u804A\u5929\u8BB0\u5F55\uFF0C\u4E5F\u4E0D\u4F1A\u5220\u9664 DSH \u9644\u4EF6\u3002") : feedClear ? "\u5C06\u6E05\u7A7A\u5F53\u524D\u8D26\u53F7\u7684\u5237\u6D41\u4E0A\u4E0B\u6587\u3001\u4F5C\u54C1\u53BB\u91CD\u8BB0\u5F55\u548C\u6700\u8FD1\u5237\u6D41\u5217\u8868\u3002\u6B64\u64CD\u4F5C\u65E0\u6CD5\u64A4\u9500\uFF0C\u4E0D\u5F71\u54CD\u597D\u53CB\u548C\u7FA4\u804A\u8BB0\u5FC6\u3002" : "\u5C06\u5173\u95ED\u4E13\u7528\u6D4F\u89C8\u5668\uFF0C\u6E05\u9664\u672C\u673A\u767B\u5F55\u3001\u597D\u53CB\u540D\u5355\u3001\u7FA4\u804A\u540D\u5355\u548C\u8D26\u53F7\u8BBE\u7F6E\u3002\u4FDD\u7559\u672C\u673A\u804A\u5929\u8BB0\u5FC6\u548C\u6D4F\u89C8\u5668\u9009\u62E9\u3002\u6B64\u64CD\u4F5C\u65E0\u6CD5\u64A4\u9500\uFF0C\u4E0D\u5F71\u54CD\u5176\u4ED6\u8BBE\u5907\u3002"), /* @__PURE__ */ React6.createElement("div", { className: "bar" }, /* @__PURE__ */ React6.createElement(
      "button",
      {
        className: "main danger",
        disabled: busy,
        onClick: () => {
          if (feedClear) return run({ op: "clearFeedMemory", revision: v.revision }, "\u5DF2\u6E05\u7A7A\u5F53\u524D\u8D26\u53F7\u7684\u5237\u6D41\u8BB0\u5FC6");
          if (!forget) return run({ op: "logout" });
          const { friend, revision: revision2 } = forget;
          return friend ? run(
            {
              op: isGroup(friend.id) ? "group" : "friend",
              id: friend.id,
              action: "forget",
              revision: revision2
            },
            isGroup(friend.id) ? "\u5DF2\u6E05\u7A7A\u8FD9\u4E2A\u7FA4\u7684\u672C\u673A\u8BB0\u5FC6" : "\u5DF2\u6E05\u7A7A\u8FD9\u4F4D\u597D\u53CB\u7684\u672C\u673A\u8BB0\u5FC6"
          ) : run({ op: "forgetAll", revision: revision2 }, "\u5DF2\u6E05\u7A7A\u5F53\u524D\u8D26\u53F7\u7684\u5168\u90E8\u672C\u673A\u8BB0\u5FC6");
        }
      },
      feedClear || forget ? "\u786E\u8BA4\u6E05\u7A7A" : "\u786E\u8BA4\u6E05\u9664\u5E76\u9000\u51FA"
    ), /* @__PURE__ */ React6.createElement("button", { autoFocus: true, onClick: () => setNotice(void 0) }, "\u53D6\u6D88"))) : /* @__PURE__ */ React6.createElement(React6.Fragment, null, /* @__PURE__ */ React6.createElement("span", { className: "grow " + (error ? "danger" : "") }, error || (busy ? "\u6B63\u5728\u5904\u7406\u2026" : message)), !busy && /* @__PURE__ */ React6.createElement("button", { onClick: () => setNotice(void 0) }, "\u5173\u95ED"))),
    tab === "account" && /* @__PURE__ */ React6.createElement("div", { className: "box" }, /* @__PURE__ */ React6.createElement("div", { className: "bar" }, /* @__PURE__ */ React6.createElement("h3", { className: "grow" }, v.account || "\u8FDE\u63A5\u6296\u97F3\u8D26\u53F7"), v.account && /* @__PURE__ */ React6.createElement(
      "button",
      {
        className: "danger",
        disabled: busy,
        onClick: () => setNotice(confirmLogout ? void 0 : { kind: "logout", account: v.account })
      },
      "\u9000\u51FA / \u6362\u53F7"
    )), active ? /* @__PURE__ */ React6.createElement("div", { className: "takeover", role: "status" }, /* @__PURE__ */ React6.createElement("strong", null, "\u63A5\u7BA1\u671F\u95F4\uFF0CAI \u56DE\u590D\u5DF2\u6682\u505C"), /* @__PURE__ */ React6.createElement("p", null, v.note, "\u76F4\u63A5\u5173\u95ED\u4E13\u7528\u7A97\u53E3\u540E\u81EA\u52A8\u6062\u590D\u540E\u53F0\u8FDE\u63A5\u3002", v.resumeAfterTakeover ? resumeHint : "AI \u56DE\u590D\u4FDD\u6301\u6682\u505C\u3002"), /* @__PURE__ */ React6.createElement("p", null, "\u70B9\u51FB\u4E0B\u65B9\u300C\u505C\u6B62\u6296\u97F3\u6F2B\u6E38\u300D\u4F1A\u4FDD\u7559\u767B\u5F55\uFF0C\u4E0D\u518D\u81EA\u52A8\u6062\u590D\u540E\u53F0\u3002")) : /* @__PURE__ */ React6.createElement("p", { role: v.phase === "verify" ? "alert" : "status" }, ready && v.autoReply ? v.note : ready || running ? "\u8D26\u53F7\u5DF2\u767B\u5F55\uFF0C\u540E\u53F0\u5DF2\u8FDE\u63A5\u3002" : login && !v.account && v.phase === "stopped" ? "\u5728\u4E13\u7528\u6D4F\u89C8\u5668\u7A97\u53E3\u4E2D\u5B8C\u6210\u626B\u7801\u548C\u9A8C\u8BC1\uFF0C\u5173\u7A97\u540E\u81EA\u52A8\u8FDE\u63A5\u540E\u53F0\u3002" : v.note, v.resumeAfterTakeover && resumeHint), /* @__PURE__ */ React6.createElement("div", { className: "bar", role: "group", "aria-label": "\u6296\u97F3\u6F2B\u6E38\u603B\u63A7" }, !running && !ready && !connecting && (login ? /* @__PURE__ */ React6.createElement(
      "button",
      {
        className: "main",
        disabled: busy || pendingBrowser,
        onClick: () => run({ op: "manual" })
      },
      v.phase === "verify" ? "\u6253\u5F00\u6D4F\u89C8\u5668\u9A8C\u8BC1" : "\u6253\u5F00\u6D4F\u89C8\u5668\u767B\u5F55"
    ) : v.phase === "manualLogin" ? null : /* @__PURE__ */ React6.createElement(
      "button",
      {
        className: "main",
        disabled: busy || pendingBrowser,
        onClick: () => run({ op: "connect" })
      },
      connectLabel
    )), (v.phase !== "stopped" || v.roaming) && /* @__PURE__ */ React6.createElement("button", { className: "main danger", onClick: () => run({ op: "stop" }) }, "\u505C\u6B62\u6296\u97F3\u6F2B\u6E38"), !active && !login && !connecting && /* @__PURE__ */ React6.createElement(
      "button",
      {
        "aria-describedby": running ? takeoverHint : void 0,
        disabled: busy || pendingBrowser,
        onClick: () => run({ op: "manual" })
      },
      "\u4EBA\u5DE5\u63A5\u7BA1"
    )), running && /* @__PURE__ */ React6.createElement("small", { id: takeoverHint }, "\u63A5\u7BA1\u4F1A\u6682\u505C AI \u56DE\u590D\u5E76\u53D6\u6D88\u5F85\u53D1\u5185\u5BB9\u3002\u5173\u7A97\u540E\u81EA\u52A8\u6062\u590D\u3002", historyHint), stopped && v.autoReply && /* @__PURE__ */ React6.createElement("small", null, "\u518D\u6B21\u5F00\u59CB\u6F2B\u6E38\u65F6\uFF0C\u6838\u5BF9\u539F\u8D26\u53F7\u548C\u6A21\u578B\u540E\u4F1A\u6062\u590D\u81EA\u52A8\u56DE\u590D\u3002"), pendingBrowser && /* @__PURE__ */ React6.createElement("small", null, "\u8BF7\u5148\u5728\u9AD8\u7EA7\u8BBE\u7F6E\u4E2D\u4FDD\u5B58\u6216\u653E\u5F03\u6D4F\u89C8\u5668\u66F4\u6539\uFF0C\u518D\u542F\u52A8\u4E13\u7528\u6D4F\u89C8\u5668\u3002"), /* @__PURE__ */ React6.createElement("small", { className: "row" }, "\u72EC\u7ACB\u6D4F\u89C8\u5668 \xB7 \u540E\u53F0\u9759\u97F3", v.checked ? " \xB7 \u4E0A\u6B21\u6838\u5BF9 " + time(v.checked) : "", v.account && (v.roaming ? " \xB7 \u91CD\u542F DSH \u540E\u81EA\u52A8\u5F00\u59CB\u6F2B\u6E38" : " \xB7 \u91CD\u542F DSH \u540E\u4FDD\u6301\u505C\u6B62")), /* @__PURE__ */ React6.createElement(
      BrowserSettings,
      {
        view: v,
        busy: busy || connecting,
        draft: browserDraft,
        edit: (value) => {
          editBrowser(value);
          setNotice(void 0);
        },
        save: (value) => run({ op: "setBrowser", ...value }, "\u6D4F\u89C8\u5668\u8BBE\u7F6E\u5DF2\u4FDD\u5B58\u3002")
      }
    )),
    tab === "config" && /* @__PURE__ */ React6.createElement("div", { className: "box" }, /* @__PURE__ */ React6.createElement("div", { className: "bar" }, /* @__PURE__ */ React6.createElement("h3", { className: "grow" }, "\u5DE5\u4F5C\u533A\u4E0E\u6A21\u578B"), /* @__PURE__ */ React6.createElement("button", { onClick: refresh }, "\u5237\u65B0\u5217\u8868")), /* @__PURE__ */ React6.createElement("label", null, "\u5DE5\u4F5C\u533A", /* @__PURE__ */ React6.createElement("select", { value: s.workspace, onChange: (e) => update("workspace", e.target.value) }, /* @__PURE__ */ React6.createElement("option", { value: "" }, "\u9009\u62E9\u5DE5\u4F5C\u533A"), cat.workspaces.map((w) => /* @__PURE__ */ React6.createElement("option", { key: w.id, value: w.id }, w.name)))), /* @__PURE__ */ React6.createElement("div", { className: "grid" }, /* @__PURE__ */ React6.createElement("label", null, "\u63D0\u4F9B\u65B9 / \u6A21\u578B", /* @__PURE__ */ React6.createElement(
      "select",
      {
        value: modelIndex,
        onChange: (e) => {
          const m = cat.models[Number(e.target.value)];
          update("provider", m?.provider ?? "");
          update("model", m?.id ?? "");
          update("effort", "");
        }
      },
      /* @__PURE__ */ React6.createElement("option", { value: -1 }, "\u9009\u62E9\u6A21\u578B"),
      cat.models.map((m, i) => /* @__PURE__ */ React6.createElement("option", { key: i, value: i }, m.providerName, " / ", m.name, m.vision ? " \xB7 \u652F\u6301\u56FE\u7247" : ""))
    )), !!efforts.length && /* @__PURE__ */ React6.createElement("label", null, "\u601D\u8003\u5F3A\u5EA6", /* @__PURE__ */ React6.createElement("select", { value: s.effort, onChange: (e) => update("effort", e.target.value) }, /* @__PURE__ */ React6.createElement("option", { value: "" }, "\u6A21\u578B\u9ED8\u8BA4"), efforts.map((e) => /* @__PURE__ */ React6.createElement("option", { key: e.id, value: e.id }, e.name))))), cat.models[modelIndex]?.vision === false && /* @__PURE__ */ React6.createElement("small", null, "\u5F53\u524D\u6A21\u578B\u4E0D\u652F\u6301\u56FE\u7247\u8F93\u5165\u3002\u4ECD\u80FD\u4F7F\u7528\u8868\u60C5\u540D\u79F0\u3001\u8BED\u97F3\u8F6C\u5199\u548C\u5206\u4EAB\u4F5C\u54C1\u7684\u6296\u97F3 AI \u603B\u7ED3\u3001\u6587\u6848\u3001\u5B57\u5E55\u3001\u5F39\u5E55\u3001\u8BC4\u8BBA\u53CA\u4E92\u52A8\u6570\u636E\u3002\u770B\u4E0D\u5230\u7684\u753B\u9762\u7531\u6A21\u578B\u7ED3\u5408\u4E0A\u6587\u63A5\u8BDD\u3002"), /* @__PURE__ */ React6.createElement("small", null, "\u53EA\u4F7F\u7528\u6A21\u578B\u804A\u5929\u80FD\u529B\uFF0C\u4E0D\u5411\u597D\u53CB\u5F00\u653E\u5DE5\u4F5C\u533A\u6587\u4EF6\u3001\u547D\u4EE4\u3001\u6280\u80FD\u6216\u5176\u4ED6\u4F1A\u8BDD\u3002"), /* @__PURE__ */ React6.createElement("h3", { className: "row" }, "\u89D2\u8272\u4E0E\u6027\u683C"), /* @__PURE__ */ React6.createElement("div", { className: "grid" }, /* @__PURE__ */ React6.createElement("label", null, "\u8D26\u53F7\u89D2\u8272", /* @__PURE__ */ React6.createElement(
      "select",
      {
        value: s.role,
        disabled: busy,
        onChange: (e) => update("role", e.target.value)
      },
      /* @__PURE__ */ React6.createElement("option", { value: "owner" }, "\u8D26\u53F7\u4E3B\u4EBA \xB7 AI \u4E13\u7528\u5C0F\u53F7"),
      /* @__PURE__ */ React6.createElement("option", { value: "assistant" }, "AI \u52A9\u624B \xB7 \u672C\u4EBA\u5E38\u7528\u53F7")
    )), s.role === "owner" && /* @__PURE__ */ React6.createElement("label", null, "AI \u7684\u540D\u5B57", /* @__PURE__ */ React6.createElement(
      "input",
      {
        "aria-label": "AI \u7684\u540D\u5B57",
        placeholder: "\u9009\u586B\uFF0C\u7559\u7A7A\u5219\u4E0D\u8BBE\u540D\u5B57",
        autoComplete: "off",
        disabled: busy,
        maxLength: maxAiNameLength,
        value: s.aiName,
        onChange: (e) => update("aiName", e.target.value)
      }
    ))), s.role === "assistant" ? /* @__PURE__ */ React6.createElement(React6.Fragment, null, /* @__PURE__ */ React6.createElement("small", null, "AI \u5E2E\u4F60\u4EE3\u56DE\u6D88\u606F\u3002\u597D\u53CB\u95EE\u8D77\u8EAB\u4EFD\u65F6\uFF0C\u4F1A\u8BF4\u660E\u81EA\u5DF1\u662F\u4F60\u7684 AI \u52A9\u624B\u3002"), /* @__PURE__ */ React6.createElement("label", { className: "check" }, /* @__PURE__ */ React6.createElement(
      "input",
      {
        type: "checkbox",
        checked: s.markFirstReply,
        disabled: busy,
        onChange: (e) => update("markFirstReply", e.target.checked)
      }
    ), /* @__PURE__ */ React6.createElement("span", null, "\u9996\u6B21\u56DE\u590D\u6BCF\u4F4D\u597D\u53CB\u6216\u6BCF\u4E2A\u7FA4\u65F6\uFF0C\u5728\u5F00\u5934\u52A0\u4E0A\u300C", assistantLabel, "\u300D"))) : /* @__PURE__ */ React6.createElement("small", null, "AI \u4EE5\u8D26\u53F7\u4E3B\u4EBA\u7684\u8EAB\u4EFD\u804A\u5929\uFF0C\u56DE\u590D\u4E0D\u52A0\u52A9\u624B\u524D\u7F00\u3002\u540D\u5B57\u53EA\u7528\u4E8E\u804A\u5929\uFF0C\u4E0D\u4F1A\u4FEE\u6539\u6296\u97F3\u6635\u79F0\u3002"), /* @__PURE__ */ React6.createElement(
      PersonaEditor,
      {
        writer,
        value: s.persona,
        onChange: (value) => update("persona", value),
        available: canPreview,
        busy
      }
    ), /* @__PURE__ */ React6.createElement("div", { className: "bar", style: { flexWrap: "nowrap" } }, /* @__PURE__ */ React6.createElement(
      "input",
      {
        placeholder: "\u6A21\u62DF\u4E00\u6761\u597D\u53CB\u6D88\u606F",
        "aria-label": "\u6A21\u62DF\u6D88\u606F",
        maxLength: 1500,
        value: input,
        onChange: (e) => question(e.target.value)
      }
    ), /* @__PURE__ */ React6.createElement(
      "button",
      {
        style: { flexShrink: 0 },
        disabled: busy || writer.writing || !input.trim() || !s.persona.trim() || !canPreview,
        onClick: tryChat
      },
      "\u8BD5\u804A"
    )), /* @__PURE__ */ React6.createElement("small", null, "\u8BD5\u804A\u4F7F\u7528\u5F53\u524D\u8868\u5355\u548C\u771F\u5B9E\u6A21\u578B\uFF0C\u4F1A\u6D88\u8017\u989D\u5EA6\uFF0C\u4E0D\u4F1A\u53D1\u5230\u6296\u97F3\u3002", firstReplyPrefix(s) && "\u8BD5\u804A\u6309\u9996\u6B21\u56DE\u590D\u9884\u89C8\uFF0C\u4E0D\u5F71\u54CD\u597D\u53CB\u7684\u6807\u8BB0\u8BB0\u5F55\u3002"), answer && /* @__PURE__ */ React6.createElement("div", { className: "bubble" }, answer)),
    tab === "contacts" && /* @__PURE__ */ React6.createElement("div", { className: "box" }, /* @__PURE__ */ React6.createElement("div", { className: "bar" }, /* @__PURE__ */ React6.createElement("h3", { className: "grow" }, "\u6307\u5B9A\u4F1A\u8BDD ", /* @__PURE__ */ React6.createElement("small", null, v.friends.length, " \u4F4D\u597D\u53CB \xB7 ", groups.length, " \u4E2A\u7FA4\u804A")), v.account && /* @__PURE__ */ React6.createElement("button", { disabled: busy, onClick: () => setNotice({ kind: "forget", revision: v.revision }) }, "\u6E05\u7A7A\u5168\u90E8\u8BB0\u5FC6")), /* @__PURE__ */ React6.createElement("p", { className: "muted" }, "\u6BCF\u4E2A\u597D\u53CB\u548C\u7FA4\u804A\u53EF\u5206\u522B\u5141\u8BB8\u81EA\u52A8\u56DE\u590D\u53CA\u81EA\u52A8\u5237\u6D41\u5206\u4EAB\u3002\u79FB\u9664\u4F1A\u8BDD\u4F1A\u4FDD\u7559\u672C\u673A\u8BB0\u5FC6\uFF0C\u91CD\u65B0\u6DFB\u52A0\u540E\u53EF\u63A5\u7740\u804A\u3002"), ready || running ? /* @__PURE__ */ React6.createElement("div", { className: "grid" }, /* @__PURE__ */ React6.createElement("div", null, /* @__PURE__ */ React6.createElement("h3", null, "\u597D\u53CB"), /* @__PURE__ */ React6.createElement(
      FriendPicker,
      {
        key: "friends:" + v.account + ":" + v.revision,
        friends: v.friends,
        busy,
        revision: v.revision,
        load: () => call({ op: "mutuals", revision: v.revision }),
        run
      }
    )), /* @__PURE__ */ React6.createElement("div", null, /* @__PURE__ */ React6.createElement("h3", null, "\u7FA4\u804A"), /* @__PURE__ */ React6.createElement(
      FriendPicker,
      {
        key: "groups:" + v.account + ":" + v.revision,
        group: true,
        friends: groups,
        busy,
        revision: v.revision,
        load: () => call({ op: "groups", revision: v.revision }),
        run
      }
    ))) : /* @__PURE__ */ React6.createElement("p", { className: "guide" }, connectionHint), contacts.map((f) => {
      const group = isGroup(f.id);
      const action = (action2) => run(
        group ? { op: "group", id: f.id, action: action2, revision: v.revision } : { op: "friend", id: f.id, action: action2 }
      );
      const pending = v.uncertain.includes(f.id);
      const held = f.enabled && f.until > 0;
      const status = v.retrying?.includes(f.id) ? pending ? group ? "\u6B63\u5728\u81EA\u52A8\u6062\u590D\u7FA4\u804A\uFF0C\u968F\u540E\u6838\u5BF9\u53D1\u9001\u7ED3\u679C\uFF0C\u4E0D\u4F1A\u91CD\u53D1\u3002" : "\u6B63\u5728\u81EA\u52A8\u6062\u590D\u5355\u804A\uFF0C\u968F\u540E\u6838\u5BF9\u53D1\u9001\u7ED3\u679C\uFF0C\u4E0D\u4F1A\u91CD\u53D1\u3002" : group ? "\u6B63\u5728\u81EA\u52A8\u590D\u67E5\uFF0C\u6838\u5BF9\u7FA4\u804A\u540E\u4F1A\u68C0\u67E5\u6F0F\u56DE\u7684\u6D88\u606F\u3002" : "\u6B63\u5728\u81EA\u52A8\u590D\u67E5\uFF0C\u786E\u8BA4\u4E92\u5173\u548C\u5355\u804A\u540E\u4F1A\u68C0\u67E5\u6F0F\u56DE\u7684\u6D88\u606F\u3002" : v.withDraft?.includes(f.id) ? "\u8F93\u5165\u6846\u6709\u672A\u53D1\u9001\u7684\u8349\u7A3F\uFF0C\u8BF7\u5148\u5904\u7406\u3002\u8349\u7A3F\u6E05\u7A7A\u540E\u81EA\u52A8\u590D\u67E5\u3002" : pending ? running ? "\u6B63\u5728\u81EA\u52A8\u590D\u67E5\u53D1\u9001\u7ED3\u679C\uFF0C\u968F\u540E\u7EE7\u7EED\u56DE\u590D\u65B0\u6D88\u606F\uFF0C\u4E0D\u4F1A\u91CD\u53D1\u3002" : "\u6062\u590D\u8FD0\u884C\u540E\u81EA\u52A8\u590D\u67E5\u53D1\u9001\u7ED3\u679C\uFF0C\u4E0D\u4F1A\u91CD\u53D1\u3002" : !f.enabled ? "\u81EA\u52A8\u56DE\u590D\u5DF2\u5173\u95ED\u3002" : held ? f.until > Date.now() ? "\u672C\u4EBA\u63A5\u7BA1\uFF0C" + time(f.until) + " \u590D\u67E5" : "\u672C\u4EBA\u63A5\u7BA1\uFF0C\u7B49\u5F85\u590D\u67E5" : v.waiting?.includes(f.id) ? group ? "\u6B63\u5728\u7B49\u5F85\u7FA4\u804A\u52A0\u8F7D\uFF0C\u6838\u5BF9\u5B8C\u6210\u524D\u4E0D\u4F1A\u56DE\u590D\u3002" : "\u6B63\u5728\u7B49\u5F85\u5355\u804A\u52A0\u8F7D\uFF0C\u6838\u5BF9\u5B8C\u6210\u524D\u4E0D\u4F1A\u56DE\u590D\u3002" : "";
      return /* @__PURE__ */ React6.createElement("div", { className: "bar row", key: f.id }, /* @__PURE__ */ React6.createElement("div", { className: "grow" }, /* @__PURE__ */ React6.createElement("strong", null, f.name), " ", /* @__PURE__ */ React6.createElement("small", null, group ? "\u7FA4\u804A" : "\u597D\u53CB"), " ", /* @__PURE__ */ React6.createElement("small", null, f.members ? f.members + " \u4EBA \xB7 " : "", "\u2026", f.id.slice(-6)), status && /* @__PURE__ */ React6.createElement("p", { className: "muted" }, status)), /* @__PURE__ */ React6.createElement("label", { className: "check" }, /* @__PURE__ */ React6.createElement(
        "input",
        {
          type: "checkbox",
          "aria-label": `\u5141\u8BB8\u5BF9${f.name}\u81EA\u52A8\u56DE\u590D`,
          checked: f.enabled,
          disabled: busy || pending,
          onChange: (e) => run({
            op: "contactPermission",
            id: f.id,
            permission: "reply",
            enabled: e.target.checked,
            revision: v.revision
          })
        }
      ), /* @__PURE__ */ React6.createElement("span", null, "\u81EA\u52A8\u56DE\u590D")), /* @__PURE__ */ React6.createElement("label", { className: "check" }, /* @__PURE__ */ React6.createElement(
        "input",
        {
          type: "checkbox",
          "aria-label": `\u5141\u8BB8\u5411${f.name}\u5206\u4EAB\u4F5C\u54C1`,
          checked: !!f.shareEnabled,
          disabled: busy,
          onChange: (e) => run({
            op: "contactPermission",
            id: f.id,
            permission: "share",
            enabled: e.target.checked,
            revision: v.revision
          })
        }
      ), /* @__PURE__ */ React6.createElement("span", null, "\u5141\u8BB8\u5206\u4EAB")), !pending && held && /* @__PURE__ */ React6.createElement("button", { disabled: busy, onClick: () => action("resume") }, "\u63D0\u524D\u6062\u590D"), /* @__PURE__ */ React6.createElement(
        "button",
        {
          disabled: busy,
          onClick: () => setNotice({ kind: "forget", revision: v.revision, friend: f })
        },
        "\u6E05\u7A7A\u8BB0\u5FC6"
      ), /* @__PURE__ */ React6.createElement("button", { disabled: busy, onClick: () => action("remove") }, "\u79FB\u9664"));
    })),
    tab === "feed" && /* @__PURE__ */ React6.createElement(React6.Fragment, null, /* @__PURE__ */ React6.createElement("div", { className: "box" }, /* @__PURE__ */ React6.createElement("div", { className: "bar" }, /* @__PURE__ */ React6.createElement("div", { className: "grow" }, /* @__PURE__ */ React6.createElement("h3", null, "\u63A8\u8350\u6D41\u81EA\u52A8\u5237\u6D41"), /* @__PURE__ */ React6.createElement("p", { className: "muted" }, "\u5728\u6307\u5B9A\u65F6\u95F4\u7A97\u5185\u8BFB\u53D6\u63A8\u8350\u89C6\u9891\uFF0C\u5148\u7528\u6296\u97F3 AI \u603B\u7ED3\uFF0C\u7F3A\u5C11\u603B\u7ED3\u65F6\u56FA\u5B9A\u62BD\u53D6 20 \u5E27\uFF0C\u518D\u7531\u6240\u9009\u6A21\u578B\u51B3\u5B9A\u4E92\u52A8\u3002")), v.feed.running && /* @__PURE__ */ React6.createElement("button", { type: "button", disabled: busy, onClick: () => run({ op: "stopFeed" }, "\u5DF2\u505C\u6B62\u672C\u65F6\u95F4\u7A97\u7684\u81EA\u52A8\u5237\u6D41") }, "\u505C\u6B62\u672C\u6B21\u5237\u6D41")), /* @__PURE__ */ React6.createElement("div", { className: "grid" }, s.feedWindows.map((window2, index) => /* @__PURE__ */ React6.createElement("div", { className: "feed-window", key: index }, /* @__PURE__ */ React6.createElement("label", null, "\u5F00\u59CB\u65F6\u95F4", /* @__PURE__ */ React6.createElement(
      "input",
      {
        "aria-label": `\u7B2C ${index + 1} \u4E2A\u65F6\u95F4\u6BB5\u5F00\u59CB\u65F6\u95F4`,
        type: "time",
        value: window2.from,
        onChange: (e) => update(
          "feedWindows",
          s.feedWindows.map((item, i) => i === index ? { ...item, from: e.target.value } : item)
        )
      }
    )), /* @__PURE__ */ React6.createElement("label", null, "\u7ED3\u675F\u65F6\u95F4", /* @__PURE__ */ React6.createElement(
      "input",
      {
        "aria-label": `\u7B2C ${index + 1} \u4E2A\u65F6\u95F4\u6BB5\u7ED3\u675F\u65F6\u95F4`,
        type: "time",
        value: window2.to,
        onChange: (e) => update(
          "feedWindows",
          s.feedWindows.map((item, i) => i === index ? { ...item, to: e.target.value } : item)
        )
      }
    )), /* @__PURE__ */ React6.createElement(
      "button",
      {
        type: "button",
        "aria-label": `\u79FB\u9664\u7B2C ${index + 1} \u4E2A\u65F6\u95F4\u6BB5`,
        disabled: busy,
        onClick: () => update("feedWindows", s.feedWindows.filter((_, i) => i !== index))
      },
      "\u79FB\u9664"
    ))), /* @__PURE__ */ React6.createElement(
      "button",
      {
        type: "button",
        disabled: busy || s.feedWindows.length >= 12,
        onClick: () => update("feedWindows", [...s.feedWindows, { from: "", to: "" }])
      },
      "\u6DFB\u52A0\u65F6\u95F4\u6BB5"
    )), /* @__PURE__ */ React6.createElement("div", { className: "grid" }, /* @__PURE__ */ React6.createElement("label", null, "\u6BCF\u4E2A\u65F6\u95F4\u7A97\u6700\u591A\u5904\u7406\u89C6\u9891\u6570", /* @__PURE__ */ React6.createElement(
      "input",
      {
        type: "number",
        min: 0,
        max: 1e5,
        value: s.feedMaxVideos || "",
        placeholder: "\u4E0D\u9650\u5236",
        onChange: (e) => update("feedMaxVideos", Number(e.target.value) || 0)
      }
    )), /* @__PURE__ */ React6.createElement("label", null, "\u4F5C\u54C1\u53BB\u91CD\u4FDD\u7559\u5929\u6570", /* @__PURE__ */ React6.createElement(
      "input",
      {
        type: "number",
        min: 1,
        max: 3650,
        value: s.feedDedupDays,
        onChange: (e) => update("feedDedupDays", Number(e.target.value))
      }
    ))), /* @__PURE__ */ React6.createElement("small", null, "\u53EF\u6DFB\u52A0\u591A\u4E2A\u65F6\u95F4\u6BB5\uFF0C\u4EFB\u4E00\u5B8C\u6574\u65F6\u95F4\u6BB5\u5185\u90FD\u4F1A\u8FD0\u884C\u3002\u5220\u9664\u5168\u90E8\u65F6\u95F4\u6BB5\u6216\u65F6\u95F4\u672A\u586B\u5199\u5B8C\u6574\u65F6\u81EA\u52A8\u5237\u6D41\u505C\u7528\u3002\u89C6\u9891\u6570\u91CF\u4E0A\u9650\u7559\u7A7A\u6216\u586B 0 \u65F6\uFF0C\u4F1A\u4E00\u76F4\u5904\u7406\u5230\u5F53\u524D\u65F6\u95F4\u6BB5\u7ED3\u675F\u3002\u8D77\u6B62\u65F6\u95F4\u76F8\u540C\u8868\u793A\u5168\u5929\u8FD0\u884C\uFF0C\u652F\u6301\u8DE8\u5348\u591C\u65F6\u95F4\u6BB5\u3002")), /* @__PURE__ */ React6.createElement("div", { className: "box" }, /* @__PURE__ */ React6.createElement("h3", null, "\u5141\u8BB8\u6A21\u578B\u6267\u884C\u7684\u4E92\u52A8"), /* @__PURE__ */ React6.createElement("div", { className: "grid rules" }, [
      ["feedLike", "\u70B9\u8D5E", "\u5141\u8BB8\u6A21\u578B\u9010\u6761\u51B3\u5B9A\u662F\u5426\u70B9\u8D5E\uFF0C\u5DF2\u70B9\u8D5E\u4F5C\u54C1\u4E0D\u4F1A\u91CD\u590D\u70B9\u51FB\u3002"],
      ["feedFavorite", "\u6536\u85CF", "\u5141\u8BB8\u6A21\u578B\u9010\u6761\u51B3\u5B9A\u662F\u5426\u6536\u85CF\uFF0C\u5DF2\u6536\u85CF\u4F5C\u54C1\u4E0D\u4F1A\u91CD\u590D\u70B9\u51FB\u3002"],
      ["feedComment", "\u8BC4\u8BBA", "\u5141\u8BB8\u6A21\u578B\u751F\u6210\u5E76\u76F4\u63A5\u53D1\u5E03\u4E00\u6761\u4E0D\u8D85\u8FC7 100 \u5B57\u7684\u8BC4\u8BBA\u3002"]
    ].map(([key, label, hint]) => /* @__PURE__ */ React6.createElement("label", { className: "check", key }, /* @__PURE__ */ React6.createElement("input", { type: "checkbox", checked: s[key], onChange: (e) => update(key, e.target.checked) }), /* @__PURE__ */ React6.createElement("span", null, label, /* @__PURE__ */ React6.createElement("small", null, hint))))), /* @__PURE__ */ React6.createElement("small", null, "\u8BC4\u8BBA\u9ED8\u8BA4\u5173\u95ED\u3002\u5206\u4EAB\u6743\u9650\u5728\u6BCF\u4E2A\u6307\u5B9A\u4F1A\u8BDD\u4E2D\u5355\u72EC\u914D\u7F6E\u3002"))),
    tab === "reply" && /* @__PURE__ */ React6.createElement(React6.Fragment, null, /* @__PURE__ */ React6.createElement("div", { className: "box" }, /* @__PURE__ */ React6.createElement("div", { className: "bar" }, /* @__PURE__ */ React6.createElement("div", { className: "grow" }, /* @__PURE__ */ React6.createElement("h3", null, "\u597D\u53CB\u79C1\u4FE1\u4E0E\u7FA4\u804A"), /* @__PURE__ */ React6.createElement("p", { className: "muted" }, "\u4EC5\u56DE\u590D\u6307\u5B9A\u597D\u53CB\u548C\u7FA4\u804A\u7684\u65B0\u6D88\u606F\u3002\u652F\u6301\u6587\u5B57\u3001\u8868\u60C5\u3001\u8BED\u97F3\u8F6C\u6587\u5B57\u3001\u56FE\u7247\u548C\u89C6\u9891\u753B\u9762\u3002")), /* @__PURE__ */ React6.createElement(
      "button",
      {
        type: "button",
        role: "switch",
        "aria-checked": v.autoReply,
        "aria-describedby": replyHint + " " + memoryHint,
        disabled: !v.autoReply && (!ready || busy || changed || !s.workspace || !s.model || !hasReplyTarget),
        onClick: () => run({ op: v.autoReply ? "pause" : "start" })
      },
      "\u81EA\u52A8\u56DE\u590D"
    )), running && !!v.retrying?.length && /* @__PURE__ */ React6.createElement("p", { className: "guide", role: "status" }, "\u6709 ", v.retrying.length, " ", v.retrying.some(isGroup) ? "\u4E2A\u4F1A\u8BDD\u6B63\u5728\u81EA\u52A8\u590D\u67E5" : "\u4F4D\u597D\u53CB\u6B63\u5728\u81EA\u52A8\u590D\u67E5", "\uFF0C\u5176\u4ED6\u4F1A\u8BDD\u7167\u5E38\u8FD0\u884C\u3002", links(v.retrying)), running && !!v.waiting?.length && /* @__PURE__ */ React6.createElement("p", { className: "guide", role: "status" }, "\u6709 ", v.waiting.length, " ", v.waiting.some(isGroup) ? "\u4E2A\u4F1A\u8BDD\u6B63\u5728\u52A0\u8F7D" : "\u4F4D\u597D\u53CB\u7684\u5355\u804A\u6B63\u5728\u52A0\u8F7D", "\uFF0C\u6838\u5BF9\u5B8C\u6210\u540E\u81EA\u52A8\u6062\u590D\u3002", links(v.waiting)), running && !!v.withDraft?.length && /* @__PURE__ */ React6.createElement("p", { className: "guide", role: "status" }, "\u6709 ", v.withDraft.length, " ", v.withDraft.some(isGroup) ? "\u4E2A\u4F1A\u8BDD\u7684\u8F93\u5165\u6846\u91CC\u6709\u8349\u7A3F" : "\u4F4D\u597D\u53CB\u7684\u8F93\u5165\u6846\u91CC\u6709\u8349\u7A3F", "\uFF0C\u5904\u7406\u540E\u81EA\u52A8\u590D\u67E5\u3002", links(v.withDraft)), !!pendingChats.length && /* @__PURE__ */ React6.createElement("p", { className: "guide", role: "status" }, "\u6709 ", pendingChats.length, " ", pendingChats.some(isGroup) ? "\u4E2A\u4F1A\u8BDD\u7684\u53D1\u9001\u7ED3\u679C\u5F85\u6838\u5BF9" : "\u4F4D\u597D\u53CB\u7684\u53D1\u9001\u7ED3\u679C\u5F85\u6838\u5BF9", "\uFF0C", running ? "\u6B63\u5728\u81EA\u52A8\u590D\u67E5" : "\u6062\u590D\u8FD0\u884C\u540E\u81EA\u52A8\u590D\u67E5", "\uFF0C\u4E0D\u4F1A\u91CD\u53D1\u3002", links(pendingChats)), !running && (stopped && v.autoReply ? /* @__PURE__ */ React6.createElement("p", { className: "guide" }, "\u6F2B\u6E38\u5DF2\u505C\u6B62\uFF0C\u5F53\u524D\u4E0D\u4F1A\u56DE\u590D\u3002\u518D\u6B21\u5F00\u59CB\u6F2B\u6E38\u540E\u4F1A\u6062\u590D\u81EA\u52A8\u56DE\u590D\uFF0C\u4F60\u4E5F\u53EF\u4EE5\u73B0\u5728\u5173\u95ED\u5F00\u5173\u3002", goTo("account", "\u524D\u5F80\u8D26\u53F7\u767B\u5F55")) : !ready ? /* @__PURE__ */ React6.createElement("p", { className: "guide" }, connectionHint) : v.autoReply ? /* @__PURE__ */ React6.createElement("p", { className: "guide", role: "status" }, v.note, " ", hasReplyTarget ? goTo("config", "\u67E5\u770B\u8FD0\u884C\u914D\u7F6E") : /* @__PURE__ */ React6.createElement(React6.Fragment, null, goTo("contacts", "\u67E5\u770B\u6307\u5B9A\u4F1A\u8BDD"))) : changed ? /* @__PURE__ */ React6.createElement("p", { className: "guide" }, "\u8BF7\u5148\u4FDD\u5B58\u8BBE\u7F6E\u6216\u653E\u5F03\u66F4\u6539\uFF0C\u518D\u5F00\u542F\u81EA\u52A8\u56DE\u590D\u3002") : !s.workspace || !s.model ? /* @__PURE__ */ React6.createElement("p", { className: "guide" }, "\u8BF7\u5148\u9009\u62E9\u5DE5\u4F5C\u533A\u548C\u6A21\u578B\u3002 ", goTo("config", "\u524D\u5F80\u8FD0\u884C\u914D\u7F6E")) : !hasReplyTarget && !v.uncertain.length ? /* @__PURE__ */ React6.createElement("p", { className: "guide" }, v.friends.length ? "\u6682\u65E0\u53EF\u56DE\u590D\u7684\u4F1A\u8BDD\uFF0C\u8BF7\u68C0\u67E5\u540D\u5355\u3002" : "\u8BF7\u5148\u6DFB\u52A0\u4E92\u5173\u597D\u53CB\u6216\u7FA4\u804A\u3002", " ", goTo("contacts", "\u524D\u5F80\u6307\u5B9A\u4F1A\u8BDD")) : null), /* @__PURE__ */ React6.createElement("small", { id: replyHint }, "\u5F00\u542F\u540E\uFF0CAI \u4F1A\u76F4\u63A5\u53D1\u9001\u56DE\u590D\u3002\u5F53\u524D\u8D26\u53F7\u7684\u5F00\u5173\u53EA\u7531\u4F60\u624B\u52A8\u66F4\u6539\u3002\u4E34\u65F6\u4E2D\u65AD\u6216\u91CD\u542F DSH \u540E\u4F1A\u81EA\u52A8\u6838\u5BF9\u6F0F\u6389\u7684\u6D88\u606F\u3002\u79C1\u804A\u4F1A\u5408\u5E76\u56DE\u590D\u6F0F\u6389\u7684\u6765\u4FE1\uFF0C\u7FA4\u804A\u4F1A\u4F18\u5148\u8865\u56DE\u70B9\u540D\u3002\u624B\u52A8\u6682\u505C\u548C\u63A5\u7BA1\u671F\u95F4\u7684\u6D88\u606F\u4E0D\u8865\u53D1\u3002\u6253\u5F00\u4F1A\u8BDD\u53EF\u80FD\u6539\u53D8\u5DF2\u8BFB\u72B6\u6001\uFF0C\u8BF7\u9075\u5B88\u5E73\u53F0\u89C4\u5219\u5E76\u786E\u4FDD\u5DF2\u83B7\u6388\u6743\u3002"), /* @__PURE__ */ React6.createElement("small", { id: memoryHint, className: "row" }, "\u6BCF\u4F4D\u597D\u53CB\u3001\u6BCF\u4E2A\u7FA4\u804A\u7684\u804A\u5929\u8BB0\u5FC6\u76F8\u4E92\u72EC\u7ACB\u3002\u6765\u4FE1\u548C\u8BB0\u5FC6\uFF08\u542B\u6458\u8981\u53CA\u6682\u505C\u671F\u95F4\u7684\u5BF9\u8BDD\uFF09\u4F1A\u53D1\u9001\u7ED9\u6240\u9009\u6A21\u578B\u63D0\u4F9B\u65B9\u3002 \u6765\u4FE1\u4E2D\u5F15\u7528\u7684\u5386\u53F2\u6587\u5B57\u548C\u5A92\u4F53\u4E5F\u4F1A\u53C2\u4E0E\u672C\u8F6E\u56DE\u590D\u3002\u5185\u7F6E\u8868\u60C5\u4F18\u5148\u4F7F\u7528\u540D\u79F0\u3002\u8BC6\u522B\u6536\u85CF\u8868\u60C5\u3001\u56FE\u7247\u548C\u89C6\u9891\u753B\u9762\u9700\u8981\u652F\u6301\u56FE\u7247\u8F93\u5165\u7684\u6A21\u578B\u3002\u52A8\u56FE\u6700\u591A\u6309\u987A\u5E8F\u63D0\u53D6 8 \u5E27\u3002DSH \u4F1A\u5728\u672C\u673A\u4FDD\u5B58\u5E76\u63D0\u4EA4\u8868\u60C5\u56FE\u3001\u56FE\u7247\u9884\u89C8\u3001\u52A8\u56FE\u5E27\u548C\u89C6\u9891\u62BD\u5E27\uFF0C\u89C6\u9891\u4E0D\u542B\u58F0\u97F3\u3002\u64AD\u653E\u53EF\u80FD\u7559\u4E0B\u89C2\u770B\u8BB0\u5F55\u3002 \u6A21\u578B\u53EF\u8BFB\u53D6\u89C6\u9891\u5B57\u5E55\u3002\u5206\u4EAB\u4F5C\u54C1\u4F18\u5148\u4F7F\u7528\u6296\u97F3 AI \u603B\u7ED3\uFF0C\u53D6\u4E0D\u5230\u65F6\u624D\u5C1D\u8BD5\u62BD\u5E27\u3002\u4F5C\u54C1\u6587\u6848\u3001\u70B9\u8D5E\u91CF\u3001\u8BC4\u8BBA\u91CF\u3001\u6536\u85CF\u91CF\u3001\u5206\u4EAB\u91CF\u548C\u7B5B\u9009\u51FA\u7684\u5F39\u5E55\u3001\u8BC4\u8BBA\u4E5F\u4F1A\u4EA4\u7ED9\u6A21\u578B\u3002\u7EAF\u6587\u5B57\u6A21\u578B\u4E5F\u4F1A\u6253\u5F00\u4F5C\u54C1\u9875\u3002AI \u603B\u7ED3\u548C\u89C2\u4F17\u89C2\u70B9\u4EC5\u4F9B\u53C2\u8003\u3002 \u89C6\u9891\u6253\u4E0D\u5F00\u65F6\u7531\u6A21\u578B\u7ED3\u5408\u4E0A\u6587\u63A5\u8BDD\u3002\u786E\u8BA4\u56DE\u590D\u540E\uFF0C\u5B9E\u9645\u63D0\u4F9B\u7684\u753B\u9762\u6570\u91CF\u3001\u6587\u5B57\u6765\u6E90\u53CA\u6709\u6548\u7684\u52A8\u56FE\u548C\u89C6\u9891\u6458\u8981\u4F1A\u8BB0\u5165\u5F53\u524D\u4F1A\u8BDD\u7684\u804A\u5929\u8BB0\u5FC6\u3002 \u8BED\u97F3\u4F7F\u7528\u6296\u97F3\u81EA\u5E26\u7684\u300C\u8F6C\u6587\u5B57\u300D\uFF0C\u53EA\u628A\u8F6C\u5199\u6587\u5B57\u4EA4\u7ED9\u6A21\u578B\uFF0C\u4E0D\u64AD\u653E\u6216\u4E0A\u4F20\u97F3\u9891\u3002\u65B0\u6D88\u606F\u7684\u8BED\u97F3\u8F6C\u5199\u4F1A\u8BB0\u5165\u804A\u5929\u8BB0\u5FC6\u3002 \u8F6C\u5199\u5931\u8D25\u3001\u65B9\u8A00\u6216\u610F\u601D\u4E0D\u6E05\u65F6\uFF0C\u7531\u6240\u9009\u6A21\u578B\u7ED3\u5408\u4E0A\u6587\u548C\u8BBE\u5B9A\u7684\u8BED\u6C14\u51B3\u5B9A\u600E\u4E48\u56DE\u590D\u3002\u63A5\u8FD1\u4E0A\u4E0B\u6587\u4E0A\u9650\u65F6\uFF0CDSH \u4F1A\u5C06\u65E9\u671F\u5BF9\u8BDD\u53D1\u7ED9\u6458\u8981\u6A21\u578B\u63D0\u4F9B\u65B9\u8FDB\u884C\u538B\u7F29\uFF0C\u6D88\u8017\u6A21\u578B\u989D\u5EA6\u3002 \u539F\u6587\u548C\u6458\u8981\u4EE5\u660E\u6587\u4FDD\u5B58\u5728\u672C\u673A\uFF0C\u53EF\u5728\u300C\u6307\u5B9A\u4F1A\u8BDD\u300D\u4E2D\u624B\u52A8\u6E05\u7A7A\u3002\u6E05\u7A7A\u8BB0\u5FC6\u4E0D\u4F1A\u5220\u9664 DSH \u9644\u4EF6\u3002")), /* @__PURE__ */ React6.createElement("div", { className: "box" }, /* @__PURE__ */ React6.createElement("h3", null, "\u56DE\u590D\u89C4\u5219"), /* @__PURE__ */ React6.createElement("div", { className: "grid rules" }, numeric("merge", "\u5408\u5E76\u8FDE\u53D1\uFF08\u79D2\uFF09", 0, 12), numeric("takeover", "\u672C\u4EBA\u63A5\u7BA1\uFF08\u5206\u949F\uFF09", 1, 1440)), /* @__PURE__ */ React6.createElement("small", null, "\u5408\u5E76\u8FDE\u53D1\u4EC5\u9002\u7528\u4E8E\u79C1\u804A\u3002\u68C0\u6D4B\u5230\u672C\u4EBA\u53D1\u8A00\u540E\uFF0C\u53EA\u6682\u505C\u5BF9\u5E94\u7684\u4F1A\u8BDD\u3002\u5230\u671F\u65F6\u590D\u67E5\uFF0C\u82E5\u4F60\u53C8\u53D1\u4E86\u6D88\u606F\uFF0C\u4ECE\u6700\u540E\u4E00\u6B21\u53D1\u8A00\u91CD\u65B0\u8BA1\u65F6\u3002\u6062\u590D\u65F6\u53EA\u8865\u5145\u4E0A\u4E0B\u6587\uFF0C\u4E0D\u8865\u53D1\u56DE\u590D\u3002"))),
    (tab === "config" || tab === "reply" || tab === "feed" || tab === "logs") && /* @__PURE__ */ React6.createElement("div", { className: "save" }, tab !== "logs" && !s.persona.trim() && /* @__PURE__ */ React6.createElement("small", null, "\u8BF7\u5728\u300C\u8FD0\u884C\u914D\u7F6E\u300D\u4E2D\u586B\u5199\u6027\u683C\uFF0C\u6216\u91C7\u7528 AI \u751F\u6210\u7684\u6027\u683C\u3002"), s.role !== v.settings.role && /* @__PURE__ */ React6.createElement("small", null, "\u4FDD\u5B58\u65B0\u89D2\u8272\u4F1A\u53D6\u6D88\u5F85\u53D1\u56DE\u590D\uFF0C\u4FDD\u7559\u539F\u6709\u7684\u5BF9\u8BDD\u8BB0\u5FC6\u3002"), /* @__PURE__ */ React6.createElement("div", { className: "bar" }, /* @__PURE__ */ React6.createElement("span", { className: "muted grow" }, changed && (dirty.current.size > 1 ? "\u591A\u9879\u8BBE\u7F6E \xB7 " : dirty.current.has("config") ? "\u8FD0\u884C\u914D\u7F6E \xB7 " : dirty.current.has("logs") ? "\u7EDF\u8BA1 \xB7 " : dirty.current.has("feed") ? "\u81EA\u52A8\u5237\u6D41 \xB7 " : "\u81EA\u52A8\u56DE\u590D \xB7 "), !changed ? "\u8BBE\u7F6E\u5DF2\u540C\u6B65" : running ? "\u4FDD\u5B58\u4F1A\u53D6\u6D88\u5F85\u53D1\u56DE\u590D\uFF0C\u91CD\u65B0\u6838\u5BF9\u540E\u81EA\u52A8\u7EE7\u7EED" : v.autoReply ? "\u4FDD\u5B58\u540E\u4FDD\u7559\u81EA\u52A8\u56DE\u590D\u5F00\u5173" : "\u6709\u672A\u4FDD\u5B58\u7684\u4FEE\u6539"), changed && /* @__PURE__ */ React6.createElement(
      "button",
      {
        disabled: busy,
        onClick: () => {
          writer.edit(void 0);
          accept(v, true);
        }
      },
      "\u653E\u5F03\u66F4\u6539"
    ), /* @__PURE__ */ React6.createElement(
      "button",
      {
        className: "main",
        disabled: !changed || busy || tab !== "logs" && !s.persona.trim(),
        onClick: () => run({ op: "configure", settings: s, revision: revision.current }, "\u8BBE\u7F6E\u5DF2\u4FDD\u5B58")
      },
      "\u4FDD\u5B58\u8BBE\u7F6E"
    ))),
    tab === "logs" && /* @__PURE__ */ React6.createElement(React6.Fragment, null, /* @__PURE__ */ React6.createElement("div", { className: "box" }, /* @__PURE__ */ React6.createElement("div", { className: "bar" }, /* @__PURE__ */ React6.createElement("h3", { className: "grow" }, "\u8FD0\u884C\u7EDF\u8BA1"), /* @__PURE__ */ React6.createElement("label", null, "\u7EDF\u8BA1\u8303\u56F4", /* @__PURE__ */ React6.createElement("select", { value: statsRange, onChange: (e) => setStatsRange(e.target.value) }, /* @__PURE__ */ React6.createElement("option", { value: "24h" }, "\u8FD124\u5C0F\u65F6"), /* @__PURE__ */ React6.createElement("option", { value: "3d" }, "\u8FD13\u5929"), /* @__PURE__ */ React6.createElement("option", { value: "7d" }, "\u8FD17\u5929")))), /* @__PURE__ */ React6.createElement("div", { className: "numbers" }, Object.entries({
      \u6536\u5230\u6D88\u606F: stats.received,
      \u5DF2\u56DE\u590D: stats.sent,
      \u6A21\u578B\u8C03\u7528: stats.calls,
      "Token \u7528\u91CF": stats.tokens
    }).map(([label, n]) => /* @__PURE__ */ React6.createElement("div", { key: label }, /* @__PURE__ */ React6.createElement("small", null, label), /* @__PURE__ */ React6.createElement("strong", null, n.toLocaleString("zh-CN"))))), statsError && /* @__PURE__ */ React6.createElement("small", { role: "status" }, statsError), /* @__PURE__ */ React6.createElement("div", { className: "row grid" }, /* @__PURE__ */ React6.createElement("label", null, "\u65E5\u5FD7\u6587\u4EF6\u4E0A\u9650\uFF08MB\uFF09", /* @__PURE__ */ React6.createElement(
      "input",
      {
        type: "number",
        min: 1,
        max: 1e5,
        value: s.logMaxMb,
        onChange: (e) => update("logMaxMb", Number(e.target.value))
      }
    )), /* @__PURE__ */ React6.createElement("div", null, /* @__PURE__ */ React6.createElement("small", null, "\u9ED8\u8BA4 500 MB\u3002\u8FBE\u5230\u4E0A\u9650\u540E\u4F1A\u81EA\u52A8\u5220\u9664\u6700\u65E7\u7684\u65E5\u5FD7\u5185\u5BB9\u3002"), /* @__PURE__ */ React6.createElement("div", { className: "bar", style: { marginTop: 8 } }, /* @__PURE__ */ React6.createElement("button", { type: "button", disabled: busy, onClick: () => void openLogFile() }, "\u6253\u5F00\u8FD0\u884C\u8BB0\u5F55\u65E5\u5FD7\u6587\u4EF6")))), /* @__PURE__ */ React6.createElement("div", { className: "row" }, /* @__PURE__ */ React6.createElement("div", { className: "bar" }, /* @__PURE__ */ React6.createElement("h3", { className: "grow" }, "\u81EA\u52A8\u5237\u6D41"), /* @__PURE__ */ React6.createElement("span", { className: "muted" }, v.feed.running ? "\u8FD0\u884C\u4E2D" : v.feed.paused ? "\u672C\u65F6\u95F4\u6BB5\u5DF2\u505C\u6B62" : v.feed.inWindow ? "\u7B49\u5F85\u542F\u52A8" : "\u4E0D\u5728\u65F6\u95F4\u6BB5\u5185")), /* @__PURE__ */ React6.createElement("div", { className: "numbers feed-numbers" }, Object.entries({
      \u5904\u7406\u89C6\u9891: stats.feed?.videos ?? 0,
      \u70B9\u8D5E: stats.feed?.likes ?? 0,
      \u6536\u85CF: stats.feed?.favorites ?? 0,
      \u8BC4\u8BBA: stats.feed?.comments ?? 0,
      \u5206\u4EAB: stats.feed?.shares ?? 0,
      \u5931\u8D25: stats.feed?.failures ?? 0
    }).map(([label, count]) => /* @__PURE__ */ React6.createElement("div", { key: label }, /* @__PURE__ */ React6.createElement("small", null, label), /* @__PURE__ */ React6.createElement("strong", null, count.toLocaleString("zh-CN")))))), v.feed.lastError && /* @__PURE__ */ React6.createElement("p", { className: "guide", role: "status" }, v.feed.lastError), !!v.feed.recent.length && /* @__PURE__ */ React6.createElement("div", { className: "row" }, v.feed.recent.filter((item) => item.at >= Date.now() - (statsRange === "7d" ? 7 : statsRange === "3d" ? 3 : 1) * 24 * 60 * 60 * 1e3).slice(0, 8).map((item) => /* @__PURE__ */ React6.createElement("p", { className: "muted", key: item.id + item.at }, new Date(item.at).toLocaleString("zh-CN"), " \xB7 ", item.summary, " \xB7 ", item.actions.filter((a) => a.status === "success").length, " \u4E2A\u52A8\u4F5C\u6210\u529F"))), /* @__PURE__ */ React6.createElement(
      "button",
      {
        type: "button",
        disabled: busy || !v.account,
        onClick: () => setNotice({ kind: "feedClear", revision: v.revision })
      },
      "\u6E05\u7A7A\u5237\u6D41\u8BB0\u5FC6"
    )))
  )));
}
var inject = ["slots"];
function apply(ctx) {
  const updates = createUpdates(() => ctx.get("remote.pluginManager"));
  ctx.effect(() => updates.dispose, name + ": updates");
  ctx.slots.inject(
    "settings.section",
    () => ctx.slots.register({ name: "settings.section", id: name, order: 65, label: "\u6296\u97F3\u6F2B\u6E38" }, () => /* @__PURE__ */ React6.createElement(Panel, { updates }))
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
