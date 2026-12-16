import { Notice } from "./state.js";
class MediaFailure extends Notice {
}
class MediaChanged extends Notice {
  constructor() {
    super("\u65E0\u6CD5\u590D\u6838\u539F\u5355\u804A\u6216\u5A92\u4F53\u6D88\u606F\uFF0C\u5DF2\u53D6\u6D88\u672C\u8F6E\u56DE\u590D\u3002");
  }
}
const mediaLabels = {
  image: "\u56FE\u7247",
  video: "\u89C6\u9891",
  share: "\u5206\u4EAB\u7684\u89C6\u9891",
  file: "\u5A92\u4F53\u6587\u4EF6",
  audio: "\u8BED\u97F3"
};
function describeMedia(part) {
  if (part.kind === "video") return "\u89C6\u9891\u6309\u65F6\u95F4\u987A\u5E8F\u62BD\u53D6\u7684 " + part.frames.length + " \u5E27\uFF0C\u65E0\u97F3\u9891";
  return {
    image: "\u56FE\u7247",
    cover: "\u89C6\u9891\u65E0\u6CD5\u64AD\u653E\uFF0C\u4EC5\u6709\u5C01\u9762",
    audio: "\u8BED\u97F3\u6216\u97F3\u9891\uFF0C\u542C\u4E0D\u5230\u5185\u5BB9",
    file: "\u5A92\u4F53\u6587\u4EF6\uFF0C\u65E0\u6CD5\u9884\u89C8\uFF0C\u53EF\u8BF7\u5BF9\u65B9\u76F4\u63A5\u53D1\u56FE\u7247\u6216\u89C6\u9891",
    unseenImage: "\u56FE\u7247\uFF0C\u770B\u4E0D\u5230\u5185\u5BB9",
    unseenVideo: "\u89C6\u9891\uFF0C\u770B\u4E0D\u5230\u753B\u9762\u4E5F\u542C\u4E0D\u5230\u58F0\u97F3",
    unplayable: "\u89C6\u9891\u6253\u4E0D\u5F00\uFF0C\u6CA1\u6709\u753B\u9762\u6216\u58F0\u97F3"
  }[part.kind];
}
function withoutFrames(part) {
  if (part.kind === "cover") return { kind: "unplayable", frames: [] };
  if (part.kind === "image") return { kind: "unseenImage", frames: [] };
  if (part.kind === "video") return { kind: "unseenVideo", frames: [] };
  return part;
}
function unavailable(part) {
  return part.kind !== "image" && part.kind !== "video";
}
function mediaFeedback(parts) {
  const kinds = new Set(parts.filter(unavailable).map((p) => p.kind));
  if (kinds.size > 1) return "\u6709\u4E9B\u5185\u5BB9\u6211\u8FD9\u8FB9\u6253\u4E0D\u5F00\uFF0C\u80FD\u6253\u5B57\u8DDF\u6211\u8BF4\u8BF4\u5417\uFF1F";
  if (kinds.has("audio")) return "\u8FD9\u6761\u8BED\u97F3\u6211\u8FD9\u8FB9\u542C\u4E0D\u4E86\uFF0C\u80FD\u6253\u5B57\u8DDF\u6211\u8BF4\u4E0B\u5417\uFF1F";
  if (kinds.has("file")) return "\u8FD9\u4E2A\u6587\u4EF6\u6211\u8FD9\u8FB9\u6253\u4E0D\u5F00\uFF0C\u80FD\u76F4\u63A5\u53D1\u56FE\u7247\u6216\u89C6\u9891\u5417\uFF1F";
  if (kinds.has("unseenImage")) return "\u56FE\u6211\u8FD9\u8FB9\u770B\u4E0D\u5230\uFF0C\u91CC\u9762\u662F\u4EC0\u4E48\u5440\uFF1F";
  if (kinds.has("cover")) return "\u6211\u8FD9\u8FB9\u53EA\u80FD\u770B\u5230\u5C01\u9762\uFF0C\u89C6\u9891\u64AD\u4E0D\u51FA\u6765\uFF0C\u80FD\u518D\u53D1\u4E00\u6B21\u5417\uFF1F";
  if (kinds.has("unplayable")) return "\u8FD9\u4E2A\u89C6\u9891\u6211\u8FD9\u8FB9\u64AD\u4E0D\u4E86\uFF0C\u80FD\u518D\u53D1\u4E00\u6B21\u5417\uFF1F";
  return "\u6211\u8FD9\u8FB9\u770B\u4E0D\u4E86\u89C6\u9891\uFF0C\u8BB2\u4E86\u4EC0\u4E48\u5440\uFF1F";
}
async function pixels(element, options) {
  const video = element instanceof HTMLVideoElement ? element : void 0;
  const image = element instanceof HTMLImageElement ? element : void 0;
  const source = video ?? image;
  if (!source || location.origin !== "https://www.douyin.com") return [];
  const bound = () => {
    if (!source.isConnected) return false;
    if (options.item) {
      const url = new URL(location.href);
      return (url.pathname === "/video/" + options.item || url.searchParams.get("modal_id") === options.item) && source.closest("[data-e2e-vid]")?.getAttribute("data-e2e-vid") === options.item;
    }
    if (options.client)
      return source.closest("[data-preview-id]")?.getAttribute("data-preview-id") === options.client;
    return !!image;
  };
  const render = (raster = source) => {
    if (!bound()) return;
    const w = video?.videoWidth ?? image.naturalWidth;
    const h = video?.videoHeight ?? image.naturalHeight;
    if (!w || !h || w * h > 4e7) return;
    const ratio = Math.min(1, (video ? 768 : 1280) / Math.max(w, h));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(w * ratio));
    canvas.height = Math.max(1, Math.round(h * ratio));
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.fillStyle = "white";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(raster, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL("image/jpeg", 0.86).split(",")[1];
  };
  const frames = [];
  if (video && bound()) {
    video.muted = true;
    video.pause();
    const duration = video.duration;
    if (!Number.isFinite(duration) || duration <= 0) return [];
    const src = video.currentSrc;
    for (const fraction of [0.12, 0.5, 0.88]) {
      const target = duration * fraction;
      if (!bound() || video.currentSrc !== src) return [];
      video.currentTime = target;
      const end = Date.now() + 1800;
      while ((video.seeking || video.readyState < 2) && Date.now() < end)
        await new Promise((done) => setTimeout(done, 60));
      if (video.seeking || video.readyState < 2 || Math.abs(video.currentTime - target) > 0.3) continue;
      if (video.currentSrc !== src || !bound()) return [];
      const frame = render();
      if (frame) frames.push(frame);
    }
  } else if (image && image.complete) {
    let frame;
    try {
      frame = render();
    } catch (error) {
      if (!(error instanceof DOMException) || error.name !== "SecurityError") return [];
      const url = new URL(image.currentSrc);
      if (url.protocol !== "https:" || !url.hostname.endsWith(".douyinpic.com") || url.port || url.username || url.password)
        return [];
      const poster = new Image();
      poster.crossOrigin = "anonymous";
      poster.referrerPolicy = "no-referrer";
      poster.src = url.href;
      const decoded = await Promise.race([
        poster.decode().then(
          () => true,
          () => false
        ),
        new Promise((done) => setTimeout(() => done(false), 2e3))
      ]);
      if (!decoded || !bound() || image.currentSrc !== url.href || image.naturalWidth !== poster.naturalWidth || image.naturalHeight !== poster.naturalHeight)
        return [];
      frame = render(poster);
    }
    if (frame) frames.push(frame);
  }
  return frames;
}
async function extract(target, options, signal) {
  const end = Date.now() + (options.item || options.client ? 9e3 : 2500);
  do {
    signal.throwIfAborted();
    const ready = await target.evaluateAll((els) => {
      const el = els[0];
      if (els.length === 1 && el instanceof HTMLVideoElement && el.error) return "failed";
      return els.length === 1 && (el instanceof HTMLVideoElement ? el.readyState >= 2 && !!el.videoWidth && Number.isFinite(el.duration) && el.duration > 0 && !el.seeking : el instanceof HTMLImageElement && el.complete && !!el.naturalWidth);
    });
    if (ready === "failed") return [];
    if (ready) {
      const encoded = await target.evaluate(pixels, options, { timeout: 6500 });
      signal.throwIfAborted();
      return encoded.map((v) => Buffer.from(v, "base64")).filter((b) => b.length > 0 && b.length <= 2e6);
    }
    await new Promise((resolve) => setTimeout(resolve, 160));
  } while (Date.now() < end);
  return [];
}
async function readVisual(page, ref, signal) {
  signal.throwIfAborted();
  if (!/^[1-9]\d{0,19}$/.test(ref.message) || new URL(page.url()).origin !== "https://www.douyin.com") return;
  const bubble = page.locator('.componentsRightPanelwrapper [data-message-server-id="' + ref.message + '"]');
  const row = ref.quoted ? bubble.locator(".MessageBoxRefContainerrefContainer") : bubble;
  if (await row.count() !== 1) return;
  if (ref.kind === "file" || ref.kind === "audio") return;
  if (ref.kind === "image") {
    const selector = ref.quoted ? ".MessageItemImagerefPreview img.MessageItemImagerefImage" : ".MessageItemImageImageBox img.commonMyImageimgReal";
    const frames2 = await extract(row.locator(selector), {}, signal);
    if (frames2.length) return { kind: "image", frames: frames2 };
    return;
  }
  let frames = [];
  if (ref.kind === "share" && /^\d{6,22}$/.test(ref.item)) {
    const player = await page.context().newPage();
    const close = () => void player.close().catch(() => {
    });
    signal.addEventListener("abort", close, { once: true });
    try {
      signal.throwIfAborted();
      await player.goto("https://www.douyin.com/video/" + ref.item, {
        waitUntil: "domcontentloaded",
        timeout: 12e3
      });
      frames = await extract(
        player.locator('[data-e2e-vid="' + ref.item + '"] video:visible'),
        { item: ref.item },
        signal
      );
    } catch {
      signal.throwIfAborted();
    } finally {
      signal.removeEventListener("abort", close);
      await player.close().catch(() => {
      });
    }
  } else if (ref.kind === "video" && ref.client) {
    const preview = page.locator(".commonFavoriteMediaPreviewpreview:visible");
    if (await preview.count()) return;
    let opened = false;
    try {
      signal.throwIfAborted();
      await row.locator(ref.quoted ? ".MessageItemVideorefPreview" : ".MessageItemVideovideoBox").click({ timeout: 2500 });
      opened = true;
      frames = await extract(preview.locator("video:visible"), { client: ref.client }, signal);
    } catch {
      signal.throwIfAborted();
    } finally {
      if (opened && await preview.count() === 1) {
        const close = preview.locator("button.commonFavoriteMediaPreviewclose");
        await close.click({ timeout: 1500 }).catch(() => {
        });
        await preview.waitFor({ state: "hidden", timeout: 1500 }).catch(() => {
        });
      }
    }
  }
  if (frames.length) return { kind: "video", frames };
  const poster = ref.quoted ? ref.kind === "share" ? ".MessageItemShareAwemerefPreview img.MessageItemShareAwemerefImage" : ".MessageItemVideorefPreview img.MessageItemVideorefImage" : ref.kind === "share" ? ".MessageItemShareAwemecontainer > img.commonMyImageimgReal" : ".MessageItemVideovideoBox img.MessageItemVideopostImage";
  const cover = await extract(row.locator(poster), {}, signal);
  if (cover.length) return { kind: "cover", frames: cover };
}
export {
  MediaChanged,
  MediaFailure,
  describeMedia,
  mediaFeedback,
  mediaLabels,
  readVisual,
  unavailable,
  withoutFrames
};
