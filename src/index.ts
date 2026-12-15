import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-client-connection'
import type {} from '@deepseek-ai/dsh-storage-domain'
import { z } from 'zod'
import { DouyinBrowser } from './browser.js'
import { DshModels, type Models } from './model.js'
import { name, route } from './shared.js'
import { initial, Notice, profileId, reason, schema, settings } from './state.js'
import { Roam } from './engine.js'

export { name }
export const inject = ['connection', 'storageDomain', 'llm', 'workspaceRegistry']
const action = z.union([
  z.strictObject({
    op: z.enum(['catalog', 'connect', 'manual', 'start', 'pause', 'stop', 'logout', 'forgetAll']),
  }),
  z.strictObject({ op: z.literal('efforts'), provider: z.string().max(512), model: z.string().max(512) }),
  z.strictObject({ op: z.literal('configure'), settings, revision: z.number().int().nonnegative() }),
  z.strictObject({ op: z.literal('trial'), settings, input: z.string().trim().min(1).max(1500) }),
  z.strictObject({ op: z.literal('add'), link: z.string().max(2048) }),
  z.strictObject({
    op: z.literal('friend'),
    id: profileId,
    action: z.enum(['disable', 'enable', 'forget', 'remove', 'resolve']),
  }),
  z.strictObject({ op: z.literal('draft'), key: z.uuid(), text: z.string().trim().min(1).max(300).optional() }),
])

export function controller(engine: Roam, models: Models) {
  return async (request: Request) => {
    const json = (data: unknown, status = 200) =>
      Response.json(data, { status, headers: { 'Cache-Control': 'no-store' } })
    if (request.method === 'GET') return json(engine.view())
    if (
      request.method !== 'POST' ||
      request.headers.get('content-type')?.split(';')[0]?.trim() !== 'application/json'
    )
      return json({ error: '无效的请求格式。' }, 415)
    try {
      const body = await request.text()
      if (body.length > 12000) throw new Notice('请求过长。')
      const parsed = action.safeParse(JSON.parse(body))
      if (!parsed.success) throw new Notice('请检查填写内容，静默时段的起止时间需同时填写且不能相同。')
      const a = parsed.data
      switch (a.op) {
        case 'catalog':
          return json(await models.catalog())
        case 'efforts':
          return json(await models.efforts(a.provider, a.model))
        case 'trial':
          return json(await engine.trialReply(a.settings, a.input))
        case 'configure':
          await engine.configure(a.settings, a.revision)
          break
        case 'add':
          await engine.add(a.link)
          break
        case 'friend':
          await engine.friend(a.id, a.action)
          break
        case 'forgetAll':
          engine.forgetAll()
          break
        case 'draft':
          await engine.draft(a.key, a.text)
          break
        default:
          await engine.control(a.op)
      }
      return json(engine.view())
    } catch (e) {
      return json({ error: reason(e) }, 400)
    }
  }
}

export async function apply(ctx: Context) {
  const domain = await ctx.storageDomain.open({
    name: 'douyin_roam',
    version: 1,
    global: { schema, initial: initial() },
    tables: {},
  })
  const models = new DshModels(ctx)
  const engine = new Roam(
    structuredClone(domain.global.get()),
    (s) => domain.global.set(s),
    new DouyinBrowser(),
    models,
  )
  let closed = false,
    timer: ReturnType<typeof setTimeout> | undefined
  const poll = async () => {
    if (closed) return
    try {
      await engine.tick()
    } catch {
      ctx.logger.warn('抖音漫游轮询失败')
    }
    if (!closed) timer = setTimeout(poll, 2000)
  }
  ctx.effect(
    () => async () => {
      closed = true
      clearTimeout(timer)
      try {
        await engine.dispose()
      } finally {
        await domain.close()
      }
    },
    'douyin-roam: browser and state',
  )
  ctx.connection.fetch.register({
    path: route,
    methods: ['GET', 'POST'],
    requestBody: 'buffered',
    fetch: controller(engine, models),
  })
  void engine
    .boot()
    .catch(() => ctx.logger.warn('抖音漫游未能恢复，请在设置中重新连接。'))
    .finally(poll)
}
