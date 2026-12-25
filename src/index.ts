import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-client-connection'
import type {} from '@deepseek-ai/dsh-storage-domain'
import { z } from 'zod'
import { DouyinBrowser } from './browser.js'
import { DshModels, type Models } from './model.js'
import { RunLogStore } from './runlog.js'
import { maxAiNameLength, maxFriendSelection, maxRequirementsLength, name, route } from './shared.js'
import {
  aiName,
  browserChoice,
  initial,
  groupId,
  modelSelection,
  Notice,
  personaText,
  profileId,
  reason,
  schema,
  settings,
  day,
} from './state.js'
import { Roam } from './engine.js'

export { name }
export const inject = ['connection', 'storageDomain', 'llm', 'workspaceRegistry']
const action = z.union([
  z.strictObject({
    op: z.enum(['catalog', 'connect', 'manual', 'start', 'pause', 'stop', 'prepareUpdate', 'logout']),
  }),
  z.strictObject({ op: z.literal('forgetAll'), revision: z.number().int().nonnegative() }),
  z.strictObject({ op: z.literal('statistics'), range: z.enum(['24h', '3d', '7d']) }),
  z.strictObject({ op: z.literal('openLogs') }),
  z.strictObject({ op: z.literal('stopFeed') }),
  z.strictObject({ op: z.literal('clearFeedMemory'), revision: z.number().int().nonnegative() }),
  z.strictObject({
    op: z.literal('contactPermission'),
    id: z.union([profileId, groupId]),
    permission: z.enum(['reply', 'share']),
    enabled: z.boolean(),
    revision: z.number().int().nonnegative(),
  }),
  z.strictObject({ op: z.literal('efforts'), provider: z.string().max(512), model: z.string().max(512) }),
  z.strictObject({ op: z.literal('configure'), settings, revision: z.number().int().nonnegative() }),
  z.strictObject({ op: z.literal('setBrowser'), browser: browserChoice, previous: browserChoice }),
  z.strictObject({ op: z.literal('trial'), settings, input: z.string().trim().min(1).max(1500) }),
  modelSelection.extend({
    op: z.literal('writePersona'),
    requirements: z.string().trim().min(1).max(maxRequirementsLength),
    current: personaText.optional(),
  }),
  z.strictObject({ op: z.literal('groups'), revision: z.number().int().nonnegative() }),
  z.strictObject({
    op: z.literal('addGroups'),
    ids: z.array(groupId).min(1).max(maxFriendSelection),
    revision: z.number().int().nonnegative(),
  }),
  z.strictObject({
    op: z.literal('group'),
    id: groupId,
    action: z.enum(['resume', 'forget', 'remove']),
    revision: z.number().int().nonnegative(),
  }),
  z.strictObject({ op: z.literal('mutuals'), revision: z.number().int().nonnegative() }),
  z.strictObject({
    op: z.literal('addFriends'),
    ids: z.array(profileId).min(1).max(maxFriendSelection),
    revision: z.number().int().nonnegative(),
  }),
  z.strictObject({
    op: z.literal('friend'),
    id: profileId,
    action: z.enum(['resume', 'remove', 'resolve', 'resolveResume']),
  }),
  z.strictObject({
    op: z.literal('friend'),
    id: profileId,
    action: z.literal('forget'),
    revision: z.number().int().nonnegative(),
  }),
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
      const input = JSON.parse(body)
      const parsed = action.safeParse(input)
      if (!parsed.success && input?.op === 'setBrowser')
        throw new Notice('请选择浏览器，使用自定义路径时请填写完整的可执行文件路径。')
      if (!parsed.success && input?.op === 'writePersona')
        throw new Notice(`请检查模型设置，并填写 1 到 ${maxRequirementsLength} 字的性格要求。`)
      if (
        !parsed.success &&
        input?.settings?.aiName !== undefined &&
        !aiName.safeParse(input.settings.aiName).success
      )
        throw new Notice(`AI 的名字请使用单行文本，最多 ${maxAiNameLength} 个字符。`)
      if (!parsed.success) throw new Notice('请检查填写内容后重试。')
      const a = parsed.data
      if (
        (a.op === 'forgetAll' || a.op === 'clearFeedMemory' || a.op === 'contactPermission' || (a.op === 'friend' && a.action === 'forget')) &&
        a.revision !== engine.view().revision
      )
        throw new Notice('账号或设置已变化，请重新确认要清空的记忆。')
      switch (a.op) {
        case 'statistics':
          return json(engine.statistics(a.range))
        case 'openLogs':
          return json(await engine.openLogs())
        case 'stopFeed':
          await engine.stopFeed()
          break
        case 'clearFeedMemory':
          await engine.clearFeedMemory()
          break
        case 'contactPermission':
          await engine.contactPermission(a.id, a.permission, a.enabled, a.revision)
          break
        case 'catalog':
          return json(await models.catalog())
        case 'efforts':
          return json(await models.efforts(a.provider, a.model))
        case 'trial':
          return json(await engine.trialReply(a.settings, a.input))
        case 'writePersona':
          return json({ persona: await engine.writePersona(a) })
        case 'configure':
          await engine.configure(a.settings, a.revision)
          break
        case 'setBrowser':
          await engine.configureBrowser(a.browser, a.previous)
          break
        case 'groups':
          return json(await engine.groups(a.revision))
        case 'addGroups':
          await engine.addGroups(a.ids, a.revision)
          break
        case 'group':
          if (a.revision !== engine.view().revision) throw new Notice('账号或设置已变化，请重新选择群聊。')
          await engine.friend(a.id, a.action)
          break
        case 'mutuals':
          return json(await engine.mutuals(a.revision))
        case 'addFriends':
          await engine.addFriends(a.ids, a.revision)
          break
        case 'friend':
          await engine.friend(a.id, a.action)
          break
        case 'forgetAll':
          await engine.forgetAll()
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
  const state = structuredClone(domain.global.get())
  const runLog = new RunLogStore(state.settings.logMaxMb, (error) =>
    ctx.logger.warn('抖音漫游运行记录写入失败 ' + String(error)),
  )
  try {
    await runLog.setMaxMb(state.settings.logMaxMb)
  } catch (error) {
    ctx.logger.warn('抖音漫游运行记录上限设置失败 ' + String(error))
  }
  if (state.statsBucketsVersion < 1) {
    try {
      const now = Date.now()
      const currentDay = day(now)
      const recovered = (await runLog.recoverStats()).filter((bucket) => day(bucket.at) !== currentDay)
      if (state.stats.day === currentDay) {
        recovered.push({
          at: Math.floor(now / (5 * 60 * 1000)) * (5 * 60 * 1000),
          received: state.stats.received,
          sent: state.stats.sent,
          calls: state.stats.calls,
          tokens: state.stats.tokens,
        })
      }
      state.statsBuckets = recovered.sort((a, b) => a.at - b.at)
      state.statsBucketsVersion = 1
      await domain.global.set(state)
      ctx.logger.info('已根据运行日志恢复最近 7 天的统计数据')
    } catch (error) {
      ctx.logger.warn('抖音漫游统计恢复失败 ' + String(error))
    }
  }
  const engine = new Roam(
    state,
    (s) => domain.global.set(s),
    new DouyinBrowser(),
    models,
    Date.now,
    undefined,
    runLog,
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
