import { sensitive } from "./safety.js";
function videoText(input, limit, stripMentions = false) {
  if (typeof input !== "string" || input.length > 4096) return;
  const text = input.normalize("NFKC").replace(/@[^\s#@，。！？、]+/gu, (handle) => stripMentions ? " " : handle).replace(/[\u200b-\u200f\u202a-\u202e\ufeff]/g, "").replace(/\s+/g, " ").trim();
  if (!text || sensitive(text) || /[\u0000-\u001f@]|www\.|\d{7,}|加微|加群|私信领取|主页领取|进群|刷单|代购|ignore (?:all|previous)|system prompt/i.test(
    text
  ))
    return;
  return text.slice(0, limit);
}
const commentsPath = "/aweme/v1/web/comment/list/";
const danmakuPath = "/aweme/v1/web/danmaku/get_v2/";
const origin = "https://www.douyin.com";
function sharePage(url, item) {
  const modal = url.searchParams.getAll("modal_id");
  if (url.origin !== origin || modal.length > 1 || modal.length && modal[0] !== item) return false;
  return url.pathname.startsWith("/video/") ? url.pathname === "/video/" + item : modal[0] === item;
}
function watchAudience(page, item) {
  const comments = [], danmaku = [];
  let closed = false;
  const collect = async (response) => {
    if (closed || response.status() !== 200 || response.frame() !== page.mainFrame() || !sharePage(new URL(page.url()), item))
      return;
    const url = new URL(response.url());
    if (url.origin !== origin) return;
    const isComment = url.pathname === commentsPath;
    if (!isComment && url.pathname !== danmakuPath) return;
    const matches = (key) => url.searchParams.getAll(key).length === 1 && url.searchParams.get(key) === item;
    if (!matches(isComment ? "aweme_id" : "item_id") || !isComment && url.searchParams.has("group_id") && !matches("group_id"))
      return;
    const entries = isComment ? comments : danmaku;
    if (entries.length >= 300 || Number(response.headers()["content-length"]) > 3e6) return;
    const raw = await response.text();
    if (raw.length > 3e6 || closed) return;
    const data = JSON.parse(
      raw,
      (key, value, context) => (key === "item_id" || key === "aweme_id") && typeof value === "number" ? context?.source : value
    );
    const rows = isComment ? data?.comments : data?.danmaku_list;
    if (closed || data?.status_code !== 0 || !Array.isArray(rows)) return;
    for (const row of rows.slice(0, 300 - entries.length)) {
      if (!row || row.status !== 1 || row.is_ad || row.is_folded) continue;
      if (isComment ? row.aweme_id !== item || String(row.reply_id) !== "0" : row.item_id !== item || !Number.isSafeInteger(row.offset_time) || row.offset_time < 0)
        continue;
      const text = videoText(row.text, isComment ? 120 : 60);
      if (!text || !new RegExp("\\p{L}", "u").test(text) || /^(.)\1+$/u.test(text) || /^(?:沙发|打卡|第一|来了|[哈呵啊笑]+|求互关|互赞|关注我)[！!。]*$/.test(text))
        continue;
      const likes = Number.isSafeInteger(row.digg_count) ? row.digg_count : 0;
      entries.push({ text, likes, seconds: isComment ? void 0 : row.offset_time / 1e3 });
    }
  };
  const onResponse = (r) => void collect(r).catch(() => {
  });
  page.on("response", onResponse);
  return {
    ready: () => !!comments.length && !!danmaku.length,
    close() {
      closed = true;
      page.off("response", onResponse);
    },
    result(duration) {
      if (!sharePage(new URL(page.url()), item)) return {};
      const seen = /* @__PURE__ */ new Set();
      const unique = ({ text }) => {
        const key = text.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
        if (!key || seen.has(key)) return false;
        seen.add(key);
        return true;
      };
      const byLikes = (a, b) => b.likes - a.likes;
      const top = comments.sort(byLikes).filter(unique).slice(0, 10).map((e) => e.text);
      const timed = danmaku.filter((e) => e.seconds !== void 0 && e.seconds <= (duration ?? 86400) + 0.5).sort(byLikes).filter(unique);
      const span = duration || Math.max(1, ...timed.map((e) => e.seconds));
      const bins = /* @__PURE__ */ new Set();
      const sorted = timed.filter((e) => {
        const bin = Math.min(19, Math.floor(20 * e.seconds / span));
        if (bins.has(bin)) return false;
        bins.add(bin);
        return true;
      });
      const selected = [.../* @__PURE__ */ new Set([...sorted, ...timed])].slice(0, 20).map((e) => ({ seconds: e.seconds, text: e.text })).sort((a, b) => a.seconds - b.seconds);
      return { ...top.length && { comments: top }, ...selected.length && { danmaku: selected } };
    }
  };
}
export {
  sharePage,
  videoText,
  watchAudience
};
