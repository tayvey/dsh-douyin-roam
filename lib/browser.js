import { existsSync } from "node:fs";
import { mkdir, rm } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright-core";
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
const editor = '[class*="chatMain"] [contenteditable="true"], [class*="inputArea"] [contenteditable="true"], [data-e2e="chat-input"], .public-DraftEditor-content[contenteditable="true"], .ProseMirror[contenteditable="true"]';
const verifyText = /验证码中间页|完成安全验证|请完成.{0,6}验证|拖动.{0,8}滑块|环境存在风险/;
const smsText = /^(?:短信验证|手机(?:号|短信)?验证|验证(?:绑定)?手机(?:号)?|短信验证码验证)$|请(?:使用|通过|完成|进行)?(?:绑定)?(?:手机(?:号|短信)?|短信)验证(?!码)|请验证(?:绑定的?)?手机号|验证码已发送|已(?:向|给).{1,30}发送.{0,6}验证码|请输入.{0,10}收到的.{0,4}验证码/;
const challengeText = /^(?:安全验证|身份验证|身份核验|验证身份|选择验证方式|账号验证)$|请选择验证方式|为保障.{0,12}安全.{0,16}验证/;
const confirmText = /扫码成功|已扫码|请在.{0,12}(?:手机|抖音|App).{0,10}确认(?:登录)?$/i;
const loginButton = '[data-e2e="top-login-button"],button:text-is("\u767B\u5F55"), [role="button"]:text-is("\u767B\u5F55")';
const qrImage = '[class*="qrcode" i] canvas, [class*="qrcode" i] img, [class*="qr-code" i] img, img[alt*="\u4E8C\u7EF4\u7801"]';
const userInfo = '[data-e2e="user-info"], [data-e2e="user-detail"], [class*="userInfo"]';
const sendButton = 'button:text-is("\u53D1\u9001"), [role="button"]:text-is("\u53D1\u9001"), [class*="sendButton"]:text-is("\u53D1\u9001"), [data-e2e="chat-send"]';
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const latest = (messages) => messages.at(-1)?.id ?? "empty";
async function blocked(p) {
  if (new URL(p.url()).origin !== base || verifyText.test(await p.title())) return true;
  return await p.locator('iframe[src*="captcha"], #captcha_container, [id*="captcha-verify"]').filter({ visible: true }).first().isVisible() || await p.getByText(verifyText).filter({ visible: true }).first().isVisible();
}
async function loginStep(frame, afterQR) {
  const shows = (text) => frame.getByText(text).filter({ visible: true }).first().isVisible();
  const title = await frame.title();
  if (smsText.test(title) || await shows(smsText)) return { kind: "verify", method: "sms" };
  if (afterQR) {
    const has = (selector) => frame.locator(selector).filter({ visible: true }).first().isVisible();
    if (await has('input[autocomplete="one-time-code"],input[placeholder*="\u9A8C\u8BC1\u7801"]') && !await has('input[placeholder*="\u624B\u673A\u53F7"],input[autocomplete="tel"]') && await shows(/重新发送|重新获取|秒后重发|发送短信|获取验证码|发送验证码/))
      return { kind: "verify", method: "sms" };
  }
  if (challengeText.test(title) || verifyText.test(title) || await shows(challengeText) || await shows(verifyText))
    return { kind: "verify" };
  for (const child of frame.childFrames()) {
    const el = await child.frameElement().catch(() => null);
    if (!el) continue;
    try {
      if (!await el.isVisible()) continue;
      const step = await loginStep(child, afterQR);
      if (step) return step;
    } catch (error) {
      if (!child.isDetached()) throw error;
    } finally {
      await el.dispose();
    }
  }
  if (await shows(confirmText)) return { kind: "confirm", mobile: true };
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
async function snapshot(p, peer) {
  const result = await p.evaluate(
    ({ peer: peer2, editor: editor2, base: base2 }) => {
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
      }).slice(-60);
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
        const time = Number(el.dataset.timestamp || 0);
        return { raw, side, text, time: time > 0 ? time < 1e12 ? time * 1e3 : time : void 0 };
      });
      return {
        rows,
        empty: !!pick(root, '[data-e2e="empty-chat"],[class*="emptyChat"]'),
        draft: (box.innerText || box.getAttribute("value") || "").trim()
      };
    },
    { peer, editor, base }
  );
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
  authAt = 0;
  prompted = false;
  hadQR = false;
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
      this.prompted = false;
      this.hadQR = false;
      this.probeAt = 0;
      this.authAt = 0;
      await page.goto(base + "/user/self", { waitUntil: "domcontentloaded" });
    } catch {
      await this.close();
      throw new Notice("\u6D4F\u89C8\u5668\u542F\u52A8\u6216\u52A0\u8F7D\u5931\u8D25\uFF0C\u8BF7\u68C0\u67E5\u7F51\u7EDC\u548C\u6D4F\u89C8\u5668\uFF0C\u786E\u8BA4\u4E13\u7528\u76EE\u5F55\u672A\u88AB\u5360\u7528\u3002");
    }
  }
  async close() {
    const ctx = this.context;
    this.context = void 0;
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
    await p.goto(base + (probePath ?? "/user/self"), { waitUntil: "domcontentloaded" });
    await p.locator(userInfo + ",h1" + (probePath ? ", " + qrImage : "")).filter({ visible: true }).first().waitFor({ timeout: 5e3 }).catch(() => {
    });
  }
  async checkPage(p, manual = false) {
    const step = await loginStep(p.mainFrame(), manual || this.hadQR);
    if (step && (manual || step.kind === "verify")) return step;
    if (await blocked(p)) return { kind: "verify" };
    const self = await profile(p);
    if (self.self && self.number && new URL(p.url()).pathname.startsWith("/user/")) {
      this.authAt = Date.now();
      this.hadQR = false;
      this.probeAt = 0;
      return {
        kind: "ready",
        id: digest(self.number),
        label: (self.name || "\u6296\u97F3\u53F7") + " \xB7 \u5C3E\u53F7 " + self.number.slice(-4)
      };
    }
    return step;
  }
  // Never navigate, click or capture the window where the user is entering a code.
  // A signed-in header on the feed is only a cue to recheck /user/self in the background.
  async loginComplete() {
    let signedIn = false;
    try {
      for (const page of this.context?.pages() ?? []) {
        const visible = (selector) => page.locator(selector).filter({ visible: true }).first().isVisible();
        if (await visible('input[autocomplete="one-time-code"], input[placeholder*="\u9A8C\u8BC1\u7801"]')) return false;
        const result = await this.checkPage(page, true);
        if (result?.kind === "verify" || result?.kind === "confirm") return false;
        if (result?.kind === "ready") signedIn = true;
        else {
          if (await visible(loginButton + ", " + qrImage)) return false;
          if (await visible(
            '[data-e2e="top-avatar"] img, img[data-e2e="top-avatar"], a[href^="/user/self"] img, button:text-is("\u9000\u51FA\u767B\u5F55")'
          ))
            signedIn = true;
        }
      }
    } catch {
      return false;
    }
    return signedIn;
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
    if (refresh || Date.now() - this.authAt > 18e4 && this.authAt !== 0) {
      this.probeAt = 0;
      await this.visitSelf(p);
    }
    if (this.hadQR) {
      for (const popup of p.context().pages()) {
        if (popup === p || await popup.opener() !== p) continue;
        const step = await loginStep(popup.mainFrame(), true).catch((error) => {
          if (!popup.isClosed()) throw error;
        });
        if (step?.kind === "verify") return step;
      }
    }
    const result = await this.checkPage(p);
    if (result?.kind !== "ready") this.authAt = 0;
    if (result) {
      if (result.kind === "confirm") {
        this.hadQR = true;
        return await this.probeLogin() ?? result;
      }
      return result;
    }
    if (this.hadQR) {
      const check = await this.probeLogin(await accountPath(p));
      if (check) return check;
    }
    const panel = p.getByText("\u626B\u7801\u767B\u5F55", { exact: true }).filter({ visible: true }).locator("xpath=ancestor::*[.//img or .//canvas][1]");
    const qr = panel.locator("img,canvas").or(p.locator(qrImage));
    for (const image of (await qr.all()).slice(0, 10)) {
      const rect = await image.boundingBox();
      if (rect && rect.width > 110 && Math.abs(rect.width - rect.height) < 12 && rect.width < 410 && await image.evaluate(
        (el) => !(el instanceof HTMLImageElement) || el.complete && el.naturalWidth > 100
      )) {
        const png = await image.screenshot({ type: "png", timeout: 1800 }).catch(() => null);
        if (png) {
          this.hadQR = true;
          if (!this.probeAt) this.probeAt = Date.now() + 6e3;
          return { kind: "login", qr: "data:image/png;base64," + png.toString("base64") };
        }
      }
    }
    if (this.hadQR) return { kind: "confirm", mobile: false };
    const login = p.locator(loginButton).filter({ visible: true }).first();
    if (await login.isVisible()) {
      if (!this.prompted) {
        this.prompted = true;
        await login.click({ timeout: 1500 }).catch(() => {
        });
      }
      return { kind: "login" };
    }
    if (await p.getByText("\u626B\u7801\u767B\u5F55", { exact: true }).filter({ visible: true }).first().isVisible())
      return { kind: "login" };
    const path = await accountPath(p);
    return await this.probeLogin(path, !!path || refresh) ?? { kind: "unconfirmed" };
  }
  async verified(p, id) {
    profileId.parse(id);
    await p.goto(base + "/user/" + id, { waitUntil: "domcontentloaded" });
    await p.getByText(/^(互相关注|相互关注|互关)$/).first().waitFor({ timeout: 6e3 }).catch(() => {
    });
    if (await blocked(p)) throw new Notice("\u6296\u97F3\u8981\u6C42\u5B89\u5168\u9A8C\u8BC1\uFF0C\u8BF7\u6253\u5F00\u6D4F\u89C8\u5668\u63A5\u7BA1\u3002");
    const data = await profile(p);
    if (new URL(p.url()).pathname.split("/")[2] !== id || !data.mutual || !data.name || data.self)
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
      if (await action.count() !== 1) throw new Notice("\u672A\u627E\u5230\u552F\u4E00\u7684\u79C1\u4FE1\u5165\u53E3\uFF0C\u5DF2\u6682\u505C\u3002");
      const popup = p.waitForEvent("popup", { timeout: 1800 }).catch(() => null);
      await action.click();
      page = await popup ?? p;
      if (page !== p) await p.close();
      await page.locator(editor).filter({ visible: true }).first().waitFor({ timeout: 9e3 });
      if (await blocked(page)) throw new Notice("\u9700\u8981\u9A8C\u8BC1\u540E\u624D\u80FD\u67E5\u770B\u79C1\u4FE1\u3002");
      await wait(700);
      const chat = { page, peer, opened: Date.now() };
      this.chats.set(id, chat);
      return chat;
    } catch (e) {
      await page.close().catch(() => {
      });
      throw e;
    }
  }
  async read(id) {
    const { page, peer } = await this.chat(id);
    const v = await snapshot(page, peer);
    if (v.draft) throw new Notice("\u68C0\u6D4B\u5230\u672A\u53D1\u9001\u7684\u8F93\u5165\u5185\u5BB9\uFF0C\u5DF2\u6682\u505C\u4EE5\u4FBF\u672C\u4EBA\u5904\u7406\u3002");
    return v.messages;
  }
  async send(id, account, expected, text, valid) {
    const who = await this.identity(true);
    if (who.kind !== "ready" || who.id !== account) throw new Notice("\u8D26\u53F7\u8EAB\u4EFD\u53D8\u5316\uFF0C\u505C\u6B62\u53D1\u9001\u3002");
    const peer = await this.temporary((p) => this.verified(p, id));
    const { page } = await this.chat(id);
    const before = await snapshot(page, peer);
    if (!valid() || latest(before.messages) !== expected || before.draft) return false;
    const input = page.locator(editor).filter({ visible: true });
    if (await input.count() !== 1) return false;
    await input.fill(text);
    const check = await snapshot(page, peer);
    if (!valid() || latest(check.messages) !== expected || check.draft !== text) {
      if (check.draft === text) await input.fill("");
      return false;
    }
    const send = page.locator(sendButton).filter({ visible: true });
    const count = await send.count();
    const final = await snapshot(page, peer);
    if (!valid() || latest(final.messages) !== expected || final.draft !== text) {
      if (final.draft === text) await input.fill("");
      return false;
    }
    if (count === 1) await send.click({ timeout: 1500 });
    else if (count === 0) await input.press("Enter", { timeout: 1500 });
    else throw new Notice("\u53D1\u9001\u6309\u94AE\u4E0D\u552F\u4E00\uFF0C\u8BF7\u4EBA\u5DE5\u6838\u5BF9\u3002");
    for (let i = 0; i < 8; i++) {
      await wait(350);
      const after = await snapshot(page, peer);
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
