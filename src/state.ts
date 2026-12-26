import { createHash, randomUUID } from 'node:crypto'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { z } from 'zod'
import { defaults, maxAiNameLength, maxPersonaLength } from './shared.js'

const id = z.string().max(512)
export function dataRoot() {
  return join(process.env.DSH_HOME?.trim() || join(homedir(), '.dsh'), 'data', 'douyin-roam')
}
const bounded = (max: number, min = 0) => z.number().int().min(min).max(max)
export const browserChoice = z.union([
  z.strictObject({ mode: z.enum(['auto', 'edge', 'chrome']) }),
  z.strictObject({ mode: z.literal('custom'), path: z.string().trim().min(1).max(4096) }),
])
export const modelSelection = z.strictObject({ workspace: id, provider: id, model: id, effort: id })
export const personaText = z.string().trim().min(1).max(maxPersonaLength)
export const aiName = z
  .string()
  .trim()
  .max(maxAiNameLength)
  .regex(/^[^\p{Cc}\u2028-\u202e]*$/u)
const settingsFields = modelSelection.extend({
  role: z.enum(['owner', 'assistant']).default(defaults.role),
  aiName: aiName.optional(),
  markFirstReply: z.boolean().default(defaults.markFirstReply),
  persona: personaText,
  merge: bounded(12),
  takeover: bounded(1440, 1),
  logMaxMb: bounded(100000, 1).default(defaults.logMaxMb),
  feedWindows: z.array(z.strictObject({
    from: z.string().regex(/^$|^(?:[01]\d|2[0-3]):[0-5]\d$/),
    to: z.string().regex(/^$|^(?:[01]\d|2[0-3]):[0-5]\d$/),
  })).max(12).optional(),
  feedFrom: z.string().regex(/^$|^(?:[01]\d|2[0-3]):[0-5]\d$/).optional(),
  feedTo: z.string().regex(/^$|^(?:[01]\d|2[0-3]):[0-5]\d$/).optional(),
  feedMaxVideos: bounded(100000).default(defaults.feedMaxVideos),
  feedDedupDays: bounded(3650, 1).default(defaults.feedDedupDays),
  feedLike: z.boolean().default(defaults.feedLike),
  feedFavorite: z.boolean().default(defaults.feedFavorite),
  feedComment: z.boolean().default(defaults.feedComment),
  // Accepted only to migrate alpha.20's global sharing toggle into per-contact permissions.
  feedShare: z.boolean().optional(),
  // Accept retired fields from saved profiles and older settings panels.
  history: z.union([z.boolean(), bounded(40)]).optional(),
  quietFrom: z.string().optional(),
  quietTo: z.string().optional(),
  hourly: z.number().optional(),
  daily: z.number().optional(),
})
const scheduledTask = z.strictObject({
  id,
  account: id,
  conversation: id,
  source: id,
  at: z.number().positive(),
  text: z.string().trim().min(1).max(300),
  status: z.enum(['scheduled', 'sending', 'sent', 'uncertain', 'cancelled', 'failed']),
  createdAt: z.number().nonnegative(),
  retryAt: z.number().nonnegative().optional(),
  attemptAt: z.number().nonnegative().optional(),
  anchor: id.optional(),
  note: z.string().max(240).optional(),
})
const feedRecent = z.strictObject({
  id,
  at: z.number().nonnegative(),
  summary: z.string().max(100),
  actions: z.array(
    z.strictObject({
      action: z.enum(['like', 'favorite', 'comment', 'share']),
      status: z.enum(['success', 'skipped', 'failed']),
      target: id.optional(),
      note: z.string().max(240).optional(),
    }),
  ).max(40),
  status: z.enum(['processed', 'failed']),
})
const feedState = z.strictObject({
  seen: z.array(z.strictObject({ id, at: z.number().nonnegative() })).default([]),
  recent: z.array(feedRecent).default([]),
  window: id.optional(),
  sessionStartedAt: z.number().nonnegative().optional(),
  sessionCount: bounded(100000).default(0),
  pausedWindow: id.optional(),
  lastError: z.string().max(240).optional(),
})

function migrateSettings<T extends z.infer<typeof settingsFields>>({
  quietFrom,
  quietTo,
  hourly,
  daily,
  feedFrom,
  feedTo,
  feedShare: _feedShare,
  ...s
}: T) {
  const feedWindows =
    s.feedWindows ??
    (feedFrom || feedTo ? [{ from: feedFrom ?? '', to: feedTo ?? '' }] : [])
  const migrated = { ...s, feedWindows }
  // Recognize the old template, including profiles that only changed its name.
  // Don't infer a new name from free-form text or override a deliberately blank field.
  if (migrated.aiName === undefined) {
    const match = /^你叫([^，。\n]+)，/.exec(migrated.persona)
    if (match && migrated.persona.slice(match[0].length) === defaults.persona) {
      const name = aiName.safeParse(match[1])
      if (name.success) return { ...migrated, aiName: name.data, persona: defaults.persona }
    }
  }
  return { ...migrated, aiName: migrated.aiName ?? '' }
}
export const settings = settingsFields.transform(({ history: _history, ...current }) =>
  migrateSettings(current),
)
export const profileId = z.string().regex(/^[A-Za-z0-9_-]{5,200}$/)
export const groupId = z.string().regex(/^group:[1-9]\d{0,19}$/)
const friend = z.strictObject({
  id: profileId,
  name: id,
  enabled: z.boolean(),
  until: z.number().nonnegative(),
  shareEnabled: z.boolean().default(false),
})
const stats = z.object({
  day: id,
  received: z.number(),
  sent: z.number(),
  calls: z.number(),
  tokens: z.number(),
})
const statsBucket = z.object({
  at: z.number().int().nonnegative(),
  received: z.number().nonnegative(),
  sent: z.number().nonnegative(),
  calls: z.number().nonnegative(),
  tokens: z.number().nonnegative(),
})
const feedStatsBucket = z.strictObject({
  at: z.number().int().nonnegative(),
  videos: z.number().nonnegative().default(0),
  likes: z.number().nonnegative().default(0),
  favorites: z.number().nonnegative().default(0),
  comments: z.number().nonnegative().default(0),
  shares: z.number().nonnegative().default(0),
  failures: z.number().nonnegative().default(0),
})
export const schema = z
  .object({
    directory: z.uuid(),
    memoryId: z.uuid().optional(),
    browser: browserChoice.default({ mode: 'auto' }),
    account: id,
    accountName: id,
    revision: z.number(),
    settings: settingsFields
      .safeExtend({
        mode: z.enum(['off', 'draft', 'auto']).optional(),
        restore: z.boolean().optional(),
      })
      .transform(migrateSettings),
    positions: z
      .record(
        id,
        z.object({
          last: id,
          at: z.number().nonnegative(),
          // Only hashes. A pre-submit interruption can be reconstructed from the verified chat.
          catchUp: z.boolean().optional(),
          unanswered: z.array(id).optional(),
          recentMedia: z.record(id, z.number().nonnegative()).optional(),
          sequence: z
            .string()
            .regex(/^\d{1,20}$/)
            .optional(),
        }),
      )
      .default({}),
    friends: z.array(friend),
    groups: z
      .array(
        friend.extend({
          id: groupId,
          members: z.number().int().positive().optional(),
          muted: z.array(id).optional(),
        }),
      )
      .default([]),
    seen: z.array(id),
    // Older versions only recorded a hash of the triggering message. New entries
    // can also identify an exact late receipt without storing the outgoing text.
    pending: z.record(
      id,
      z.union([
        id,
        z.object({
          anchor: id,
          reply: id,
          at: z.number().nonnegative(),
          prefixed: z.boolean(),
          mentions: z.array(id).max(5).optional(),
        }),
      ]),
    ),
    scheduled: z.array(scheduledTask).default([]),
    feed: feedState.default({ seen: [], recent: [], sessionCount: 0 }),
    disclosed: z.array(id).default([]),
    stats,
    statsBuckets: z.array(statsBucket).optional(),
    feedStatsBuckets: z.array(feedStatsBucket).default([]),
    statsBucketsVersion: z.number().int().nonnegative().optional(),
    roaming: z.boolean().optional(),
    autoReply: z.boolean().optional(),
    resume: z.boolean().optional(),
  })
  .transform(
    ({
      settings: { mode, restore, history, ...settings },
      resume,
      roaming,
      autoReply,
      statsBuckets,
      statsBucketsVersion,
      feedStatsBuckets,
      ...state
    }) => {
      // Start from the current message when upgrading a profile that skipped memory.
      // Keep the database, but don't backfill the interval the user excluded.
      if (history === false || history === 0) state.positions = {}
      // Older profiles cannot distinguish an idle browser from an explicit stop.
      const legacyRunning = resume === true && restore === true
      const permitted = !!state.account && (mode === undefined || mode === 'auto')
      const now = Date.now()
      const migratedStats =
        !statsBuckets &&
        state.stats.day === day(now) &&
        (state.stats.received || state.stats.sent || state.stats.calls || state.stats.tokens)
          ? [
              {
                at: Math.floor(now / (5 * 60000)) * (5 * 60000),
                received: state.stats.received,
                sent: state.stats.sent,
                calls: state.stats.calls,
                tokens: state.stats.tokens,
              },
            ]
          : []
      return {
        ...state,
        statsBuckets: statsBuckets ?? migratedStats,
        feedStatsBuckets,
        statsBucketsVersion: statsBucketsVersion ?? 0,
        // Older profiles already have a unique directory ID. Keep it when logout rotates the browser directory.
        memoryId: state.memoryId ?? state.directory,
        settings,
        roaming: !!state.account && (roaming ?? (permitted && legacyRunning)),
        autoReply: permitted && (autoReply ?? legacyRunning),
      }
    },
  )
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
    memoryId: randomUUID(),
    browser: { mode: 'auto' },
    account: '',
    accountName: '',
    revision: 0,
    settings: { ...defaults },
    positions: {},
    friends: [],
    groups: [],
    seen: [],
    pending: {},
    scheduled: [],
    feed: { seen: [], recent: [], sessionCount: 0 },
    disclosed: [],
    stats: freshStats(Date.now()),
    statsBuckets: [],
    feedStatsBuckets: [],
    statsBucketsVersion: 1,
    roaming: false,
    autoReply: false,
  }
}
export function digest(...parts: string[]) {
  return createHash('sha256').update(JSON.stringify(parts)).digest('hex')
}
export class Notice extends Error {}
export const reason = (e: unknown) => (e instanceof Notice ? e.message : '操作未完成，请检查设置和连接后重试。')
