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
    const detail = url.pathname === "/video/" + item && ids.length === 0;
    return url.origin === "https://www.douyin.com" && (detail || ids.length === 1 && ids[0] === item && !url.pathname.startsWith("/video/"));
  };
  const active = () => {
    if (!validUrl()) return;
    const url = new URL(location.href);
    if (url.pathname === "/video/" + item) {
      const details = [
        ...document.querySelectorAll(".video-detail-container.video_" + item)
      ].filter((el) => el.getClientRects().length);
      return details.length === 1 ? details[0] : void 0;
    }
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
    if (new URL(location.href).pathname === "/video/" + item) {
      const details = [...document.querySelectorAll(selector)].filter((el) => {
        if (!el.getClientRects().length) return false;
        const detail = el.closest(".video-detail-container");
        const feed = el.closest("[data-e2e-vid]");
        return detail === root || !detail && !feed;
      });
      if (details.length === 1) return details[0];
    }
    return els.length === 1 ? els[0] : void 0;
  };
  const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const answer = ".flower-chat-panel .round-answer";
  const aiTab = '[role="tab"][id="semiTabai_card"], [role="tab"][data-tabkey="semiTabai_card"], [role="tab"][data-tabkey="ai_card"]';
  const commentsTab = '[role="tab"][id="semiTabcomment"]';
  const video = unique("video");
  if (video instanceof HTMLVideoElement) video.muted = true;
  const work = (node) => {
    const key = Object.keys(node).find((k) => k.startsWith("__reactFiber$"));
    let f = key && node[key];
    for (let i = 0; f && i < 14; i++, f = f.return) {
      const props = f.memoizedProps;
      if (props?.awemeInfo) return props.awemeInfo;
      if (props?.item?.awemeId) return props.item;
    }
  };
  const current = () => {
    if (active() !== root) return;
    const entry = unique(".ai-douyin-entry");
    const slide = work(root);
    const button = entry && work(entry);
    for (const node of [unique(aiTab), unique(answer)]) {
      const bound = node && work(node);
      if (bound && bound.awemeId !== item) return;
    }
    if (slide && slide.awemeId !== item || button && button.awemeId !== item) return;
    return button ?? slide;
  };
  const started = Date.now();
  let deadline = started + 5500;
  let opened = 0, commentsOpened = false, triedTab = false, triedEntry = false;
  let previous = "";
  let blocks = [];
  let issue = "entry";
  while (Date.now() < deadline) {
    if (!current()) return;
    const tab = unique(aiTab);
    const entry = unique(".ai-douyin-entry");
    const round = unique(answer);
    const selected = tab?.getAttribute("aria-selected") === "true";
    if (round && !round.matches(".flower-selection-answer") && (!opened || selected)) {
      issue = "ambiguous";
      break;
    }
    if (!opened && (round || selected || tab || entry)) {
      opened = Date.now();
      deadline = opened + 14e3;
      issue = "timeout";
      if (!round && !selected && !unique(".flower-chat-panel")) {
        if (entry) {
          entry.click();
          triedEntry = true;
        } else if (tab) {
          tab.click();
          triedTab = true;
        }
      }
    }
    if (round && round.querySelector(".a2ui-reference-notice")) {
      const body = [...round.querySelectorAll(".summary-paragraph, .chat-markdown-assistant")].filter((el) => el.getClientRects().length && el.closest(".round-answer") === round).slice(0, 8).map((el) => el.innerText.trim().slice(0, 4096)).filter(Boolean);
      const text = body.join("\n");
      if (text && text === previous) {
        blocks = body;
        issue = "unusable";
        break;
      }
      previous = text;
    } else previous = "";
    if (!round && !selected && !unique(".flower-chat-panel")) {
      if (opened && tab && !triedTab && Date.now() - opened >= 1200) {
        tab.click();
        triedTab = true;
      } else if (opened && entry && !triedEntry && Date.now() - opened >= 1200) {
        entry.click();
        triedEntry = true;
      } else if (!commentsOpened && !tab && Date.now() - (opened || started) >= 2300) {
        const comments2 = unique('[data-e2e="feed-comment-icon"]');
        if (comments2 && !unique(commentsTab)) {
          comments2.click();
          commentsOpened = true;
        }
      }
    }
    await delay(opened ? 250 : 140);
  }
  const info = current();
  if (!info) return;
  const comments = unique(commentsTab);
  if (comments) {
    if (comments.getAttribute("aria-selected") === "false") comments.click();
  } else if (!commentsOpened) unique('[data-e2e="feed-comment-icon"]')?.click();
  const { diggCount, commentCount, collectCount, shareCount } = info.stats ?? {};
  return { blocks, issue, stats: { diggCount, commentCount, collectCount, shareCount }, caption: info.desc };
}
async function readSharePanel(page, item, signal) {
  const end = Date.now() + (new URL(page.url()).pathname === "/video/" + item ? 3500 : 8e3);
  do {
    signal.throwIfAborted();
    const result = await page.evaluate(panel, item).catch(() => void 0);
    if (result && sharePage(new URL(page.url()), item)) {
      const aiSummary = summaryText(result.blocks);
      const stats = shareStats(result.stats);
      const caption = videoText(result.caption, 360, true);
      return {
        aiSummary,
        ...!aiSummary && { summaryIssue: result.issue },
        ...stats && { stats },
        ...caption && { caption }
      };
    }
    await wait(180, void 0, { signal });
  } while (Date.now() < end);
}
export {
  readSharePanel,
  shareStats,
  summaryText
};
