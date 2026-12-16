import { z } from "zod";
import { Notice, profileId } from "./state.js";
const origin = "https://www.douyin.com";
const path = "/aweme/v1/web/user/following/list/";
const listPage = z.object({
  status_code: z.literal(0),
  has_more: z.boolean(),
  followings: z.array(z.unknown())
});
const row = z.object({
  sec_uid: profileId,
  nickname: z.string().trim().min(1),
  follow_status: z.number().int(),
  follower_status: z.number().int()
});
async function readMutuals(page, self, valid) {
  const ownPage = () => {
    const url = new URL(page.url());
    const pathname = url.pathname.replace(/\/$/, "");
    return url.origin === origin && (pathname === "/user/self" || !!self && pathname === "/user/" + self);
  };
  if (!ownPage()) throw new Notice("\u672A\u80FD\u786E\u8BA4\u672C\u4EBA\u7684\u6296\u97F3\u4E3B\u9875\uFF0C\u8BF7\u91CD\u65B0\u8FDE\u63A5\u3002");
  const entry = page.locator('[data-e2e="user-info"] [data-e2e="user-info-follow"]').filter({ visible: true });
  await entry.first().waitFor({ timeout: 3500 }).catch(() => {
  });
  if (await entry.count() !== 1 || !(await entry.innerText()).includes("\u5173\u6CE8"))
    throw new Notice("\u627E\u4E0D\u5230\u672C\u4EBA\u7684\u5173\u6CE8\u5217\u8868\uFF0C\u8BF7\u7A0D\u540E\u91CD\u8BD5\u3002");
  const container = page.locator('[data-e2e="user-fans-container"]').filter({ visible: true });
  const pending = [];
  const receive = async (res) => {
    const target = new URL(res.url());
    if (target.origin !== origin || target.pathname !== path || res.request().serviceWorker() || res.frame() !== page.mainFrame())
      return;
    const result = { done: false };
    pending.push(result);
    try {
      if (res.ok()) result.data = listPage.safeParse(await res.json()).data;
    } catch {
    } finally {
      result.done = true;
    }
  };
  const friends = /* @__PURE__ */ new Map();
  let partial = false;
  let loaded = false;
  let more = true;
  const deadline = Date.now() + 25e3;
  page.on("response", receive);
  try {
    if (!valid() || !ownPage()) throw new Notice("\u8D26\u53F7\u6216\u8FD0\u884C\u72B6\u6001\u5DF2\u53D8\u5316\uFF0C\u8BF7\u91CD\u65B0\u8BFB\u53D6\u3002");
    await entry.click();
    let idle = Date.now() + 6e3;
    while (valid() && Date.now() < Math.min(deadline, idle)) {
      if (!ownPage()) throw new Notice("\u6296\u97F3\u4E3B\u9875\u53D1\u751F\u8DF3\u8F6C\uFF0C\u8BF7\u91CD\u65B0\u6838\u5BF9\u8D26\u53F7\u3002");
      if (pending[0]?.done) {
        const data = pending.shift()?.data;
        if (!data) break;
        loaded = true;
        for (const item of data.followings) {
          const user = row.safeParse(item).data;
          if (!user) {
            partial = true;
            continue;
          }
          if (user.sec_uid === self) continue;
          if (user.follow_status === 2 && user.follower_status === 1)
            friends.set(user.sec_uid, user.nickname.slice(0, 80));
          else friends.delete(user.sec_uid);
        }
        more = data.has_more;
        if (!more) break;
        idle = Date.now() + 5e3;
      }
      if (loaded && !pending.length && await container.count() === 1)
        await container.evaluate((el) => {
          el.scrollTop = el.scrollHeight;
        });
      await page.waitForTimeout(150);
    }
  } finally {
    page.off("response", receive);
  }
  if (!valid() || !ownPage()) throw new Notice("\u8D26\u53F7\u6216\u8FD0\u884C\u72B6\u6001\u5DF2\u53D8\u5316\uFF0C\u8BF7\u91CD\u65B0\u8BFB\u53D6\u3002");
  if (!loaded) throw new Notice("\u672A\u80FD\u8BFB\u53D6\u5173\u6CE8\u5217\u8868\uFF0C\u8BF7\u7A0D\u540E\u91CD\u8BD5\u3002");
  return { items: Array.from(friends, ([id, name]) => ({ id, name })), partial: partial || more };
}
export {
  readMutuals
};
