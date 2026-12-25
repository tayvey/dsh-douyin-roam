const name = "dsh-douyin-roam";
const route = "/api/" + name;
const browserNames = { edge: "Microsoft Edge", chrome: "Google Chrome", chromium: "Chromium" };
function sameBrowser(a, b) {
  return a.mode === b.mode && (a.mode !== "custom" || b.mode === "custom" && a.path === b.path);
}
const maxPersonaLength = 2e3;
const maxRequirementsLength = 1e3;
const maxAiNameLength = 32;
const defaults = {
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
  feedFrom: "",
  feedTo: "",
  feedMaxVideos: 0,
  feedDedupDays: 30,
  feedLike: true,
  feedFavorite: true,
  feedComment: false,
  feedShare: false
};
const isGroup = (id) => id.startsWith("group:");
const maxFriendSelection = 50;
const assistantLabel = "\uFF08AI \u52A9\u624B\u56DE\u590D\uFF09";
function firstReplyPrefix(settings) {
  return settings.role === "assistant" && settings.markFirstReply ? assistantLabel : "";
}
function formatReply(prefix, body) {
  return body.startsWith(prefix) ? body : prefix + body;
}
function parseClock(value) {
  const match = /^(\d{2}):(\d{2})$/.exec(value);
  if (!match) return;
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if (hour > 23 || minute > 59) return;
  return hour * 60 + minute;
}
function feedWindow(from, to, now = Date.now()) {
  if (!from || !to) return;
  const startMinute = parseClock(from);
  const endMinute = parseClock(to);
  if (startMinute === void 0 || endMinute === void 0) return;
  const current = new Date(now);
  const day = new Date(current);
  day.setHours(0, 0, 0, 0);
  const make = (offset, minutes) => {
    const date = new Date(day);
    date.setDate(date.getDate() + offset);
    date.setMinutes(minutes);
    return date.getTime();
  };
  const todayStart = make(0, startMinute);
  if (startMinute === endMinute) {
    return { key: dayKey(day), start: make(0, 0), end: make(1, 0) };
  }
  if (startMinute < endMinute) {
    const end = make(0, endMinute);
    if (now < todayStart || now >= end) return;
    return { key: dayKey(day), start: todayStart, end };
  }
  if (now >= todayStart) return { key: dayKey(day), start: todayStart, end: make(1, endMinute) };
  const yesterday = new Date(day);
  yesterday.setDate(yesterday.getDate() - 1);
  const yesterdayStart = make(-1, startMinute);
  if (now < make(0, endMinute)) return { key: dayKey(yesterday), start: yesterdayStart, end: make(0, endMinute) };
}
function dayKey(date) {
  return [date.getFullYear(), String(date.getMonth() + 1).padStart(2, "0"), String(date.getDate()).padStart(2, "0")].join("-");
}
function needsLogin(phase, account) {
  return phase === "login" || phase === "verify" || !account && (phase === "stopped" || phase === "error");
}
const states = {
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
export {
  assistantLabel,
  browserNames,
  defaults,
  feedWindow,
  firstReplyPrefix,
  formatReply,
  isGroup,
  maxAiNameLength,
  maxFriendSelection,
  maxPersonaLength,
  maxRequirementsLength,
  name,
  needsLogin,
  route,
  sameBrowser,
  states
};
