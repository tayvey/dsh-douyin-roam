import { existsSync } from "node:fs";
import { mkdir, rm } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright-core";
import { imSnapshot, messageTime, webProfile } from "./im.js";
import { digest, Notice, profileId } from "./state.js";
function peerId(link) {
  let uid = "";
  try {
    const url = new URL(link.trim());
    if (url.origin === "https://www.douyin.com") uid = url.pathname.match(/^\/user\/([^/]+)\/?$/)?.[1] ?? "";
  } catch {
  }
  if (!profileId.safeParse(uid).success)
    throw new Notice("\u8BF7\u7C98\u8D34\u597D\u53CB\u7684\u7F51\u9875\u7248\u4E3B\u9875\u5730\u5740\uFF0C\u4F8B\u5982 https://www.douyin.com/user/\u2026");
  return uid;
}
function browserPath() {
  const candidates = [
    process.env.DSH_ROAM_BROWSER,
    ...[process.env["ProgramFiles(x86)"], process.env.ProgramFiles, process.env.LOCALAPPDATA].filter((p) => Boolean(p)).flatMap((p) => [
      join(p, "Microsoft/Edge/Application/msedge.exe"),
      join(p, "Google/Chrome/Application/chrome.exe")
    ]),
    "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/usr/bin/microsoft-edge",
    "/usr/bin/google-chrome",
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
    chromium.executablePath()
  ];
  const path = candidates.find((p) => !!p && existsSync(p));
  if (!path)
    throw new Notice("\u6CA1\u6709\u627E\u5230 Edge \u6216 Chrome\u3002\u8BF7\u5B89\u88C5\u6D4F\u89C8\u5668\uFF0C\u6216\u8BBE\u7F6E DSH_ROAM_BROWSER \u4E3A\u5176\u53EF\u6267\u884C\u6587\u4EF6\u8DEF\u5F84\u3002");
  return path;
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
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const latest = (messages) => messages.at(-1)?.id ?? "empty";
async function blocked(p) {
  if (new URL(p.url()).origin !== base || verifyText.test(await p.title())) return true;
  return await p.locator('iframe[src*="captcha"], #captcha_container, [id*="captcha-verify"]').filter({ visible: true }).first().isVisible() || await p.getByText(verifyText).filter({ visible: true }).first().isVisible();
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
      const avatarMatch = (el) => peer2.avatar.length > 10 && Array.from(el?.querySelectorAll("img") ?? []).some(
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
  return { ...data, rows: data.rows.map(({ stamp, ...row }) => ({ ...row, time: messageTime(stamp) })) };
}
async function snapshot(p, peer, owner, catchUp = false) {
  const result = await imSnapshot(p, peer, owner, catchUp) ?? await renderedSnapshot(p, peer, catchUp);
  if (!result || !result.rows.length && !result.empty)
    throw new Notice("\u65E0\u6CD5\u53EF\u9760\u786E\u8BA4\u5355\u804A\u5BF9\u8C61\u6216\u6D88\u606F\u5217\u8868\uFF0C\u5DF2\u6682\u505C\u3002\u8BF7\u6253\u5F00\u6D4F\u89C8\u5668\u6838\u5BF9\u9875\u9762\u3002");
  const messages = result.rows.map((r, i) => {
    const key = r.raw || JSON.stringify(result.rows.slice(Math.max(0, i - 3), i + 1).map((m) => [m.side, m.text, m.time]));
    return { id: digest(peer.id, key, r.side, r.text), side: r.side, text: r.text, time: r.time };
  });
  return { messages, draft: result.draft };
}
class DouyinBrowser {
  constructor(root = join(process.env.DSH_HOME?.trim() || join(homedir(), ".dsh"), "data", "douyin-roam")) {
    this.root = root;
  }
  root;
  context;
  home;
  chats = /* @__PURE__ */ new Map();
  owner;
  selfData = /* @__PURE__ */ new WeakMap();
  authAt = 0;
  probeAt = 0;
  alive() {
    return !!this.context && !!this.context.pages().length;
  }
  async open(directory, manual) {
    await this.close();
    const executablePath = browserPath();
    const path = join(this.root, directory);
    await mkdir(path, { recursive: true, mode: 448 });
    try {
      const ctx = await chromium.launchPersistentContext(path, {
        executablePath,
        headless: !manual,
        acceptDownloads: false,
        viewport: { width: 1320, height: 840 },
        args: ["--mute-audio", "--disable-notifications", "--no-first-run", "--disable-session-crashed-bubble"],
        ignoreDefaultArgs: manual ? ["--mute-audio"] : [],
        timeout: 2e4
      });
      this.context = ctx;
      ctx.setDefaultTimeout(4500);
      ctx.setDefaultNavigationTimeout(2e4);
      ctx.on("close", () => {
        if (this.context === ctx) this.context = void 0;
      });
      const page = ctx.pages()[0] ?? await ctx.newPage();
      for (const extra of ctx.pages().slice(1)) await extra.close();
      this.home = page;
      this.probeAt = 0;
      this.authAt = 0;
      if (!manual) this.selfData.set(page, webProfile(page));
      await page.goto(base + "/user/self", { waitUntil: "domcontentloaded" });
    } catch {
      await this.close();
      throw new Notice("\u6D4F\u89C8\u5668\u542F\u52A8\u6216\u52A0\u8F7D\u5931\u8D25\uFF0C\u8BF7\u68C0\u67E5\u7F51\u7EDC\u548C\u6D4F\u89C8\u5668\uFF0C\u786E\u8BA4\u4E13\u7528\u76EE\u5F55\u672A\u88AB\u5360\u7528\u3002");
    }
  }
  async close() {
    const ctx = this.context;
    this.context = void 0;
    this.selfData = /* @__PURE__ */ new WeakMap();
    this.owner = void 0;
    this.chats.clear();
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
  async checkPage(p) {
    if (await blocked(p)) return { kind: "verify" };
    const step = await loginStep(p.mainFrame());
    if (step) return step;
    const dom = await profile(p);
    const response = this.selfData.get(p);
    const api = dom.self && !this.owner ? await Promise.race([response, wait(500).then(() => void 0)]) : await response;
    if (api && this.owner && this.owner !== api.uid) throw new Notice("\u8D26\u53F7\u8EAB\u4EFD\u53D8\u5316\uFF0C\u8BF7\u91CD\u65B0\u8FDE\u63A5\u3002");
    if (api && await blocked(p)) return { kind: "verify" };
    if (api?.number && dom.self && dom.number && dom.number !== api.number) return { kind: "unconfirmed" };
    const self = api?.number ? api : dom;
    if ((api?.number || dom.self && new URL(p.url()).pathname.startsWith("/user/")) && self.number) {
      this.owner = api?.uid;
      this.authAt = Date.now();
      this.probeAt = 0;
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
    if (!p || p.isClosed()) throw new Notice("\u6D4F\u89C8\u5668\u5DF2\u5173\u95ED\uFF0C\u8BF7\u91CD\u65B0\u8FDE\u63A5\u3002");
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
    if (await blocked(p)) throw new Notice("\u6296\u97F3\u8981\u6C42\u5B89\u5168\u9A8C\u8BC1\uFF0C\u8BF7\u6253\u5F00\u6D4F\u89C8\u5668\u63A5\u7BA1\u3002");
    if (new URL(p.url()).pathname.split("/")[2] !== id) throw new Notice("\u597D\u53CB\u4E3B\u9875\u53D1\u751F\u8DF3\u8F6C\uFF0C\u8BF7\u6838\u5BF9\u8D26\u53F7\u3002");
    if (api) {
      if (!api.mutual || api.uid === this.owner)
        throw new Notice("\u672A\u80FD\u4ECE\u597D\u53CB\u4E3B\u9875\u786E\u8BA4\u4E92\u76F8\u5173\u6CE8\uFF0C\u8BF7\u6838\u5BF9\u8D26\u53F7\u3001\u597D\u53CB\u5173\u7CFB\u548C\u9875\u9762\u3002");
      return { uid: api.uid, name: api.name, id, mutual: true, self: false, avatar: "", number: "" };
    }
    const data = await profile(p);
    if (!data.mutual || !data.name || data.self)
      throw new Notice("\u672A\u80FD\u4ECE\u597D\u53CB\u4E3B\u9875\u786E\u8BA4\u4E92\u76F8\u5173\u6CE8\uFF0C\u8BF7\u6838\u5BF9\u8D26\u53F7\u3001\u597D\u53CB\u5173\u7CFB\u548C\u9875\u9762\u3002");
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
  async release(id) {
    for (const [uid, chat] of this.chats)
      if (!id || id === uid) {
        this.chats.delete(uid);
        await chat.page.close().catch(() => {
        });
      }
  }
  async chat(id) {
    const existing = this.chats.get(id);
    if (existing) {
      if (existing.page.isClosed() || await blocked(existing.page))
        throw new Notice("\u4F1A\u8BDD\u65AD\u5F00\u6216\u9700\u8981\u9A8C\u8BC1\uFF0C\u8BF7\u91CD\u65B0\u767B\u5F55\u3002");
      if (Date.now() - existing.opened > 18e4) {
        existing.peer = await this.temporary((p2) => this.verified(p2, id));
        existing.opened = Date.now();
      }
      return existing;
    }
    if (!this.context) throw new Notice("\u8BF7\u5148\u8FDE\u63A5\u6D4F\u89C8\u5668\u3002");
    const p = await this.context.newPage();
    let page = p;
    try {
      const peer = await this.verified(p, id);
      const action = p.getByText(/^私信$/).filter({ visible: true });
      await action.first().waitFor({ timeout: 5e3 }).catch(() => {
      });
      if (await action.count() !== 1) throw new Notice("\u672A\u627E\u5230\u552F\u4E00\u7684\u79C1\u4FE1\u5165\u53E3\uFF0C\u5DF2\u6682\u505C\u3002");
      const popup = p.waitForEvent("popup", { timeout: 1800 }).catch(() => null);
      await action.click();
      page = await popup ?? p;
      if (page !== p) await p.close();
      await page.locator(editor).filter({ visible: true }).first().waitFor({ timeout: 9e3 });
      if (await blocked(page)) throw new Notice("\u9700\u8981\u9A8C\u8BC1\u540E\u624D\u80FD\u67E5\u770B\u79C1\u4FE1\u3002");
      if (peer.uid)
        await page.locator("[data-message-server-id]").filter({ visible: true }).first().waitFor({ timeout: 5e3 }).catch(() => {
        });
      else await wait(700);
      const chat = { page, peer, opened: Date.now() };
      this.chats.set(id, chat);
      return chat;
    } catch (e) {
      await page.close().catch(() => {
      });
      throw e;
    }
  }
  async read(id, catchUp = false) {
    const { page, peer } = await this.chat(id);
    const v = await snapshot(page, peer, this.owner, catchUp);
    if (v.draft) throw new Notice("\u68C0\u6D4B\u5230\u672A\u53D1\u9001\u7684\u8F93\u5165\u5185\u5BB9\uFF0C\u5DF2\u6682\u505C\u4EE5\u4FBF\u672C\u4EBA\u5904\u7406\u3002");
    return v.messages;
  }
  async send(id, account, expected, text, valid) {
    const who = await this.identity(true);
    if (who.kind === "login") return false;
    if (who.kind !== "ready" || who.id !== account) throw new Notice("\u8D26\u53F7\u8EAB\u4EFD\u53D8\u5316\uFF0C\u505C\u6B62\u53D1\u9001\u3002");
    const peer = await this.temporary((p) => this.verified(p, id));
    const { page } = await this.chat(id);
    const before = await snapshot(page, peer, this.owner);
    if (!valid() || latest(before.messages) !== expected || before.draft) return false;
    const input = page.locator(editor).filter({ visible: true });
    if (await input.count() !== 1) return false;
    await input.fill(text);
    const check = await snapshot(page, peer, this.owner);
    if (!valid() || latest(check.messages) !== expected || check.draft !== text) {
      if (check.draft === text) await input.fill("");
      return false;
    }
    const send = page.locator(sendButton).filter({ visible: true });
    const count = await send.count();
    const session = await this.hasSession();
    const final = await snapshot(page, peer, this.owner);
    if (!session || !valid() || latest(final.messages) !== expected || final.draft !== text) {
      if (final.draft === text) await input.fill("");
      return false;
    }
    if (count === 1) await send.click({ timeout: 1500 });
    else if (count === 0) await input.press("Enter", { timeout: 1500 });
    else throw new Notice("\u53D1\u9001\u6309\u94AE\u4E0D\u552F\u4E00\uFF0C\u8BF7\u4EBA\u5DE5\u6838\u5BF9\u3002");
    for (let i = 0; i < 8; i++) {
      await wait(350);
      const after = await snapshot(page, peer, this.owner);
      const last = after.messages.at(-1);
      if (!after.draft && last?.side === "out" && last.text === text && last.id !== expected) return last.id;
    }
    throw new Notice("\u672A\u786E\u8BA4\u53D1\u9001\u7ED3\u679C\u3002");
  }
}
export {
  DouyinBrowser,
  browserPath,
  latest,
  peerId
};
