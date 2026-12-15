import { createHash, randomUUID } from "node:crypto";
import { z } from "zod";
import { defaults } from "./shared.js";
const id = z.string().max(512);
const bounded = (max, min = 0) => z.number().int().min(min).max(max);
const time = z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$|^$/);
const settings = z.strictObject({
  workspace: id,
  provider: id,
  model: id,
  effort: id,
  role: z.enum(["owner", "assistant"]).default(defaults.role),
  markFirstReply: z.boolean().default(defaults.markFirstReply),
  persona: z.string().trim().min(1).max(2e3),
  history: bounded(40),
  merge: bounded(12),
  quietFrom: time,
  quietTo: time,
  hourly: bounded(100, 1),
  daily: bounded(500, 1),
  takeover: bounded(1440, 1),
  restore: z.boolean()
}).refine((v) => Boolean(v.quietFrom) === Boolean(v.quietTo) && (!v.quietFrom || v.quietFrom !== v.quietTo));
const profileId = z.string().regex(/^[A-Za-z0-9_-]{5,200}$/);
const friend = z.strictObject({
  id: profileId,
  name: id,
  enabled: z.boolean(),
  until: z.number().nonnegative()
});
const stats = z.object({
  day: id,
  received: z.number(),
  sent: z.number(),
  calls: z.number(),
  tokens: z.number()
});
const schema = z.object({
  directory: z.uuid(),
  account: id,
  accountName: id,
  revision: z.number(),
  settings: settings.safeExtend({ mode: z.enum(["off", "draft", "auto"]).optional() }),
  positions: z.record(id, z.object({ last: id, at: z.number().nonnegative() })).default({}),
  friends: z.array(friend),
  seen: z.array(id),
  pending: z.record(id, id),
  disclosed: z.array(id).default([]),
  hourly: z.record(id, z.array(z.number())),
  stats,
  resume: z.boolean()
}).transform(({ settings: { mode, ...settings2 }, ...state }) => ({
  ...state,
  settings: settings2,
  // Legacy draft sessions were never authorized to send automatically.
  resume: state.resume && (mode === void 0 || mode === "auto")
}));
function day(now) {
  const d = new Date(now);
  return [d.getFullYear(), d.getMonth() + 1, d.getDate()].join("-");
}
function freshStats(now) {
  return { day: day(now), received: 0, sent: 0, calls: 0, tokens: 0 };
}
function initial() {
  return {
    directory: randomUUID(),
    account: "",
    accountName: "",
    revision: 0,
    settings: { ...defaults },
    positions: {},
    friends: [],
    seen: [],
    pending: {},
    disclosed: [],
    hourly: {},
    stats: freshStats(Date.now()),
    resume: false
  };
}
function digest(...parts) {
  return createHash("sha256").update(JSON.stringify(parts)).digest("hex");
}
function quiet(s, now) {
  const d = new Date(now);
  const t = [d.getHours(), d.getMinutes()].map((v) => String(v).padStart(2, "0")).join(":");
  return s.quietFrom < s.quietTo ? t >= s.quietFrom && t < s.quietTo : !!s.quietFrom && (t >= s.quietFrom || t < s.quietTo);
}
class Notice extends Error {
}
const reason = (e) => e instanceof Notice ? e.message : "\u64CD\u4F5C\u672A\u5B8C\u6210\uFF0C\u8BF7\u68C0\u67E5\u8BBE\u7F6E\u548C\u8FDE\u63A5\u540E\u91CD\u8BD5\u3002";
export {
  Notice,
  day,
  digest,
  freshStats,
  initial,
  profileId,
  quiet,
  reason,
  schema,
  settings
};
