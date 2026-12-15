import { createHash, randomUUID } from 'node:crypto'
import { z } from 'zod'
import { defaults, type Settings } from './shared.js'

const id = z.string().max(512)
const bounded = (max: number, min = 0) => z.number().int().min(min).max(max)
const time = z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$|^$/)
export const settings = z
  .strictObject({
    workspace: id,
    provider: id,
    model: id,
    effort: id,
    role: z.enum(['owner', 'assistant']).default(defaults.role),
    markFirstReply: z.boolean().default(defaults.markFirstReply),
    persona: z.string().trim().min(1).max(2000),
    history: bounded(40),
    merge: bounded(12),
    quietFrom: time,
    quietTo: time,
    hourly: bounded(100, 1),
    daily: bounded(500, 1),
    takeover: bounded(1440, 1),
    restore: z.boolean(),
  })
  .refine((v) => Boolean(v.quietFrom) === Boolean(v.quietTo) && (!v.quietFrom || v.quietFrom !== v.quietTo))
export const profileId = z.string().regex(/^[A-Za-z0-9_-]{5,200}$/)
const friend = z.strictObject({
  id: profileId,
  name: id,
  enabled: z.boolean(),
  until: z.number().nonnegative(),
})
const stats = z.object({
  day: id,
  received: z.number(),
  sent: z.number(),
  calls: z.number(),
  tokens: z.number(),
})
export const schema = z
  .object({
    directory: z.uuid(),
    account: id,
    accountName: id,
    revision: z.number(),
    settings: settings.safeExtend({ mode: z.enum(['off', 'draft', 'auto']).optional() }),
    positions: z.record(id, z.object({ last: id, at: z.number().nonnegative() })).default({}),
    friends: z.array(friend),
    seen: z.array(id),
    pending: z.record(id, id),
    disclosed: z.array(id).default([]),
    hourly: z.record(id, z.array(z.number())),
    stats,
    resume: z.boolean(),
  })
  .transform(({ settings: { mode, ...settings }, ...state }) => ({
    ...state,
    settings,
    // Legacy draft sessions were never authorized to send automatically.
    resume: state.resume && (mode === undefined || mode === 'auto'),
  }))
export type State = z.infer<typeof schema>
export function day(now: number) {
  const d = new Date(now)
  return [d.getFullYear(), d.getMonth() + 1, d.getDate()].join('-')
}
export function freshStats(now: number) {
  return { day: day(now), received: 0, sent: 0, calls: 0, tokens: 0 }
}
export function initial(): State {
  return {
    directory: randomUUID(),
    account: '',
    accountName: '',
    revision: 0,
    settings: { ...defaults },
    positions: {},
    friends: [],
    seen: [],
    pending: {},
    disclosed: [],
    hourly: {},
    stats: freshStats(Date.now()),
    resume: false,
  }
}
export function digest(...parts: string[]) {
  return createHash('sha256').update(JSON.stringify(parts)).digest('hex')
}
export function quiet(s: Settings, now: number) {
  const d = new Date(now)
  const t = [d.getHours(), d.getMinutes()].map((v) => String(v).padStart(2, '0')).join(':')
  return s.quietFrom < s.quietTo
    ? t >= s.quietFrom && t < s.quietTo
    : !!s.quietFrom && (t >= s.quietFrom || t < s.quietTo)
}
export class Notice extends Error {}
export const reason = (e: unknown) => (e instanceof Notice ? e.message : '操作未完成，请检查设置和连接后重试。')
