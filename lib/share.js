import { setTimeout as wait } from "node:timers/promises";
import { sharePage, videoText } from "./audience.js";
function shareStats(raw) {
  const stats = {};
  const keys = { \u70B9\u8D5E: "diggCount", \u8BC4\u8BBA: "commentCount", \u6536\u85CF: "collectCount", \u5206\u4EAB: "shareCount" };
  for (const key of Object.keys(keys)) {
    const value = raw?.[keys[key]];
    if (typeof value === "number" && Number.isSafeInteger(value) && value >= 0) stats[key] = value;
  }
  if (Object.keys(stats).length) return stats;
}
function summaryText(blocks) {
  const result = /* @__PURE__ */ new Set();
  for (const block of blocks) {
    const text = videoText(block, 1200, true);
    if (!text || !new RegExp("\\p{L}", "u").test(text) || /^(?:正在|暂时|抱歉|对不起|暂不支持|无法|生成失败|网络异常|请稍后|请登录|内容生成中|加载中|思考中)/.test(
      text
    ))
      continue;
    result.add(text);
  }
  const summary = [...result].join("\n").slice(0, 1200);
  if (summary.length >= 8) return summary;
}
async function panel(item) {
  const validUrl = () => {
    const url = new URL(location.href);
    const ids = url.searchParams.getAll("modal_id");
    return url.origin === "https://www.douyin.com" && ids.length === 1 && ids[0] === item && (!url.pathname.startsWith("/video/") || url.pathname === "/video/" + item);
  };
  const active = () => {
    if (!validUrl()) return;
    const roots = document.querySelectorAll('[data-e2e="feed-active-video"][data-e2e-vid]');
    const root2 = roots[0];
    if (roots.length === 1 && root2?.dataset.e2eVid === item && root2.getClientRects().length) return root2;
  };
  const root = active();
  if (!root) return;
  const unique = (selector) => {
    const els = [...root.querySelectorAll(selector)].filter(
      (el) => el.getClientRects().length && el.closest("[data-e2e-vid]") === root
    );
    return els.length === 1 ? els[0] : void 0;
  };
  const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const ready = Date.now() + 2600;
  while (!unique(".ai-douyin-entry") && Date.now() < ready) {
    await delay(120);
    if (active() !== root) return;
  }
  const entry = unique(".ai-douyin-entry");
  const video = unique("video");
  if (video instanceof HTMLVideoElement) video.muted = true;
  const work = () => {
    const node = entry ?? root;
    const key = Object.keys(node).find((k) => k.startsWith("__reactFiber$"));
    let f = key && node[key];
    for (let i = 0; f && i < 14; i++, f = f.return) {
      const props = f.memoizedProps;
      if (props?.awemeInfo) return props.awemeInfo;
      if (props?.item?.awemeId) return props.item;
    }
  };
  const same = () => active() === root && work()?.awemeId === item;
  if (!same()) return;
  let blocks = [];
  const answer = ".flower-chat-panel .round-answer";
  if (entry && !root.querySelector(answer)) {
    entry.click();
    const end = Date.now() + 9500;
    let previous = "";
    while (Date.now() < end) {
      await delay(250);
      if (!same()) return;
      const round = unique(answer);
      if (!round || !round.querySelector(".a2ui-reference-notice")) continue;
      const body = [...round.querySelectorAll(".summary-paragraph, .chat-markdown-assistant")].filter((el) => el.getClientRects().length && el.closest(".round-answer") === round).slice(0, 8).map((el) => el.innerText.trim().slice(0, 4096)).filter(Boolean);
      const text = body.join("\n");
      if (text && text === previous) {
        blocks = body;
        break;
      }
      previous = text;
    }
  }
  if (!same()) return;
  const info = work();
  unique('[data-e2e="feed-comment-icon"]')?.click();
  const { diggCount, commentCount, collectCount, shareCount } = info.stats ?? {};
  return { blocks, stats: { diggCount, commentCount, collectCount, shareCount }, caption: info.desc };
}
async function readSharePanel(page, item, signal) {
  await page.goto("https://www.douyin.com/?modal_id=" + item, { waitUntil: "domcontentloaded", timeout: 9e3 });
  const end = Date.now() + 8e3;
  do {
    signal.throwIfAborted();
    const result = await page.evaluate(panel, item).catch(() => void 0);
    if (result && sharePage(new URL(page.url()), item)) {
      const aiSummary = summaryText(result.blocks);
      const stats = shareStats(result.stats);
      const caption = videoText(result.caption, 360, true);
      return { ...aiSummary && { aiSummary }, ...stats && { stats }, ...caption && { caption } };
    }
    await wait(180, void 0, { signal });
  } while (Date.now() < end);
}
export {
  readSharePanel,
  shareStats,
  summaryText
};
