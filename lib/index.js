import { z } from "zod";
import { DouyinBrowser } from "./browser.js";
import { DshModels } from "./model.js";
import { name, route } from "./shared.js";
import { initial, Notice, profileId, reason, schema, settings } from "./state.js";
import { Roam } from "./engine.js";
const inject = ["connection", "storageDomain", "llm", "workspaceRegistry"];
const action = z.union([
  z.strictObject({
    op: z.enum(["catalog", "connect", "manual", "start", "pause", "stop", "logout", "forgetAll"])
  }),
  z.strictObject({ op: z.literal("efforts"), provider: z.string().max(512), model: z.string().max(512) }),
  z.strictObject({ op: z.literal("configure"), settings, revision: z.number().int().nonnegative() }),
  z.strictObject({ op: z.literal("trial"), settings, input: z.string().trim().min(1).max(1500) }),
  z.strictObject({ op: z.literal("add"), link: z.string().max(2048) }),
  z.strictObject({
    op: z.literal("friend"),
    id: profileId,
    action: z.enum(["disable", "enable", "forget", "remove", "resolve"])
  }),
  z.strictObject({ op: z.literal("draft"), key: z.uuid(), text: z.string().trim().min(1).max(300).optional() })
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
      const parsed = action.safeParse(JSON.parse(body));
      if (!parsed.success) throw new Notice("\u8BF7\u68C0\u67E5\u586B\u5199\u5185\u5BB9\uFF0C\u9759\u9ED8\u65F6\u6BB5\u7684\u8D77\u6B62\u65F6\u95F4\u9700\u540C\u65F6\u586B\u5199\u4E14\u4E0D\u80FD\u76F8\u540C\u3002");
      const a = parsed.data;
      switch (a.op) {
        case "catalog":
          return json(await models.catalog());
        case "efforts":
          return json(await models.efforts(a.provider, a.model));
        case "trial":
          return json(await engine.trialReply(a.settings, a.input));
        case "configure":
          await engine.configure(a.settings, a.revision);
          break;
        case "add":
          await engine.add(a.link);
          break;
        case "friend":
          await engine.friend(a.id, a.action);
          break;
        case "forgetAll":
          engine.forgetAll();
          break;
        case "draft":
          await engine.draft(a.key, a.text);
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
  const engine = new Roam(
    structuredClone(domain.global.get()),
    (s) => domain.global.set(s),
    new DouyinBrowser(),
    models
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
