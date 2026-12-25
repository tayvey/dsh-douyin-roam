import { z } from "zod";
import { DouyinBrowser } from "./browser.js";
import { DshModels } from "./model.js";
import { RunLogStore } from "./runlog.js";
import { maxAiNameLength, maxFriendSelection, maxRequirementsLength, name, route } from "./shared.js";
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
  day
} from "./state.js";
import { Roam } from "./engine.js";
const inject = ["connection", "storageDomain", "llm", "workspaceRegistry"];
const action = z.union([
  z.strictObject({
    op: z.enum(["catalog", "connect", "manual", "start", "pause", "stop", "prepareUpdate", "logout"])
  }),
  z.strictObject({ op: z.literal("forgetAll"), revision: z.number().int().nonnegative() }),
  z.strictObject({ op: z.literal("statistics"), range: z.enum(["24h", "3d", "7d"]) }),
  z.strictObject({ op: z.literal("openLogs") }),
  z.strictObject({ op: z.literal("stopFeed") }),
  z.strictObject({ op: z.literal("clearFeedMemory"), revision: z.number().int().nonnegative() }),
  z.strictObject({
    op: z.literal("contactPermission"),
    id: z.union([profileId, groupId]),
    permission: z.enum(["reply", "share"]),
    enabled: z.boolean(),
    revision: z.number().int().nonnegative()
  }),
  z.strictObject({ op: z.literal("efforts"), provider: z.string().max(512), model: z.string().max(512) }),
  z.strictObject({ op: z.literal("configure"), settings, revision: z.number().int().nonnegative() }),
  z.strictObject({ op: z.literal("setBrowser"), browser: browserChoice, previous: browserChoice }),
  z.strictObject({ op: z.literal("trial"), settings, input: z.string().trim().min(1).max(1500) }),
  modelSelection.extend({
    op: z.literal("writePersona"),
    requirements: z.string().trim().min(1).max(maxRequirementsLength),
    current: personaText.optional()
  }),
  z.strictObject({ op: z.literal("groups"), revision: z.number().int().nonnegative() }),
  z.strictObject({
    op: z.literal("addGroups"),
    ids: z.array(groupId).min(1).max(maxFriendSelection),
    revision: z.number().int().nonnegative()
  }),
  z.strictObject({
    op: z.literal("group"),
    id: groupId,
    action: z.enum(["resume", "forget", "remove"]),
    revision: z.number().int().nonnegative()
  }),
  z.strictObject({ op: z.literal("mutuals"), revision: z.number().int().nonnegative() }),
  z.strictObject({
    op: z.literal("addFriends"),
    ids: z.array(profileId).min(1).max(maxFriendSelection),
    revision: z.number().int().nonnegative()
  }),
  z.strictObject({
    op: z.literal("friend"),
    id: profileId,
    action: z.enum(["resume", "remove", "resolve", "resolveResume"])
  }),
  z.strictObject({
    op: z.literal("friend"),
    id: profileId,
    action: z.literal("forget"),
    revision: z.number().int().nonnegative()
  })
]);
function controller(engine, models) {
  return async (request) => {
    const json = (data, status = 200) => Response.json(data, { status, headers: { "Cache-Control": "no-store" } });
    if (request.method === "GET") return json(engine.view());
    if (request.method !== "POST" || request.headers.get("content-type")?.split(";")[0]?.trim() !== "application/json")
      return json({ error: "\u65E0\u6548\u7684\u8BF7\u6C42\u683C\u5F0F\u3002" }, 415);
    try {
      const body = await request.text();
      if (body.length > 12e3) throw new Notice("\u8BF7\u6C42\u8FC7\u957F\u3002");
      const input = JSON.parse(body);
      const parsed = action.safeParse(input);
      if (!parsed.success && input?.op === "setBrowser")
        throw new Notice("\u8BF7\u9009\u62E9\u6D4F\u89C8\u5668\uFF0C\u4F7F\u7528\u81EA\u5B9A\u4E49\u8DEF\u5F84\u65F6\u8BF7\u586B\u5199\u5B8C\u6574\u7684\u53EF\u6267\u884C\u6587\u4EF6\u8DEF\u5F84\u3002");
      if (!parsed.success && input?.op === "writePersona")
        throw new Notice(`\u8BF7\u68C0\u67E5\u6A21\u578B\u8BBE\u7F6E\uFF0C\u5E76\u586B\u5199 1 \u5230 ${maxRequirementsLength} \u5B57\u7684\u6027\u683C\u8981\u6C42\u3002`);
      if (!parsed.success && input?.settings?.aiName !== void 0 && !aiName.safeParse(input.settings.aiName).success)
        throw new Notice(`AI \u7684\u540D\u5B57\u8BF7\u4F7F\u7528\u5355\u884C\u6587\u672C\uFF0C\u6700\u591A ${maxAiNameLength} \u4E2A\u5B57\u7B26\u3002`);
      if (!parsed.success) throw new Notice("\u8BF7\u68C0\u67E5\u586B\u5199\u5185\u5BB9\u540E\u91CD\u8BD5\u3002");
      const a = parsed.data;
      if ((a.op === "forgetAll" || a.op === "clearFeedMemory" || a.op === "contactPermission" || a.op === "friend" && a.action === "forget") && a.revision !== engine.view().revision)
        throw new Notice("\u8D26\u53F7\u6216\u8BBE\u7F6E\u5DF2\u53D8\u5316\uFF0C\u8BF7\u91CD\u65B0\u786E\u8BA4\u8981\u6E05\u7A7A\u7684\u8BB0\u5FC6\u3002");
      switch (a.op) {
        case "statistics":
          return json(engine.statistics(a.range));
        case "openLogs":
          return json(await engine.openLogs());
        case "stopFeed":
          await engine.stopFeed();
          break;
        case "clearFeedMemory":
          await engine.clearFeedMemory();
          break;
        case "contactPermission":
          await engine.contactPermission(a.id, a.permission, a.enabled, a.revision);
          break;
        case "catalog":
          return json(await models.catalog());
        case "efforts":
          return json(await models.efforts(a.provider, a.model));
        case "trial":
          return json(await engine.trialReply(a.settings, a.input));
        case "writePersona":
          return json({ persona: await engine.writePersona(a) });
        case "configure":
          await engine.configure(a.settings, a.revision);
          break;
        case "setBrowser":
          await engine.configureBrowser(a.browser, a.previous);
          break;
        case "groups":
          return json(await engine.groups(a.revision));
        case "addGroups":
          await engine.addGroups(a.ids, a.revision);
          break;
        case "group":
          if (a.revision !== engine.view().revision) throw new Notice("\u8D26\u53F7\u6216\u8BBE\u7F6E\u5DF2\u53D8\u5316\uFF0C\u8BF7\u91CD\u65B0\u9009\u62E9\u7FA4\u804A\u3002");
          await engine.friend(a.id, a.action);
          break;
        case "mutuals":
          return json(await engine.mutuals(a.revision));
        case "addFriends":
          await engine.addFriends(a.ids, a.revision);
          break;
        case "friend":
          await engine.friend(a.id, a.action);
          break;
        case "forgetAll":
          await engine.forgetAll();
          break;
        default:
          await engine.control(a.op);
      }
      return json(engine.view());
    } catch (e) {
      return json({ error: reason(e) }, 400);
    }
  };
}
async function apply(ctx) {
  const domain = await ctx.storageDomain.open({
    name: "douyin_roam",
    version: 1,
    global: { schema, initial: initial() },
    tables: {}
  });
  const models = new DshModels(ctx);
  const state = structuredClone(domain.global.get());
  const runLog = new RunLogStore(
    state.settings.logMaxMb,
    (error) => ctx.logger.warn("\u6296\u97F3\u6F2B\u6E38\u8FD0\u884C\u8BB0\u5F55\u5199\u5165\u5931\u8D25 " + String(error))
  );
  try {
    await runLog.setMaxMb(state.settings.logMaxMb);
  } catch (error) {
    ctx.logger.warn("\u6296\u97F3\u6F2B\u6E38\u8FD0\u884C\u8BB0\u5F55\u4E0A\u9650\u8BBE\u7F6E\u5931\u8D25 " + String(error));
  }
  if (state.statsBucketsVersion < 1) {
    try {
      const now = Date.now();
      const currentDay = day(now);
      const recovered = (await runLog.recoverStats()).filter((bucket) => day(bucket.at) !== currentDay);
      if (state.stats.day === currentDay) {
        recovered.push({
          at: Math.floor(now / (5 * 60 * 1e3)) * (5 * 60 * 1e3),
          received: state.stats.received,
          sent: state.stats.sent,
          calls: state.stats.calls,
          tokens: state.stats.tokens
        });
      }
      state.statsBuckets = recovered.sort((a, b) => a.at - b.at);
      state.statsBucketsVersion = 1;
      await domain.global.set(state);
      ctx.logger.info("\u5DF2\u6839\u636E\u8FD0\u884C\u65E5\u5FD7\u6062\u590D\u6700\u8FD1 7 \u5929\u7684\u7EDF\u8BA1\u6570\u636E");
    } catch (error) {
      ctx.logger.warn("\u6296\u97F3\u6F2B\u6E38\u7EDF\u8BA1\u6062\u590D\u5931\u8D25 " + String(error));
    }
  }
  const engine = new Roam(
    state,
    (s) => domain.global.set(s),
    new DouyinBrowser(),
    models,
    Date.now,
    void 0,
    runLog
  );
  let closed = false, timer;
  const poll = async () => {
    if (closed) return;
    try {
      await engine.tick();
    } catch {
      ctx.logger.warn("\u6296\u97F3\u6F2B\u6E38\u8F6E\u8BE2\u5931\u8D25");
    }
    if (!closed) timer = setTimeout(poll, 2e3);
  };
  ctx.effect(
    () => async () => {
      closed = true;
      clearTimeout(timer);
      try {
        await engine.dispose();
      } finally {
        await domain.close();
      }
    },
    "douyin-roam: browser and state"
  );
  ctx.connection.fetch.register({
    path: route,
    methods: ["GET", "POST"],
    requestBody: "buffered",
    fetch: controller(engine, models)
  });
  void engine.boot().catch(() => ctx.logger.warn("\u6296\u97F3\u6F2B\u6E38\u672A\u80FD\u6062\u590D\uFF0C\u8BF7\u5728\u8BBE\u7F6E\u4E2D\u91CD\u65B0\u8FDE\u63A5\u3002")).finally(poll);
}
export {
  apply,
  controller,
  inject,
  name
};
