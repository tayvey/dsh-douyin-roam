import type { Page, Response } from 'playwright-core'
import { z } from 'zod'
import type { MutualList } from './shared.js'
import { Notice, profileId } from './state.js'

const origin = 'https://www.douyin.com'
const path = '/aweme/v1/web/user/following/list/'
const listPage = z.object({
  status_code: z.literal(0),
  has_more: z.boolean(),
  followings: z.array(z.unknown()),
})
const row = z.object({
  sec_uid: profileId,
  nickname: z.string().trim().min(1),
  follow_status: z.number().int(),
  follower_status: z.number().int(),
})

// Each page comes from opening or scrolling the owner's own following list.
// Keep only display names and profile IDs. Never replay the request or its cursor.
export async function readMutuals(
  page: Page,
  self: string | undefined,
  valid: () => boolean,
): Promise<MutualList> {
  const ownPage = () => {
    const url = new URL(page.url())
    const pathname = url.pathname.replace(/\/$/, '')
    return url.origin === origin && (pathname === '/user/self' || (!!self && pathname === '/user/' + self))
  }
  if (!ownPage()) throw new Notice('未能确认本人的抖音主页，请重新连接。')
  const entry = page.locator('[data-e2e="user-info"] [data-e2e="user-info-follow"]').filter({ visible: true })
  await entry
    .first()
    .waitFor({ timeout: 3500 })
    .catch(() => {})
  if ((await entry.count()) !== 1 || !(await entry.innerText()).includes('关注'))
    throw new Notice('找不到本人的关注列表，请稍后重试。')
  const container = page.locator('[data-e2e="user-fans-container"]').filter({ visible: true })
  type Pending = { done: boolean; data?: z.infer<typeof listPage> }
  const pending: Pending[] = []
  const receive = async (res: Response) => {
    const target = new URL(res.url())
    if (
      target.origin !== origin ||
      target.pathname !== path ||
      res.request().serviceWorker() ||
      res.frame() !== page.mainFrame()
    )
      return
    const result: Pending = { done: false }
    pending.push(result)
    try {
      if (res.ok()) result.data = listPage.safeParse(await res.json()).data
    } catch {
      // A failed page is never treated as an empty list.
    } finally {
      result.done = true
    }
  }
  const friends = new Map<string, string>()
  let partial = false
  let loaded = false
  let more = true
  const deadline = Date.now() + 25000
  page.on('response', receive)
  try {
    if (!valid() || !ownPage()) throw new Notice('账号或运行状态已变化，请重新读取。')
    await entry.click()
    let idle = Date.now() + 6000
    while (valid() && Date.now() < Math.min(deadline, idle)) {
      if (!ownPage()) throw new Notice('抖音主页发生跳转，请重新核对账号。')
      if (pending[0]?.done) {
        const data = pending.shift()?.data
        if (!data) break
        loaded = true
        for (const item of data.followings) {
          const user = row.safeParse(item).data
          if (!user) {
            partial = true
            continue
          }
          if (user.sec_uid === self) continue
          if (user.follow_status === 2 && user.follower_status === 1)
            friends.set(user.sec_uid, user.nickname.slice(0, 80))
          else friends.delete(user.sec_uid)
        }
        more = data.has_more
        if (!more) break
        idle = Date.now() + 5000
      }
      if (loaded && !pending.length && (await container.count()) === 1)
        await container.evaluate((el) => {
          el.scrollTop = el.scrollHeight
        })
      await page.waitForTimeout(150)
    }
  } finally {
    page.off('response', receive)
  }
  if (!valid() || !ownPage()) throw new Notice('账号或运行状态已变化，请重新读取。')
  if (!loaded) throw new Notice('未能读取关注列表，请稍后重试。')
  return { items: Array.from(friends, ([id, name]) => ({ id, name })), partial: partial || more }
}
