import { rm } from "node:fs/promises";
import { join } from "node:path";
import { chromium } from "playwright-core";
import { profilePath, resolveBrowser } from "./browser-choice.js";
import { groupList, groupEditor, selectReply, clearReply } from "./groups.js";
import { isGroup } from "./shared.js";
import { readMutuals } from "./friends.js";
import {
  ChatLoading,
  FriendUnavailable,
  imSnapshot,
  messageTime,
  webProfile
} from "./im.js";
import { MediaChanged, readVisual } from "./media.js";
import { readVoice } from "./voice.js";
import { readClip } from "./video.js";
import { dataRoot, digest, Notice, profileId } from "./state.js";
let windowsApi;
function getWindowsWindowApi() {
  if (process.platform !== "win32") return;
  return windowsApi ??= import("koffi").then(({ default: koffi }) => {
    const user32 = koffi.load("user32.dll");
    return {
      findWindowEx: user32.func(
        "void * __stdcall FindWindowExW(void *parent, void *childAfter, const char16_t *className, const char16_t *title)"
      ),
      isWindow: user32.func("int __stdcall IsWindow(void *window)"),
      isWindowVisible: user32.func("int __stdcall IsWindowVisible(void *window)"),
      showWindow: user32.func("int __stdcall ShowWindow(void *window, int command)")
    };
  });
}
async function listBrowserWindows() {
  const api = await getWindowsWindowApi();
  if (!api) return [];
  const result = [];
  let childAfter = null;
  while (true) {
    const window = api.findWindowEx(null, childAfter, "Chrome_WidgetWin_1", null);
    if (!window) return result;
    result.push(window);
    childAfter = window;
  }
}
async function findNewBrowserWindows(previous) {
  if (process.platform !== "win32") return [];
  for (let attempt = 0; attempt < 20; attempt++) {
    const windows = (await listBrowserWindows()).filter((window) => !previous.has(window));
    if (windows.length) return windows;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  return [];
}
async function setBrowserWindowsVisible(windows, visible) {
  const api = await getWindowsWindowApi();
  if (process.platform !== "win32") return true;
  if (!api || !windows.length) return false;
  for (const window of windows) {
    if (!api.isWindow(window)) return false;
    api.showWindow(window, visible ? 9 : 0);
    if (Boolean(api.isWindowVisible(window)) !== visible) return false;
  }
  return true;
}
async function browserWindowHandle(page) {
  const context = page.context();
  if (typeof context.newCDPSession !== "function" || page.isClosed()) return;
  const session = await context.newCDPSession(page).catch(() => void 0);
  if (!session) return;
  try {
    const result = await session.send("Browser.getWindowForTarget");
    const id = Number(result.windowId);
    return Number.isSafeInteger(id) && id > 0 ? BigInt(id) : void 0;
  } catch {
    return;
  } finally {
    await session.detach().catch(() => {
    });
  }
}
const quoteKey = (row) => row.quote && digest(row.id, JSON.stringify(row.quote));
function groupSignature(row) {
  return digest(row.id, JSON.stringify([row.group, row.text, row.quote, row.media]));
}
function matchesGroupTarget(rows, anchor, target) {
  const index = rows.findIndex((r) => r.id === anchor);
  const row = rows[index];
  return !!row && row.side === "in" && !row.ignored && row.group?.sender === target.sender && groupSignature(row) === target.signature && (!target.related || target.related.every(
    ({ id, signature }) => rows.some(
      (r) => r.id === id && r.side === "in" && !r.ignored && r.group?.sender === target.sender && !!r.media && !r.quote && groupSignature(r) === signature
    )
  )) && !rows.slice(index + 1).some(
    (r) => possibleOutgoing(r) && (!target.knownOutgoing.includes(r.id) || r.quote && r.quote !== "unavailable" && r.quote.original === anchor)
  );
}
function browserPath(choice) {
  return resolveBrowser(choice).path;
}
const base = "https://www.douyin.com";
const editor = '.messageEditorinputArea[contenteditable="true"], [class*="chatMain"] [contenteditable="true"], [class*="inputArea"] [contenteditable="true"], [data-e2e="chat-input"], .public-DraftEditor-content[contenteditable="true"], .ProseMirror[contenteditable="true"]';
const verifyText = /验证码中间页|完成安全验证|请完成.{0,6}验证|拖动.{0,8}滑块|环境存在风险/;
const smsText = /^(?:短信验证|手机(?:号|短信)?验证|验证(?:绑定)?手机(?:号)?|短信验证码验证)$|请(?:使用|通过|完成|进行)?(?:绑定)?(?:手机(?:号|短信)?|短信)验证(?!码)|请验证(?:绑定的?)?手机号|验证码已发送|已(?:向|给).{1,30}发送.{0,6}验证码|请输入.{0,10}收到的.{0,4}验证码/;
const challengeText = /^(?:安全验证|身份验证|身份核验|验证身份|选择验证方式|账号验证)$|请选择验证方式|为保障.{0,12}安全.{0,16}验证/;
const confirmText = /扫码成功|已扫码|请在.{0,12}(?:手机|抖音|App).{0,10}确认(?:登录)?$/i;
const loginButton = '[data-e2e="top-login-button"],button:text-is("\u767B\u5F55"), [role="button"]:text-is("\u767B\u5F55")';
const userInfo = '[data-e2e="user-info"], [data-e2e="user-detail"], [class*="userInfo"]';
const sendButton = '.componentsRightPanelwrapper .messageMsgInputpublishBtn, button:text-is("\u53D1\u9001"), [role="button"]:text-is("\u53D1\u9001"), [class*="sendButton"]:text-is("\u53D1\u9001"), [data-e2e="chat-send"]';
const mentionItem = ".messageMsgInputmentionContainer .MentionMentionItemcontainer";
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const lastMessage = (messages) => messages.findLast((m) => !m.ignored);
const latest = (messages) => lastMessage(messages)?.id ?? "empty";
const possibleOutgoing = (m) => !m.ignored && m.side !== "in";
const feedRootSelector = '[data-e2e="feed-active-video"][data-e2e-vid], [data-e2e-vid]';
const feedActionLabels = {
  like: ["\u70B9\u8D5E", "\u53D6\u6D88\u70B9\u8D5E"],
  favorite: ["\u6536\u85CF", "\u53D6\u6D88\u6536\u85CF"],
  comment: ["\u8BC4\u8BBA"],
  share: ["\u5206\u4EAB"]
};
async function feedIdentity(page) {
  return page.evaluate((selector) => {
    const visible = (el) => !!el.getClientRects().length;
    const roots = [...document.querySelectorAll(selector)].filter(visible);
    const root = roots.find((el) => el.matches('[data-e2e="feed-active-video"]')) ?? roots.find((el) => el.querySelector("video"));
    if (!root) return;
    const id = root.getAttribute("data-e2e-vid");
    if (!id || !/^\d{6,22}$/.test(id)) return;
    const key = Object.keys(root).find((item) => item.startsWith("__reactFiber$"));
    let fiber = key ? root[key] : void 0;
    let work;
    for (let i = 0; fiber && i < 16; i++, fiber = fiber.return) {
      work = fiber.memoizedProps?.awemeInfo ?? fiber.memoizedProps?.item;
      if (work?.awemeId) break;
    }
    const text = root.innerText?.slice(0, 1200) || "";
    const visibleText = (selector2, pattern) => [...root.querySelectorAll(selector2)].some(
      (el) => visible(el) && pattern.test((el.innerText || el.textContent || "").trim())
    );
    const advertisement = work?.isAds === true || !!work?.rawAdData || visibleText("span,div", /^广告$/);
    const livestream = !!work?.cellRoom || !!work?.liveRoom || !!work?.liveRoomId || visibleText("span,div", /^(?:直播中|正在直播|进入直播间|直播回放)$/);
    return {
      id,
      title: typeof work?.desc === "string" ? work.desc.slice(0, 360) : void 0,
      advertisement,
      livestream
    };
  }, feedRootSelector);
}
async function probeRecommendationNavigation(page, click) {
  return page.evaluate((shouldClick) => {
    const visible = (element) => element.getClientRects().length > 0;
    const roots = [...document.querySelectorAll('nav, header, aside, [role="navigation"]')].filter(visible);
    const matches = /* @__PURE__ */ new Set();
    const scoped = /* @__PURE__ */ new Set();
    for (const root of roots) {
      for (const element of root.querySelectorAll("*")) scoped.add(element);
    }
    for (const element of document.querySelectorAll(
      'a, button, [role="link"], [role="button"], [role="tab"]'
    )) {
      scoped.add(element);
    }
    for (const element of scoped) {
      const text = (element.innerText || element.textContent || "").replace(/\s+/g, "").trim();
      if (visible(element) && (text === "\u63A8\u8350" || element.getAttribute("aria-label")?.replace(/\s+/g, "").trim() === "\u63A8\u8350"))
        matches.add(element);
    }
    const leaves = [...matches].filter(
      (element) => ![...element.querySelectorAll("*")].some((child) => matches.has(child))
    );
    const exactButtonText = (selector, label) => [...document.querySelectorAll(selector)].some(
      (element) => visible(element) && (element.innerText || element.textContent || "").trim() === label
    );
    const feedRoots = [...document.querySelectorAll(".recommend-slidelist")].filter(visible).length;
    const clicked = shouldClick && leaves.length === 1 ? (leaves[0].click(), true) : false;
    return {
      path: location.pathname,
      readyState: document.readyState,
      navigationRoots: roots.length,
      recommendationLabels: leaves.length,
      feedRoots,
      loginPrompt: exactButtonText('button, a, [role="button"]', "\u767B\u5F55"),
      verificationPrompt: /验证码|安全验证|滑动验证/.test(document.body?.innerText || ""),
      bodyChildren: document.body?.children.length ?? 0,
      bodyTextLength: document.body?.innerText?.length ?? 0,
      appMounts: [...document.querySelectorAll("#root, #app, #__next, main")].filter(visible).length,
      iframeCount: document.querySelectorAll("iframe").length,
      clicked
    };
  }, click);
}
function describeFeedNavigation(probe) {
  const counts = (values) => {
    const entries = Object.entries(values ?? {}).sort(([a], [b]) => a.localeCompare(b));
    return entries.length ? entries.map(([key, count]) => `${key}=${count}`).join(",") : "0";
  };
  return `\u8DEF\u5F84 ${probe.path}\uFF0C\u6587\u6863 ${probe.readyState}\uFF0C\u9996\u9875 HTTP ${probe.httpStatus ?? "\u672A\u77E5"}\uFF0C\u5BFC\u822A\u533A ${probe.navigationRoots}\uFF0C\u63A8\u8350\u6587\u672C\u9879 ${probe.recommendationLabels}\uFF0C\u63A8\u8350\u6D41 ${probe.feedRoots}\uFF0C\u767B\u5F55\u63D0\u793A ${probe.loginPrompt ? "\u6709" : "\u65E0"}\uFF0C\u9A8C\u8BC1\u63D0\u793A ${probe.verificationPrompt ? "\u6709" : "\u65E0"}\uFF0C\u9875\u9762\u6839\u5143\u7D20 ${probe.bodyChildren}\uFF0C\u53EF\u89C1\u6587\u5B57\u957F\u5EA6 ${probe.bodyTextLength}\uFF0C\u5E94\u7528\u6302\u8F7D\u70B9 ${probe.appMounts}\uFF0Ciframe ${probe.iframeCount}\uFF0C\u9875\u9762\u811A\u672C\u9519\u8BEF ${probe.pageErrors ?? 0}\uFF0C\u8BF7\u6C42\u5931\u8D25 ${counts(probe.failedRequestsByType)}\uFF0CHTTP\u9519\u8BEF ${counts(probe.httpErrorsByType)}`;
}
class SendSkipped extends Notice {
}
class SendUnconfirmed extends Notice {
}
class DraftPresent extends Notice {
}
class LoginRequired extends Notice {
  constructor(kind) {
    super(kind === "verify" ? "\u6296\u97F3\u9700\u8981\u5B89\u5168\u9A8C\u8BC1\uFF0C\u8BF7\u5728\u4E13\u7528\u6D4F\u89C8\u5668\u4E2D\u5B8C\u6210\u9A8C\u8BC1\u3002" : "\u767B\u5F55\u5DF2\u5931\u6548\uFF0C\u8BF7\u91CD\u65B0\u767B\u5F55\u3002");
    this.kind = kind;
  }
  kind;
}
class AccountUnavailable extends Notice {
}
async function sendCheck(stage, check) {
  try {
    return await check();
  } catch (e) {
    if (e instanceof Notice) throw e;
    throw new SendSkipped(stage + "\u5931\u8D25");
  }
}
function replyText(text) {
  return text.replace(/[\u200b\ufeff]/g, "").replace(/[\t \u00a0]+/g, " ").replace(/(?: *[\r\n]+ *)+/g, "\n").trim();
}
function receipt(before, after, text, mentions = []) {
  if (!before.length) return;
  const anchor = latest(before);
  const i = after.findIndex((m) => m.id === anchor);
  if (i < 0 || after.findLastIndex((m) => m.id === anchor) !== i) return;
  const outgoing = after.slice(i + 1).filter(possibleOutgoing);
  const reply = outgoing[0];
  const expectedMentions = new Set(mentions);
  const actualMentions = new Set(reply?.group?.mentionedUsers ?? []);
  const textMatches = !!reply && (replyText(reply.text) === replyText(text) || !!mentions.length && replyText(reply.text).endsWith(replyText(text)));
  if (outgoing.length === 1 && reply?.side === "out" && textMatches && [...expectedMentions].every((uid) => actualMentions.has(uid)) && !before.some((m) => m.id === reply.id) && !after.slice(0, i).some((m) => m.id === reply.id))
    return reply.id;
}
async function insertMentions(page, field, mentions) {
  for (const uid of mentions) {
    await field.press("End");
    await field.type("@");
    const candidates = page.locator(mentionItem).filter({ visible: true });
    await candidates.first().waitFor({ timeout: 2200 }).catch(() => {
    });
    const selected = await page.evaluate((target) => {
      const visible = (el) => !!el.getClientRects().length;
      const nodes = [...document.querySelectorAll(".messageMsgInputmentionContainer .MentionMentionItemcontainer")].filter(visible);
      for (const node of nodes) {
        const roots = [node, ...node.querySelectorAll("*")];
        for (const root of roots) {
          const key = Object.keys(root).find((name) => name.startsWith("__reactFiber$"));
          let fiber = key ? root[key] : void 0;
          for (let depth = 0; fiber && depth < 8; depth++, fiber = fiber.return) {
            const candidate = fiber.memoizedProps?.mentionItemInfo?.uid ?? fiber.return?.memoizedProps?.mentionItemInfo?.uid;
            if (String(candidate) === target) {
              node.click();
              return true;
            }
          }
        }
      }
      return false;
    }, uid);
    if (!selected) return false;
    await wait(120);
  }
  return true;
}
async function blocked(p) {
  if (new URL(p.url()).origin !== base) throw new AccountUnavailable("\u6296\u97F3\u9875\u9762\u52A0\u8F7D\u5F02\u5E38\u3002");
  if (verifyText.test(await p.title())) return true;
  return await p.locator('iframe[src*="captcha"], #captcha_container, [id*="captcha-verify"]').filter({ visible: true }).first().isVisible() || await p.getByText(verifyText).filter({ visible: true }).evaluateAll(
    (els) => els.some(
      (el) => !el.closest(".imContainer, [data-message-id], [data-message-server-id], [contenteditable]")
    )
  );
}
async function loginStep(frame) {
  const shows = (text) => frame.getByText(text).filter({ visible: true }).first().isVisible();
  const title = await frame.title();
  const has = (selector) => frame.locator(selector).filter({ visible: true }).first().isVisible();
  const code = await has('input[autocomplete="one-time-code"],input[placeholder*="\u9A8C\u8BC1\u7801"]');
  if (smsText.test(title) || await shows(smsText) || code && !await has('input[placeholder*="\u624B\u673A\u53F7"],input[autocomplete="tel"]') || challengeText.test(title) || verifyText.test(title) || await shows(challengeText) || await shows(verifyText))
    return { kind: "verify" };
  for (const child of frame.childFrames()) {
    const el = await child.frameElement().catch(() => null);
    if (!el) continue;
    try {
      if (!await el.isVisible()) continue;
      const step = await loginStep(child);
      if (step) return step;
    } catch (error) {
      if (!child.isDetached()) throw error;
    } finally {
      await el.dispose();
    }
  }
  if (code || await shows(confirmText) || await shows(/^扫码登录$/) || await has(loginButton + ", input[type=password]"))
    return { kind: "login" };
}
async function profile(p) {
  return p.evaluate((selector) => {
    const visible = (el) => el.getClientRects().length > 0;
    const info = Array.from(document.querySelectorAll(selector)).find(visible);
    const names = '[data-e2e="user-info-name"], [data-e2e="user-name"], h1';
    const nickname = Array.from(info?.querySelectorAll(names + ", h2") ?? []).find(visible) ?? Array.from(document.querySelectorAll(names)).find(visible);
    const root = nickname?.closest(selector) ?? info ?? nickname?.parentElement?.parentElement;
    const text = root?.innerText ?? "";
    const name = nickname?.textContent?.trim().slice(0, 80) ?? "";
    const number = (text + "\n" + document.body.innerText.slice(0, 1500)).replace(/[\u200b-\u200d\ufeff]/g, "").match(/抖音号[：:\s]+([a-zA-Z0-9_.-]+)/)?.[1] ?? "";
    const edit = /^(?:编辑(?:个人)?(?:资料|主页|信息)|修改个人资料)$/;
    const self = Array.from(
      document.querySelectorAll("button, [role=button], a, [title], [aria-label], span, div")
    ).some((el) => {
      if (el.childElementCount > 2) return false;
      const label = el.getAttribute("aria-label") || el.getAttribute("title") || el.textContent?.trim() || "";
      return edit.test(label) && visible(el) && (!!root?.contains(el) || el.matches("button, [role=button], a"));
    });
    const avatar = root?.querySelector("img")?.src;
    const relation = Array.from(document.querySelectorAll("button, [role=button],span,div")).some(
      (el) => el.childElementCount <= 1 && /^(互相关注|相互关注|互关)$/.test(el.textContent?.trim() ?? "") && visible(el) && (!!root?.contains(el) || !!nickname && !!el.closest("button,[role=button]") && Math.abs(nickname.getBoundingClientRect().top - el.getBoundingClientRect().top) < 160)
    );
    return {
      name,
      number,
      avatar: avatar?.split("?")[0]?.split("/").at(-1)?.split("~")[0] ?? "",
      mutual: relation,
      self
    };
  }, userInfo);
}
async function accountPath(p) {
  return p.evaluate((origin) => {
    for (const item of document.querySelectorAll('[data-e2e="top-avatar"], nav a, aside a')) {
      if (!item.getClientRects().length) continue;
      if (!item.matches('[data-e2e="top-avatar"]') && !/^(我|个人主页)$/.test(item.textContent?.trim() ?? ""))
        continue;
      const link = item.closest("a") ?? item.querySelector("a");
      if (link?.origin === origin && /^\/user\/[a-zA-Z0-9_-]{5,200}\/?$/.test(link.pathname))
        return link.pathname;
    }
  }, base);
}
function hasMedia(messages, ref) {
  return messages.some(
    ({ side, media }) => side === "in" && media?.message === ref.message && media.quoted === ref.quoted && media.kind === ref.kind && (ref.kind !== "sticker" || media.kind === "sticker" && media.name === ref.name) && (ref.kind !== "audio" || media.kind === "audio" && media.file === ref.file) && (ref.kind !== "share" || media.kind === "share" && media.item === ref.item && media.title === ref.title) && (ref.kind !== "video" || media.kind === "video" && media.client === ref.client)
  );
}
async function renderedSnapshot(p, peer, catchUp) {
  const data = await p.evaluate(
    ({ peer: peer2, editor: editor2, base: base2, catchUp: catchUp2 }) => {
      if (location.origin !== base2) return null;
      const visible = (el) => el.getClientRects().length > 0;
      const pick = (root2, s) => Array.from(root2.querySelectorAll(s)).find(visible);
      const boxes = Array.from(document.querySelectorAll(editor2)).filter(visible);
      if (boxes.length !== 1) return null;
      const box = boxes[0];
      const headerSelector = '[class*="chatHeader"],[class*="chat-header"],[class*="chatMainHeader"],[class*="ChatHeader"],[data-e2e="chat-header"],header';
      let root = box.parentElement;
      while (root && root !== document.body && !pick(root, headerSelector)) root = root.parentElement;
      if (!root || root === document.body) return null;
      const head = pick(root, headerSelector);
      if (!head || /群聊|群成员|群公告|群设置|[（(]\s*\d+\s*人?\s*[）)]/.test(head.innerText) || box.closest('[data-type="group"],[data-conversation-type="group"],[data-conversation-type="2"]'))
        return null;
      const links = Array.from(head.querySelectorAll('a[href*="/user/"]'));
      if (!links.length || links.some((link) => link.origin !== base2 || link.pathname.replace(/\/$/, "") !== "/user/" + peer2.id))
        return null;
      const avatarMatch = (el) => (peer2.avatar?.length ?? 0) > 10 && Array.from(el?.querySelectorAll("img") ?? []).some(
        (i) => i.src.split("?")[0]?.split("/").at(-1)?.split("~")[0] === peer2.avatar
      );
      const items = Array.from(
        root.querySelectorAll(
          '[data-message-id], [data-msg-id], [data-e2e="chat-message"], [class*="message-item-wrapper"], [class*="messageItem-wrapper"], [class*="messageItemWrapper"], [class*="messageMessageItem"], [class*="message-item-container"]'
        )
      ).filter(visible);
      const itemSet = new Set(items);
      const outer = items.filter((el) => {
        for (let node = el.parentElement; node && node !== root; node = node.parentElement)
          if (itemSet.has(node)) return false;
        return true;
      }).slice(catchUp2 ? 0 : -60);
      const rows = outer.map((el) => {
        const attr = el.dataset.direction ?? "";
        const cls = el.className;
        const icon = pick(el, '[class*="avatar"] img, img[class*="avatar"],[class*="Avatar"] img');
        const content = pick(
          el,
          '[data-e2e="message-text"],[class*="textMessage"],[class*="messageText"],[class*="text-message"],[class*="message-text"],[class*="text-content"],[class*="textContent"]'
        );
        const outgoing = attr === "out" || /\b(self|outgoing|is-me|is-self|right)\b|isSelf|fromSelf|isMine/.test(cls);
        const incoming = attr === "in" || /\b(incoming|received|left)\b|fromOther/.test(cls) || avatarMatch(icon?.parentElement);
        const side = outgoing === incoming ? "unknown" : outgoing ? "out" : "in";
        const unsupported = el.querySelector(
          'video,audio,[class*="shareCard"],[class*="videoCard"],[class*="sticker"],[class*="recall"],[class*="withdraw"]'
        );
        const text = unsupported ? "" : (content?.innerText ?? "").trim();
        const raw = el.dataset.messageId || el.dataset.msgId || el.getAttribute("data-client-message-id") || "";
        const stamp = el.dataset.timestamp || el.dataset.sendTime || el.dataset.createTime || el.dataset.time || el.querySelector("time[datetime]")?.getAttribute("datetime") || "";
        return { raw, side, text, stamp };
      });
      return {
        rows,
        empty: !!pick(root, '[data-e2e="empty-chat"],[class*="emptyChat"]'),
        draft: (box.innerText || box.getAttribute("value") || "").trim()
      };
    },
    { peer: { id: peer.id, avatar: peer.avatar }, editor, base, catchUp }
  );
  if (!data) return;
  return {
    ...data,
    rows: data.rows.map(({ stamp, ...row }) => ({
      ...row,
      ignored: false,
      media: void 0,
      quote: void 0,
      time: messageTime(stamp)
    }))
  };
}
async function snapshot(p, peer, owner, catchUp = false) {
  const im = await imSnapshot(p, peer, owner, catchUp);
  if (isGroup(peer.id)) {
    if (!im) throw new FriendUnavailable("\u65E0\u6CD5\u6838\u5BF9\u6307\u5B9A\u7FA4\u804A");
    return { messages: im.rows.map(({ raw, ...line }) => ({ id: raw, ...line })), draft: im.draft };
  }
  const result = im ?? await renderedSnapshot(p, peer, catchUp);
  if (!result || !result.rows.length && !result.empty)
    throw new FriendUnavailable("\u65E0\u6CD5\u53EF\u9760\u786E\u8BA4\u5355\u804A\u5BF9\u8C61\u6216\u6D88\u606F\u5217\u8868");
  const messages = result.rows.map((r, i) => {
    const key = r.raw || JSON.stringify(result.rows.slice(Math.max(0, i - 3), i + 1).map((m) => [m.side, m.text, m.time]));
    const media = r.media;
    const id = media && !media.quoted && media.kind !== "sticker" ? digest(peer.id, key, r.side, media.kind, media.kind === "share" ? media.item : "") : digest(peer.id, key, r.side, r.text);
    return { id, side: r.side, text: r.text, time: r.time, media, quote: r.quote, ignored: r.ignored };
  });
  return { messages, draft: result.draft };
}
async function readySnapshot(page, peer, owner, catchUp = false) {
  const deadline = Date.now() + 1500;
  for (; ; ) {
    try {
      return await snapshot(page, peer, owner, catchUp);
    } catch (e) {
      if (!(e instanceof ChatLoading) || Date.now() >= deadline) throw e;
      await wait(150);
    }
  }
}
class DouyinBrowser {
  constructor(root = dataRoot()) {
    this.root = root;
  }
  root;
  context;
  home;
  feed;
  feedReady = false;
  manual = false;
  kind;
  nativeWindowHandles = [];
  feedDiagnostics = /* @__PURE__ */ new WeakMap();
  chats = /* @__PURE__ */ new Map();
  owner;
  selfData = /* @__PURE__ */ new WeakMap();
  authAt = 0;
  probeAt = 0;
  async foreground(page) {
    const context = this.context;
    if (!context || page.isClosed()) return;
    await this.setWindowVisible(true);
    const session = typeof context.newCDPSession === "function" ? await context.newCDPSession(page).catch(() => void 0) : void 0;
    if (session) {
      try {
        const { windowId } = await session.send("Browser.getWindowForTarget");
        await session.send("Browser.setWindowBounds", { windowId, bounds: { windowState: "normal" } });
      } catch {
      } finally {
        await session.detach().catch(() => {
        });
      }
    }
    if (!page.isClosed()) await page.bringToFront();
  }
  async setWindowVisible(visible) {
    if (process.platform !== "win32") return;
    const page = this.feed && !this.feed.isClosed() ? this.feed : this.home;
    const refreshHandle = async () => {
      if (!page || page.isClosed()) return false;
      const handle = await browserWindowHandle(page);
      if (!handle) return false;
      this.nativeWindowHandles = [handle];
      return true;
    };
    if (!this.nativeWindowHandles.length) await refreshHandle();
    if (!await setBrowserWindowsVisible(this.nativeWindowHandles, visible)) {
      if (!await refreshHandle() || !await setBrowserWindowsVisible(this.nativeWindowHandles, visible)) {
        throw new Notice(
          visible ? "\u65E0\u6CD5\u663E\u793A\u4E13\u7528\u6D4F\u89C8\u5668\u7A97\u53E3\uFF0C\u8BF7\u91CD\u65B0\u63A5\u7BA1\u3002" : "\u65E0\u6CD5\u9690\u85CF\u4E13\u7528\u6D4F\u89C8\u5668\u7A97\u53E3\uFF0C\u540E\u53F0\u8FD0\u884C\u5DF2\u505C\u6B62\u3002"
        );
      }
    }
  }
  observeFeedPage(page) {
    let diagnostics = this.feedDiagnostics.get(page);
    if (!diagnostics) {
      diagnostics = {
        pageErrors: 0,
        failedRequests: 0,
        failedRequestsByType: {},
        httpErrorsByType: {}
      };
      this.feedDiagnostics.set(page, diagnostics);
      if (typeof page.on === "function") {
        page.on("pageerror", () => diagnostics.pageErrors++);
        page.on("requestfailed", (request) => {
          const type = request.resourceType();
          if (type === "document" || type === "script" || type === "xhr" || type === "fetch") {
            diagnostics.failedRequests++;
            diagnostics.failedRequestsByType[type] = (diagnostics.failedRequestsByType[type] ?? 0) + 1;
          }
        });
        page.on("response", (response) => {
          if (response.status() < 400) return;
          const type = response.request().resourceType();
          if (type === "document" || type === "script" || type === "xhr" || type === "fetch")
            diagnostics.httpErrorsByType[type] = (diagnostics.httpErrorsByType[type] ?? 0) + 1;
        });
      }
    }
    return diagnostics;
  }
  alive() {
    return !!this.context && !!this.context.pages().length;
  }
  async open(directory, manual, choice = { mode: "auto" }) {
    if (process.platform === "win32" && this.context && this.context.pages().length) {
      this.manual = manual;
      if (manual) {
        const page = this.feed && !this.feed.isClosed() ? this.feed : this.home;
        if (page && !page.isClosed()) await this.foreground(page);
      } else {
        await this.setWindowVisible(false);
      }
      if (this.kind) return this.kind;
    }
    await this.close();
    const { path: executablePath, kind } = resolveBrowser(choice);
    try {
      const path = await profilePath(join(this.root, directory), kind);
      const previousWindows = new Set(await listBrowserWindows());
      const ctx = await chromium.launchPersistentContext(path, {
        executablePath,
        headless: process.platform !== "win32" && !manual,
        acceptDownloads: false,
        viewport: { width: 1320, height: 840 },
        args: [
          "--mute-audio",
          "--disable-notifications",
          "--no-first-run",
          "--disable-session-crashed-bubble",
          ...process.platform === "win32" ? ["--start-minimized"] : []
        ],
        ignoreDefaultArgs: manual ? ["--mute-audio"] : [],
        timeout: 2e4
      });
      this.context = ctx;
      this.manual = manual;
      this.kind = kind;
      const discoveredWindows = await findNewBrowserWindows(previousWindows);
      ctx.setDefaultTimeout(4500);
      ctx.setDefaultNavigationTimeout(2e4);
      ctx.on("close", () => {
        if (this.context === ctx) {
          this.context = void 0;
          this.nativeWindowHandles = [];
        }
      });
      const page = ctx.pages()[0] ?? await ctx.newPage();
      for (const extra of ctx.pages().slice(1)) await extra.close();
      this.home = page;
      const windowHandle = process.platform === "win32" ? await browserWindowHandle(page) : void 0;
      this.nativeWindowHandles = windowHandle ? [windowHandle] : discoveredWindows;
      this.probeAt = 0;
      this.authAt = 0;
      if (!manual) await this.setWindowVisible(false);
      if (!manual) this.selfData.set(page, webProfile(page));
      await page.goto(base + "/user/self", { waitUntil: "domcontentloaded" });
      if (manual) await this.foreground(page);
      else await this.setWindowVisible(false);
      return kind;
    } catch (error) {
      await this.close();
      if (error instanceof Notice) throw error;
      throw new Notice("\u6D4F\u89C8\u5668\u542F\u52A8\u6216\u52A0\u8F7D\u5931\u8D25\uFF0C\u8BF7\u68C0\u67E5\u7F51\u7EDC\u548C\u6D4F\u89C8\u5668\uFF0C\u786E\u8BA4\u4E13\u7528\u76EE\u5F55\u672A\u88AB\u5360\u7528\u3002");
    }
  }
  async close() {
    const ctx = this.context;
    this.context = void 0;
    this.selfData = /* @__PURE__ */ new WeakMap();
    this.owner = void 0;
    this.chats.clear();
    this.feed = void 0;
    this.feedReady = false;
    this.manual = false;
    this.kind = void 0;
    this.nativeWindowHandles = [];
    this.home = void 0;
    if (ctx) await ctx.close();
  }
  async erase(directory) {
    if (!/^[0-9a-f-]{36}$/.test(directory)) throw new Notice("\u767B\u5F55\u76EE\u5F55\u65E0\u6548\u3002");
    await this.close();
    await rm(join(this.root, directory), { recursive: true, force: true, maxRetries: 3 });
  }
  async visitSelf(p, probePath) {
    this.selfData.set(p, webProfile(p));
    await p.goto(base + (probePath ?? "/user/self"), { waitUntil: "domcontentloaded" });
    await p.locator(userInfo + ", h1").filter({ visible: true }).first().waitFor({ timeout: 5e3 }).catch(() => {
    });
  }
  async checkPage(p, remember = true) {
    if (await blocked(p)) return { kind: "verify" };
    const step = await loginStep(p.mainFrame());
    if (step) return step;
    const dom = await profile(p);
    const response = this.selfData.get(p);
    const api = dom.self && !this.owner ? await Promise.race([response, wait(500).then(() => void 0)]) : await response;
    if (api && this.owner && this.owner !== api.uid)
      throw new AccountUnavailable("\u8D26\u53F7\u8EAB\u4EFD\u53D8\u5316\uFF0C\u7B49\u5F85\u6838\u5BF9\u539F\u8D26\u53F7\u3002");
    if (api && await blocked(p)) return { kind: "verify" };
    if (api?.number && dom.self && dom.number && dom.number !== api.number) return { kind: "unconfirmed" };
    const self = api?.number ? api : dom;
    if ((api?.number || dom.self && new URL(p.url()).pathname.startsWith("/user/")) && self.number) {
      if (remember) {
        this.owner = api?.uid;
        this.authAt = Date.now();
        this.probeAt = 0;
      }
      return {
        kind: "ready",
        id: digest(self.number),
        label: (self.name || "\u6296\u97F3\u53F7") + " \xB7 \u5C3E\u53F7 " + self.number.slice(-4)
      };
    }
  }
  // Keep cookie data local to this check. Callers only receive a boolean.
  async hasSession() {
    if (!this.context) return false;
    const now = Date.now() / 1e3;
    return (await this.context.cookies(base + "/")).some(
      ({ name, value, expires, partitionKey }) => (name === "sessionid" || name === "sessionid_ss") && !partitionKey && value.length > 0 && value !== "deleted" && (expires === -1 || expires > now)
    );
  }
  // During login only look for blockers. Never navigate, click or capture the user's window.
  async loginComplete() {
    try {
      if (!await this.hasSession()) return false;
      const pages = this.context?.pages() ?? [];
      for (const page of pages) {
        if (await blocked(page)) return false;
        if (await page.locator('[role="dialog"], [aria-modal="true"], dialog[open]').filter({ visible: true }).first().isVisible())
          return false;
        if (await loginStep(page.mainFrame())) return false;
      }
      return pages.length > 0;
    } catch {
      return false;
    }
  }
  async probeLogin(path = "/user/self", immediate = false) {
    if (!this.probeAt && !immediate) this.probeAt = Date.now() + 6e3;
    if (Date.now() < this.probeAt) return;
    this.probeAt = Date.now() + 3e4;
    return this.temporary(async (probe) => {
      await this.visitSelf(probe, path);
      const result = await this.checkPage(probe);
      if (result || path !== "/user/self") return result;
      const link = await accountPath(probe);
      if (!link) return;
      await this.visitSelf(probe, link);
      return this.checkPage(probe);
    }).catch(() => void 0);
  }
  async identity(refresh = false) {
    const p = this.home;
    if (!p || p.isClosed()) throw new AccountUnavailable("\u6D4F\u89C8\u5668\u5DF2\u5173\u95ED\u3002");
    if (!await this.hasSession()) return { kind: "login" };
    if (refresh || Date.now() - this.authAt > 18e4 && this.authAt !== 0) {
      this.probeAt = 0;
      await this.visitSelf(p);
    }
    let result = await this.checkPage(p);
    if (!result) {
      const path = await accountPath(p);
      result = await this.probeLogin(path, !!path || refresh);
    }
    if (result?.kind !== "ready") this.authAt = 0;
    if (!await this.hasSession()) return { kind: "login" };
    return result ?? { kind: "unconfirmed" };
  }
  async verified(p, id) {
    profileId.parse(id);
    const response = webProfile(p, id);
    await p.goto(base + "/user/" + id, { waitUntil: "domcontentloaded" });
    const api = this.owner ? await response : await Promise.race([
      response,
      p.getByText(/^(互相关注|相互关注|互关)$/).first().waitFor({ timeout: 6e3 }).catch(() => {
      }).then(() => wait(400)).then(() => void 0)
    ]);
    if (await blocked(p)) throw new LoginRequired("verify");
    if (new URL(p.url()).pathname.replace(/\/$/, "") !== "/user/" + id)
      throw new FriendUnavailable("\u597D\u53CB\u4E3B\u9875\u53D1\u751F\u8DF3\u8F6C");
    if (api) {
      if (api.uid === this.owner) throw new FriendUnavailable("\u597D\u53CB\u4E3B\u9875\u4E0E\u672C\u4EBA\u8D26\u53F7\u76F8\u540C");
      if (!api.mutual) throw new FriendUnavailable("\u597D\u53CB\u4E3B\u9875\u8FD4\u56DE\u7684\u5173\u6CE8\u72B6\u6001\u672A\u80FD\u786E\u8BA4\u4E92\u76F8\u5173\u6CE8");
      return { uid: api.uid, name: api.name, id };
    }
    const data = await profile(p);
    if (this.owner || !data.mutual || !data.name || data.self) {
      const step = await loginStep(p.mainFrame());
      if (step) throw new LoginRequired(step.kind);
      throw new FriendUnavailable("\u597D\u53CB\u4E3B\u9875\u8D44\u6599\u4E0D\u5B8C\u6574\uFF0C\u672A\u80FD\u786E\u8BA4\u4E92\u76F8\u5173\u6CE8");
    }
    return { ...data, id };
  }
  async temporary(use) {
    if (!this.context) throw new Notice("\u8BF7\u5148\u767B\u5F55\u3002");
    const p = await this.context.newPage();
    try {
      return await use(p);
    } finally {
      await p.close().catch(() => {
      });
    }
  }
  async inspect(id) {
    return this.temporary(async (p) => (await this.verified(p, id)).name);
  }
  async groups(account, valid) {
    return this.temporary(async (p) => {
      await this.visitSelf(p);
      const who = await this.checkPage(p, false);
      if (!valid() || who?.kind !== "ready" || who.id !== account || !(await this.selfData.get(p))?.uid || !await this.hasSession())
        throw new Notice("\u65E0\u6CD5\u6838\u5BF9\u5F53\u524D\u767B\u5F55\u8D26\u53F7\uFF0C\u8BF7\u91CD\u65B0\u8FDE\u63A5\u3002");
      try {
        return await groupList(p, valid);
      } catch {
        throw new Notice("\u7FA4\u804A\u5217\u8868\u5C1A\u672A\u5C31\u7EEA\uFF0C\u8BF7\u5237\u65B0\u91CD\u8BD5\u3002");
      }
    });
  }
  async mutuals(account, valid) {
    return this.temporary(async (p) => {
      await this.visitSelf(p);
      const who = await this.checkPage(p, false);
      if (who?.kind === "verify") throw new Notice("\u8BF7\u5148\u4EBA\u5DE5\u63A5\u7BA1\uFF0C\u5728\u6296\u97F3\u5B8C\u6210\u9A8C\u8BC1\u3002");
      if (!valid() || who?.kind !== "ready" || who.id !== account || !await this.hasSession())
        throw new Notice("\u65E0\u6CD5\u6838\u5BF9\u5F53\u524D\u767B\u5F55\u8D26\u53F7\uFF0C\u8BF7\u91CD\u65B0\u8FDE\u63A5\u3002");
      const self = await this.selfData.get(p);
      try {
        return await readMutuals(p, self?.sec, valid);
      } finally {
        if (valid() && !p.isClosed()) {
          if (await blocked(p)) throw new Notice("\u8BF7\u5148\u4EBA\u5DE5\u63A5\u7BA1\uFF0C\u5728\u6296\u97F3\u5B8C\u6210\u9A8C\u8BC1\u3002");
          if (!await this.hasSession()) throw new Notice("\u767B\u5F55\u5DF2\u5931\u6548\uFF0C\u8BF7\u91CD\u65B0\u767B\u5F55\u3002");
        }
      }
    });
  }
  async release(id) {
    for (const [uid, chat] of this.chats)
      if (!id || id === uid) {
        this.chats.delete(uid);
        await chat.page.close().catch(() => {
        });
      }
  }
  async reopenIfEmpty(id) {
    const chat = this.chats.get(id);
    if (!chat) return false;
    if (!chat.page.isClosed()) {
      if (await blocked(chat.page)) throw new LoginRequired("verify");
      if (isGroup(id) && await chat.page.locator(".MsgInputReferenceref_box:visible").count()) return false;
      const empty = await chat.page.locator(editor).evaluateAll(
        (boxes) => boxes.every(
          (el) => !el.querySelector("img,video,audio") && !(el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement ? el.value : el.textContent ?? "").replace(/[\u200b\ufeff]/g, "").trim()
        )
      );
      if (!empty) return false;
    }
    await this.release(id);
    return true;
  }
  async prepareChat(id, refresh = false) {
    await this.chat(id, refresh);
  }
  async chat(id, refresh = false, verified) {
    const existing = this.chats.get(id);
    if (existing) {
      if (existing.page.isClosed()) throw new FriendUnavailable("\u4F1A\u8BDD\u9875\u9762\u5DF2\u5173\u95ED");
      if (await blocked(existing.page)) throw new LoginRequired("verify");
      if (isGroup(id)) return existing;
      if (verified || refresh || Date.now() - existing.opened > 18e4) {
        const peer = verified ?? await this.temporary((p2) => this.verified(p2, id));
        if (existing.peer.uid && peer.uid !== existing.peer.uid)
          throw new FriendUnavailable("\u672A\u80FD\u91CD\u65B0\u6838\u5BF9\u539F\u597D\u53CB\u8EAB\u4EFD");
        existing.peer = peer;
        existing.opened = Date.now();
      }
      return existing;
    }
    if (!this.context) throw new Notice("\u8BF7\u5148\u8FDE\u63A5\u6D4F\u89C8\u5668\u3002");
    const p = await this.context.newPage();
    let page = p;
    try {
      if (isGroup(id)) {
        const owner = this.owner;
        if (!owner) throw new FriendUnavailable("\u65E0\u6CD5\u6838\u5BF9\u7FA4\u804A\u6240\u5C5E\u8D26\u53F7");
        await this.visitSelf(p);
        const who = await this.checkPage(p, false);
        if (who?.kind === "verify" || who?.kind === "login") throw new LoginRequired(who.kind);
        if (who?.kind !== "ready" || (await this.selfData.get(p))?.uid !== owner)
          throw new FriendUnavailable("\u65E0\u6CD5\u6838\u5BF9\u7FA4\u804A\u6240\u5C5E\u8D26\u53F7");
        const list = await groupList(p, () => this.owner === owner && !p.isClosed(), id);
        const peer2 = list.items[0];
        if (peer2?.id !== id) throw new FriendUnavailable("\u672A\u80FD\u6838\u5BF9\u6307\u5B9A\u7FA4\u804A");
        const chat2 = { page: p, peer: peer2, opened: Date.now() };
        this.chats.set(id, chat2);
        return chat2;
      }
      const peer = await this.verified(p, id);
      const action = p.getByText(/^私信$/).filter({ visible: true });
      await action.first().waitFor({ timeout: 5e3 }).catch(() => {
      });
      if (await action.count() !== 1) throw new FriendUnavailable("\u672A\u627E\u5230\u552F\u4E00\u7684\u79C1\u4FE1\u5165\u53E3");
      const popup = p.waitForEvent("popup", { timeout: 1800 }).catch(() => null);
      await action.click();
      page = await popup ?? p;
      if (page !== p) await p.close();
      await page.locator(editor).filter({ visible: true }).first().waitFor({ timeout: 9e3 });
      if (await blocked(page)) throw new LoginRequired("verify");
      if (!peer.uid) await wait(700);
      const chat = { page, peer, opened: Date.now() };
      this.chats.set(id, chat);
      return chat;
    } catch (e) {
      try {
        if (!page.isClosed() && !(e instanceof LoginRequired) && new URL(page.url()).origin === base) {
          if (await blocked(page)) throw new LoginRequired("verify");
          if (!await this.hasSession()) throw new LoginRequired("login");
        }
      } finally {
        await page.close().catch(() => {
        });
      }
      throw e;
    }
  }
  async read(id, catchUp = false, refresh = false) {
    const opening = !this.chats.has(id);
    const chat = await this.chat(id, refresh);
    const { page, peer } = chat;
    let v = await (opening ? readySnapshot : snapshot)(page, peer, this.owner, catchUp);
    if (chat.cleanup) {
      if (!await chat.cleanup()) throw new ChatLoading("\u6B63\u5728\u590D\u67E5\u4E0A\u6B21\u672A\u6E05\u7406\u7684\u56DE\u590D");
      delete chat.cleanup;
      v = await snapshot(page, peer, this.owner, catchUp);
    }
    const last = lastMessage(v.messages);
    if (!v.draft && last?.quote === "unavailable" && chat.checkedQuote !== last.id) {
      chat.checkedQuote = last.id;
      await wait(350);
      v = await snapshot(page, peer, this.owner, catchUp);
    }
    if (isGroup(id) && !v.draft) {
      const state = await groupEditor(page);
      if (!state) throw new ChatLoading("\u7FA4\u804A\u8F93\u5165\u6846\u5C1A\u672A\u5C31\u7EEA");
      if (state.target) throw new DraftPresent("\u68C0\u6D4B\u5230\u672A\u53D1\u9001\u7684\u5F15\u7528");
    }
    if (v.draft) throw new DraftPresent("\u68C0\u6D4B\u5230\u672A\u53D1\u9001\u7684\u8F93\u5165\u5185\u5BB9\uFF0C\u5DF2\u6682\u505C\u4EE5\u4FBF\u672C\u4EBA\u5904\u7406\u3002");
    return v.messages;
  }
  async media(id, ref, anchor, signal, vision = true, target) {
    const chat = this.chats.get(id);
    if (!chat) throw new MediaChanged();
    const matches = async () => {
      signal.throwIfAborted();
      if (chat !== this.chats.get(id) || !await this.hasSession() || await blocked(chat.page)) return false;
      const { messages, draft } = await snapshot(chat.page, chat.peer, this.owner);
      return !draft && (isGroup(id) ? target ? matchesGroupTarget(messages, anchor, target) && (ref.message === anchor || target.related?.some((r) => r.id === ref.message)) : messages.some((r) => r.id === anchor && r.side === "in" && r.media?.message === ref.message) : latest(messages) === anchor) && hasMedia(messages, ref);
    };
    const job = (chat.reading ?? Promise.resolve()).then(async () => {
      if (!await matches().catch(() => false)) throw new MediaChanged();
      const read = ref.kind === "audio" ? readVoice(chat.page, ref, signal) : readVisual(chat.page, ref, signal, vision);
      const part = await read.catch(() => void 0);
      signal.throwIfAborted();
      if (!await matches().catch(() => false)) throw new MediaChanged();
      return part;
    });
    chat.reading = job.then(
      () => {
      },
      () => {
      }
    );
    return job;
  }
  async send(id, account, expected, text, valid, prepare, media = [], quotes = [], target, mentions = []) {
    const who = await sendCheck("\u6838\u5BF9\u767B\u5F55\u8D26\u53F7", () => this.identity(true));
    if (who.kind === "login" || who.kind === "verify") throw new LoginRequired(who.kind);
    if (who.kind !== "ready" || who.id !== account)
      throw new AccountUnavailable("\u65E0\u6CD5\u6838\u5BF9\u539F\u8D26\u53F7\u8EAB\u4EFD\uFF0C\u505C\u6B62\u53D1\u9001\u3002");
    if (!valid()) return false;
    if (!isGroup(id) && (target || mentions.length) || mentions.length && !target) return false;
    if (mentions.some((uid) => !/^[1-9]\d{0,19}$/.test(uid) || uid === account) || new Set(mentions).size !== mentions.length)
      return false;
    const peer = target || isGroup(id) ? void 0 : await sendCheck("\u6838\u5BF9\u4E92\u5173\u5173\u7CFB", () => this.temporary((p) => this.verified(p, id)));
    if (!valid()) return false;
    const chat = await sendCheck("\u6253\u5F00\u4F1A\u8BDD", () => this.chat(id, false, peer));
    if (!target && !isGroup(id) && chat.peer.uid && !peer?.uid)
      throw new SendSkipped("\u672A\u80FD\u91CD\u65B0\u53D6\u5F97\u597D\u53CB\u8EAB\u4EFD\u4FE1\u606F");
    await chat.reading;
    if (!valid() || chat !== this.chats.get(id)) return false;
    const { page } = chat;
    if (await page.locator(".commonFavoriteMediaPreviewpreview:visible").count())
      throw new SendSkipped("\u5A92\u4F53\u9884\u89C8\u5C1A\u672A\u5173\u95ED");
    const read = () => readySnapshot(page, chat.peer, this.owner);
    const current = (rows) => valid() && (target ? matchesGroupTarget(rows, expected, target) : latest(rows) === expected) && media.every((ref) => hasMedia(rows, ref)) && quotes.every((key) => rows.some((row) => row.quote && quoteKey(row) === key));
    const before = await sendCheck("\u6838\u5BF9\u4F1A\u8BDD", read);
    if (!current(before.messages) || before.draft) return false;
    const referenced = async (automatic = false) => {
      if (!target) return true;
      const e = await groupEditor(page);
      return e?.target === expected && e.group === id && e.sender === target.sender && (!automatic || e.automatic);
    };
    if (isGroup(id)) {
      const state = await groupEditor(page);
      if (!state) throw new ChatLoading("\u7FA4\u804A\u8F93\u5165\u6846\u5C1A\u672A\u5C31\u7EEA");
      if (state.target || state.draft) throw new DraftPresent("\u68C0\u6D4B\u5230\u672A\u53D1\u9001\u7684\u7FA4\u804A\u5185\u5BB9\u6216\u5F15\u7528\uFF0C\u8BF7\u5148\u5904\u7406\u3002");
    }
    const input = page.locator(editor).filter({ visible: true });
    const send = page.locator(sendButton).filter({ visible: true });
    if (await sendCheck("\u67E5\u627E\u8F93\u5165\u6846", () => input.count()) !== 1) throw new SendSkipped("\u672A\u627E\u5230\u552F\u4E00\u7684\u8F93\u5165\u6846");
    text = replyText(text);
    if (!text) return false;
    const field = await sendCheck("\u6838\u5BF9\u8F93\u5165\u6846", () => input.elementHandle({ timeout: 1500 }));
    const guard = await sendCheck(
      "\u6838\u5BF9\u8349\u7A3F",
      () => field.evaluateHandle((el) => {
        let changed = false;
        const onInput = () => {
          changed = true;
        };
        return {
          watch: () => el.addEventListener("input", onInput, true),
          untouched: () => el.isConnected && !changed && !el.querySelector("img,video,audio"),
          release: () => el.removeEventListener("input", onInput, true)
        };
      })
    );
    const untouched = () => guard.evaluate((g) => g.untouched()).catch(() => false);
    const release = async () => {
      await guard.evaluate((g) => g.release()).catch(() => {
      });
      await guard.dispose().catch(() => {
      });
      await field.dispose().catch(() => {
      });
    };
    let ownsReference = false;
    let expectedDraft = text;
    const cleanup = async () => {
      const current2 = await read().catch(() => void 0);
      if (!current2) return false;
      const owned = await untouched() && (!target || ownsReference && await referenced());
      if (owned && (replyText(current2.draft) === text || replyText(current2.draft) === replyText(expectedDraft))) {
        try {
          await field.fill("", { timeout: 1500 });
        } catch {
          return false;
        }
      }
      if (target && owned) await clearReply(page, id, expected, target.sender).catch(() => false);
      await release();
      return true;
    };
    let confirmed = false;
    try {
      if (!valid()) return false;
      if (target) {
        if (!await sendCheck("\u9009\u4E2D\u7FA4\u804A\u539F\u6D88\u606F", () => selectReply(page, id, expected, target.sender)))
          throw new SendSkipped("\u672A\u80FD\u6838\u5BF9\u7FA4\u804A\u5F15\u7528");
        ownsReference = true;
        if (!valid() || !await referenced(true) || !valid()) return false;
      }
      if (mentions.length) {
        if (!await sendCheck("\u9009\u62E9\u7FA4\u804A@\u5BF9\u8C61", () => insertMentions(page, input, mentions)))
          throw new SendSkipped("\u672A\u80FD\u5728\u7FA4\u804A\u5019\u9009\u5217\u8868\u4E2D\u627E\u5230\u6307\u5B9A\u7684@\u5BF9\u8C61");
        const prefix = await sendCheck("\u6838\u5BF9\u7FA4\u804A@\u5BF9\u8C61", () => input.innerText());
        if (!prefix.trim()) throw new SendSkipped("\u7FA4\u804A@\u5BF9\u8C61\u672A\u63D2\u5165\u8F93\u5165\u6846");
        await sendCheck("\u586B\u5199\u56DE\u590D\u6B63\u6587", async () => {
          await field.press("End");
          await page.keyboard.insertText(text);
        });
        expectedDraft = await sendCheck("\u6838\u5BF9\u56DE\u590D\u8349\u7A3F", () => input.innerText());
      } else {
        await sendCheck("\u586B\u5199\u56DE\u590D", () => field.fill(text));
      }
      await sendCheck("\u6838\u5BF9\u8F93\u5165\u6846", () => guard.evaluate((g) => g.watch()));
      const check = await sendCheck("\u6838\u5BF9\u8F93\u5165\u5185\u5BB9", read);
      if (!current(check.messages)) return false;
      if (!check.draft) throw new SendSkipped("\u8F93\u5165\u6846\u672A\u4FDD\u7559\u56DE\u590D");
      if (replyText(check.draft) !== replyText(expectedDraft) || !await untouched()) return false;
      const count = await sendCheck("\u67E5\u627E\u53D1\u9001\u6309\u94AE", () => send.count());
      if (count > 1) throw new SendSkipped("\u53D1\u9001\u6309\u94AE\u4E0D\u552F\u4E00");
      if (count === 1) await sendCheck("\u7B49\u5F85\u53D1\u9001\u6309\u94AE\u53EF\u7528", () => send.click({ trial: true, timeout: 3500 }));
      await prepare();
      if (!valid()) return false;
      if (!await sendCheck("\u590D\u6838\u767B\u5F55\u72B6\u6001", () => this.hasSession())) throw new LoginRequired("login");
      const final = await sendCheck("\u590D\u6838\u4F1A\u8BDD", read);
      if (!current(final.messages) || !await referenced() || !valid()) return false;
      if (!final.draft) throw new SendSkipped("\u8F93\u5165\u6846\u5728\u63D0\u4EA4\u524D\u5DF2\u91CD\u7F6E");
      if (final.draft !== check.draft || !await untouched() || !valid()) return false;
      let clickFailed = false;
      try {
        if (count === 1) await send.click({ timeout: 1500 });
        else await input.press("Enter", { timeout: 1500 });
      } catch {
        clickFailed = true;
      }
      const deadline = Date.now() + 8e3;
      while (Date.now() < deadline && valid()) {
        await wait(350);
        try {
          const after = await snapshot(page, chat.peer, this.owner);
          const result = receipt(final.messages, after.messages, text, mentions);
          if (result) {
            if (target) {
              const quote = after.messages.find((r) => r.id === result)?.quote;
              if (!quote || quote === "unavailable" || quote.original !== expected) continue;
            }
            if (after.draft) await cleanup();
            confirmed = true;
            return target ? { id: result, messages: after.messages } : result;
          }
          if (after.draft) continue;
        } catch (e) {
          if (e instanceof ChatLoading) continue;
          throw new SendUnconfirmed("\u63D0\u4EA4\u540E\u65E0\u6CD5\u6838\u5BF9\u539F\u4F1A\u8BDD");
        }
      }
      if (clickFailed) throw new SendUnconfirmed("\u63D0\u4EA4\u53D1\u9001\u64CD\u4F5C\u65F6\u672A\u6536\u5230\u786E\u8BA4");
      throw new SendUnconfirmed(valid() ? "\u7B49\u5F85\u539F\u4F1A\u8BDD\u53D1\u9001\u56DE\u6267\u8D85\u65F6" : "\u6838\u5BF9\u53D1\u9001\u56DE\u6267\u65F6\u8FD0\u884C\u72B6\u6001\u5DF2\u53D8\u66F4");
    } finally {
      if (confirmed || this.chats.get(id) !== chat) await release();
      else if (!await cleanup()) chat.cleanup = cleanup;
    }
  }
  async feedPage(signal) {
    if (!this.context) throw new AccountUnavailable("\u6D4F\u89C8\u5668\u5DF2\u5173\u95ED\u3002");
    let page = this.feed;
    if (!page || page.isClosed()) {
      page = await this.context.newPage();
      this.feed = page;
      this.feedReady = false;
    }
    const diagnostics = this.observeFeedPage(page);
    let homeHttpStatus;
    const describe = (probe) => describeFeedNavigation({
      ...probe,
      httpStatus: homeHttpStatus,
      pageErrors: diagnostics.pageErrors,
      failedRequests: diagnostics.failedRequests,
      failedRequestsByType: diagnostics.failedRequestsByType,
      httpErrorsByType: diagnostics.httpErrorsByType
    });
    signal.throwIfAborted();
    const url = new URL(page.url());
    if (this.feedReady && (url.origin !== base || url.pathname !== "/")) this.feedReady = false;
    if (!this.feedReady) {
      if (url.origin !== base || url.pathname !== "/") {
        const response = await page.goto(base + "/", { waitUntil: "domcontentloaded" });
        homeHttpStatus = response?.status();
      }
      signal.throwIfAborted();
      if (!await this.hasSession()) throw new LoginRequired("login");
      const feed = page.locator(".recommend-slidelist");
      if (await feed.isVisible().catch(() => false)) {
        this.feedReady = true;
      } else {
        const recommendation = page.getByRole("link", { name: "\u63A8\u8350", exact: true }).filter({ visible: true });
        const waitForFeed = async () => {
          signal.throwIfAborted();
          try {
            await feed.waitFor({ state: "visible", timeout: 12e3 });
            this.feedReady = true;
          } catch {
            signal.throwIfAborted();
            throw new ChatLoading("\u63A8\u8350\u5165\u53E3\u5DF2\u6253\u5F00\uFF0C\u4F46\u63A8\u8350\u6D41\u5217\u8868\u5C1A\u672A\u52A0\u8F7D\u51FA\u6765");
          }
        };
        const initialNavigation = await probeRecommendationNavigation(page, true);
        if (initialNavigation.clicked) {
          await waitForFeed();
        } else {
          try {
            await recommendation.first().waitFor({ state: "visible", timeout: 7e3 });
          } catch {
            signal.throwIfAborted();
            if (!await this.hasSession()) throw new LoginRequired("login");
            if (await feed.isVisible().catch(() => false)) {
              this.feedReady = true;
            } else {
              const alternate = await probeRecommendationNavigation(page, true);
              if (alternate.clicked) {
                await waitForFeed();
              } else {
                try {
                  const response = await page.goto(base + "/", { waitUntil: "domcontentloaded" });
                  homeHttpStatus = response?.status();
                } catch {
                  signal.throwIfAborted();
                  throw new ChatLoading("\u63A8\u8350\u9875\u9996\u9875\u91CD\u65B0\u52A0\u8F7D\u5931\u8D25\uFF0C\u5C06\u81EA\u52A8\u590D\u67E5");
                }
                signal.throwIfAborted();
                if (!await this.hasSession()) throw new LoginRequired("login");
                try {
                  await recommendation.first().waitFor({ state: "visible", timeout: 12e3 });
                } catch {
                  signal.throwIfAborted();
                  if (await feed.isVisible().catch(() => false)) this.feedReady = true;
                  else {
                    const fallback = await probeRecommendationNavigation(page, true);
                    if (!fallback.clicked)
                      throw new ChatLoading(
                        "\u6296\u97F3\u9996\u9875\u672A\u663E\u793A\u63A8\u8350\u5165\u53E3\uFF0C\u5DF2\u81EA\u52A8\u91CD\u65B0\u52A0\u8F7D\u5E76\u7EE7\u7EED\u590D\u67E5\uFF08" + describe(fallback) + "\uFF09"
                      );
                    await waitForFeed();
                  }
                }
              }
            }
          }
        }
        if (!this.feedReady) {
          if (await recommendation.count() === 1) {
            await recommendation.click();
            await waitForFeed();
          } else {
            const alternate = await probeRecommendationNavigation(page, true);
            if (!alternate.clicked)
              throw new ChatLoading("\u672A\u627E\u5230\u552F\u4E00\u7684\u63A8\u8350\u6D41\u5165\u53E3\uFF08" + describe(alternate) + "\uFF09");
            await waitForFeed();
          }
        }
      }
    }
    if (!await this.hasSession()) throw new LoginRequired("login");
    await this.dismissFeedGuide(page, signal);
    return page;
  }
  async closeFeedTab() {
    const page = this.feed;
    this.feed = void 0;
    this.feedReady = false;
    if (page && !page.isClosed()) await page.close();
  }
  async dismissFeedGuide(page, signal) {
    signal.throwIfAborted();
    const result = await page.evaluate(() => {
      const visible = (el) => el.getClientRects().length > 0;
      const root = document.querySelector(".recommend-slidelist");
      if (!root) return { found: false };
      const masks = [...root.querySelectorAll('[data-e2e="recommend-guide-mask"]')].filter(visible);
      if (!masks.length) return { found: false };
      if (masks.length !== 1) return { found: true, dismissed: false };
      const mask = masks[0];
      const text = (mask.innerText || "").replace(/\s+/g, " ");
      const buttons = [...mask.querySelectorAll("button")].filter(
        (button) => visible(button) && button.innerText.trim() === "\u6211\u77E5\u9053\u4E86"
      );
      if (!text.includes("\u67E5\u770B\u66F4\u591A\u63A8\u8350\u89C6\u9891") || !text.includes("\u952E\u76D8\u4E0A\u4E0B\u952E") || buttons.length !== 1 || mask.closest('.componentsRightPanelwrapper, [role="dialog"], [aria-modal="true"]'))
        return { found: true, dismissed: false };
      buttons[0].click();
      return { found: true, dismissed: true };
    });
    signal.throwIfAborted();
    if (result.found && !result.dismissed) throw new ChatLoading("\u63A8\u8350\u6D41\u7684\u64CD\u4F5C\u5F15\u5BFC\u5C1A\u672A\u80FD\u5B89\u5168\u5173\u95ED");
    if (result.dismissed) {
      await page.locator('.recommend-slidelist [data-e2e="recommend-guide-mask"]').waitFor({ state: "detached", timeout: 1500 }).catch(() => {
      });
    }
  }
  async feedRead(signal, vision = true) {
    const page = await this.feedPage(signal);
    const deadline = Date.now() + 9e3;
    let info;
    while (Date.now() < deadline) {
      signal.throwIfAborted();
      info = await feedIdentity(page);
      if (info) break;
      await wait(180);
    }
    if (!info) throw new ChatLoading("\u63A8\u8350\u6D41\u5C1A\u672A\u52A0\u8F7D\u51FA\u4F5C\u54C1");
    if (info.advertisement || info.livestream)
      return {
        id: info.id,
        ...info.title && { title: info.title },
        ...info.advertisement && { advertisement: true },
        ...info.livestream && { livestream: true }
      };
    const root = page.locator('[data-e2e-vid="' + info.id + '"]:visible').first();
    const ref = { kind: "share", message: "feed:" + info.id, item: info.id, title: info.title };
    const video = await readClip(page, root, ref, signal, vision);
    if (!video) throw new MediaChanged();
    return { id: info.id, ...info.title && { title: info.title }, video };
  }
  async feedNext(signal) {
    const page = await this.feedPage(signal);
    const before = (await feedIdentity(page))?.id;
    await page.keyboard.press("ArrowDown");
    const deadline = Date.now() + 8e3;
    while (Date.now() < deadline) {
      signal.throwIfAborted();
      const after = (await feedIdentity(page))?.id;
      if (after && after !== before) return;
      await wait(180);
    }
    throw new ChatLoading("\u63A8\u8350\u6D41\u672A\u80FD\u5207\u6362\u5230\u4E0B\u4E00\u6761\u4F5C\u54C1");
  }
  async feedAction(action, payload, signal) {
    const page = await this.feedPage(signal);
    const root = page.locator('[data-e2e="feed-active-video"]:visible, [data-e2e-vid]:visible').filter({ has: page.locator("video") }).first();
    if (await root.count() !== 1) return { status: "failed", note: "\u672A\u627E\u5230\u552F\u4E00\u7684\u5F53\u524D\u4F5C\u54C1" };
    signal.throwIfAborted();
    if (action === "like" || action === "favorite") {
      const result = await root.evaluate((element, labels2) => {
        const visible = (el) => !!el.getClientRects().length;
        const nodes = [
          ...element.querySelectorAll('button,[role="button"],[aria-label],[title]')
        ].filter(visible);
        const wanted = nodes.filter((node2) => {
          const text2 = [node2.getAttribute("aria-label"), node2.getAttribute("title"), node2.innerText].filter(Boolean).join(" ");
          return labels2.some((label) => text2.includes(label));
        });
        if (wanted.length !== 1) return { found: false, active: false };
        const node = wanted[0];
        const text = [node.getAttribute("aria-label"), node.getAttribute("title"), node.innerText].filter(Boolean).join(" ");
        const active = node.getAttribute("aria-pressed") === "true" || /取消|已(?:点|收)/.test(text) || /active|selected|liked|collected/i.test(node.className);
        if (!active) node.click();
        return { found: true, active };
      }, feedActionLabels[action]);
      if (!result.found)
        return {
          status: "failed",
          note: "\u672A\u627E\u5230\u552F\u4E00\u7684" + (action === "like" ? "\u70B9\u8D5E" : "\u6536\u85CF") + "\u63A7\u4EF6"
        };
      return {
        status: result.active ? "skipped" : "success",
        ...result.active && { note: "\u5F53\u524D\u4F5C\u54C1\u5DF2\u7ECF\u6267\u884C\u8FC7\u8BE5\u64CD\u4F5C" }
      };
    }
    const labels = feedActionLabels[action];
    const button = page.locator('button,[role="button"],[aria-label],[title]').filter({ visible: true }).filter({ hasText: new RegExp(labels.join("|")) });
    if (await button.count() !== 1)
      return {
        status: "failed",
        note: "\u672A\u627E\u5230\u552F\u4E00\u7684" + (action === "comment" ? "\u8BC4\u8BBA" : "\u5206\u4EAB") + "\u63A7\u4EF6"
      };
    await button.click();
    if (action === "comment") {
      const text = payload.comment?.trim();
      if (!text) return { status: "skipped", note: "\u6A21\u578B\u6CA1\u6709\u751F\u6210\u8BC4\u8BBA" };
      const input = page.locator('textarea:visible,[contenteditable="true"]:visible').last();
      if (await input.count() !== 1) return { status: "failed", note: "\u672A\u627E\u5230\u8BC4\u8BBA\u8F93\u5165\u6846" };
      await input.fill(text);
      const publish = page.locator('button,[role="button"]').filter({ visible: true }).filter({ hasText: /发布|发送|评论/ });
      if (await publish.count() !== 1) return { status: "failed", note: "\u672A\u627E\u5230\u8BC4\u8BBA\u53D1\u5E03\u6309\u94AE" };
      await publish.click();
      return { status: "success" };
    }
    const target = payload.target?.trim();
    if (!target) return { status: "failed", note: "\u6CA1\u6709\u5206\u4EAB\u76EE\u6807" };
    const recipient = page.getByText(target, { exact: true }).filter({ visible: true });
    if (await recipient.count() !== 1) return { status: "failed", note: "\u672A\u627E\u5230\u5206\u4EAB\u76EE\u6807" };
    await recipient.click();
    const send = page.locator('button,[role="button"]').filter({ visible: true }).filter({ hasText: /发送|分享/ });
    if (await send.count() !== 1) return { status: "failed", note: "\u672A\u627E\u5230\u5206\u4EAB\u53D1\u9001\u6309\u94AE" };
    await send.click();
    return { status: "success" };
  }
}
export {
  AccountUnavailable,
  DouyinBrowser,
  DraftPresent,
  FriendUnavailable,
  LoginRequired,
  SendSkipped,
  SendUnconfirmed,
  browserPath,
  groupSignature,
  latest,
  matchesGroupTarget,
  possibleOutgoing,
  quoteKey,
  receipt,
  replyText
};
