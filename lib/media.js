import { readClip } from "./video.js";
import { Notice } from "./state.js";
class MediaFailure extends Notice {
}
class MediaChanged extends Notice {
  constructor() {
    super("\u65E0\u6CD5\u590D\u6838\u539F\u5355\u804A\u6216\u5A92\u4F53\u6D88\u606F\uFF0C\u5DF2\u53D6\u6D88\u672C\u8F6E\u56DE\u590D\u3002");
  }
}
const mediaLabels = {
  sticker: "\u8868\u60C5",
  image: "\u56FE\u7247",
  video: "\u89C6\u9891",
  share: "\u5206\u4EAB\u7684\u89C6\u9891",
  file: "\u5A92\u4F53\u6587\u4EF6",
  audio: "\u8BED\u97F3"
};
function isClip(part) {
  return part.kind === "video" || part.kind === "cover" || part.kind === "unseenVideo" || part.kind === "unplayable";
}
function describeMedia(part, index = 0) {
  if (isClip(part)) {
    const info = part.video;
    const view = {
      video: "\u6309\u65F6\u95F4\u987A\u5E8F\u9644 " + part.frames.length + " \u5E27\uFF0C\u65E0\u97F3\u9891",
      cover: "\u89C6\u9891\u65E0\u6CD5\u64AD\u653E\uFF0C\u4EC5\u6709\u5C01\u9762",
      unseenVideo: "\u770B\u4E0D\u5230\u753B\u9762\u4E5F\u542C\u4E0D\u5230\u58F0\u97F3",
      unplayable: "\u89C6\u9891\u6253\u4E0D\u5F00\uFF0C\u6CA1\u6709\u753B\u9762\u6216\u58F0\u97F3"
    }[part.kind];
    return {
      \u5A92\u4F53\u5E8F\u53F7: index + 1,
      \u7C7B\u578B: (info.quoted ? "\u5F15\u7528\u7684" : "") + (info.source === "share" ? "\u5206\u4EAB\u4F5C\u54C1" : "\u76F4\u53D1\u89C6\u9891"),
      \u753B\u9762: view,
      \u65F6\u957F\u79D2: info.duration,
      \u5404\u5E27\u79D2\u6570: info.times,
      \u4F5C\u54C1\u6587\u6848: info.source === "share" ? info.caption : void 0,
      \u5B57\u5E55: info.subtitles,
      \u89C2\u4F17\u5F39\u5E55: info.source === "share" ? info.danmaku : void 0,
      \u89C2\u4F17\u8BC4\u8BBA: info.source === "share" ? info.comments : void 0
    };
  }
  if (part.kind === "sticker") {
    if (part.name) return "\u6296\u97F3\u8868\u60C5\u300C" + part.name + "\u300D";
    return part.frames.length ? "\u8868\u60C5\uFF0C\u9644\u56FE" : "\u8868\u60C5\uFF0C\u65E0\u540D\u79F0\u548C\u753B\u9762";
  }
  if (part.kind === "audio") {
    const label = part.quoted ? "\u5F15\u7528\u7684\u8BED\u97F3" : "\u8BED\u97F3";
    return part.transcript ? { \u7C7B\u578B: label, \u6296\u97F3\u8F6C\u6587\u5B57: part.transcript } : label + "\uFF0C\u6CA1\u6709\u8F6C\u5199\uFF0C\u542C\u4E0D\u5230\u5185\u5BB9";
  }
  return {
    image: "\u56FE\u7247",
    file: "\u5A92\u4F53\u6587\u4EF6\uFF0C\u65E0\u6CD5\u9884\u89C8\uFF0C\u53EF\u8BF7\u5BF9\u65B9\u76F4\u63A5\u53D1\u56FE\u7247\u6216\u89C6\u9891",
    unseenImage: "\u56FE\u7247\uFF0C\u770B\u4E0D\u5230\u5185\u5BB9"
  }[part.kind];
}
function withoutFrames(part) {
  if (part.kind === "sticker") return { ...part, frames: [] };
  if (isClip(part))
    return {
      ...part,
      kind: part.kind === "cover" ? "unplayable" : part.kind === "video" ? "unseenVideo" : part.kind,
      frames: [],
      video: { ...part.video, times: void 0 }
    };
  if (part.kind === "image") return { kind: "unseenImage", frames: [] };
  return part;
}
function unavailable(part) {
  return part.kind === "file" || part.kind === "unseenImage";
}
function mediaFeedback(parts) {
  if (parts.some((p) => isClip(p) || p.kind === "audio" || p.kind === "sticker")) return;
  const kinds = new Set(parts.filter(unavailable).map((p) => p.kind));
  if (kinds.size > 1) return "\u6709\u4E9B\u5185\u5BB9\u6211\u8FD9\u8FB9\u6253\u4E0D\u5F00\uFF0C\u80FD\u6253\u5B57\u8DDF\u6211\u8BF4\u8BF4\u5417\uFF1F";
  if (kinds.has("file")) return "\u8FD9\u4E2A\u6587\u4EF6\u6211\u8FD9\u8FB9\u6253\u4E0D\u5F00\uFF0C\u80FD\u76F4\u63A5\u53D1\u56FE\u7247\u6216\u89C6\u9891\u5417\uFF1F";
  if (!kinds.has("unseenImage")) return;
  return "\u56FE\u6211\u8FD9\u8FB9\u770B\u4E0D\u5230\uFF0C\u91CC\u9762\u662F\u4EC0\u4E48\u5440\uFF1F";
}
async function pixels(element, options) {
  const image = element instanceof HTMLImageElement ? element : void 0;
  const source = image;
  if (!source || location.origin !== "https://www.douyin.com") return [];
  const bound = () => {
    if (!source.isConnected) return false;
    if (options.sticker) {
      const { message, quoted } = options.sticker;
      const row = image?.closest("[data-message-server-id]");
      const card = image?.closest(".MessageBoxRefContainerrefContainer");
      if (!image || row?.dataset.messageServerId !== message || !!card !== !!quoted) return false;
      const node = card || row;
      const key = Object.keys(node).find((k) => k.startsWith("__reactFiber$"));
      if (!key) return false;
      const props = node[key]?.return?.memoizedProps;
      const m = quoted ? props?.refMessage : props?.message;
      if (m?.type !== 5 || m.serverId !== (quoted ?? message)) return false;
      try {
        const body = quoted && m.parsedContent || typeof m.content === "string" && m.content.length <= 65536 && JSON.parse(m.content);
        const urls = body?.url?.url_list;
        const url = new URL(image.currentSrc);
        return Array.isArray(urls) && urls.includes(image.currentSrc) && url.protocol === "https:" && url.hostname.endsWith(".douyinpic.com") && !url.username && !url.password && !url.port;
      } catch {
        return false;
      }
    }
    return true;
  };
  const render = (raster = source) => {
    if (!bound()) return;
    const w = source.naturalWidth;
    const h = source.naturalHeight;
    if (!w || !h || w * h > 4e7) return;
    const ratio = Math.min(1, 1280 / Math.max(w, h));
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
  if (image.complete) {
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
  const end = Date.now() + 2500;
  do {
    signal.throwIfAborted();
    const ready = await target.evaluateAll((els) => {
      const el = els[0];
      return els.length === 1 && el instanceof HTMLImageElement && el.complete && !!el.naturalWidth;
    });
    if (ready) {
      const encoded = await target.evaluate(pixels, options, { timeout: 6500 });
      signal.throwIfAborted();
      return encoded.map((v) => Buffer.from(v, "base64")).filter((b) => b.length > 0 && b.length <= 2e6);
    }
    await new Promise((resolve) => setTimeout(resolve, 160));
  } while (Date.now() < end);
  return [];
}
async function readVisual(page, ref, signal, vision = true) {
  signal.throwIfAborted();
  if (!/^[1-9]\d{0,19}$/.test(ref.message) || new URL(page.url()).origin !== "https://www.douyin.com") return;
  const bubble = page.locator('.componentsRightPanelwrapper [data-message-server-id="' + ref.message + '"]');
  const row = ref.quoted ? bubble.locator(".MessageBoxRefContainerrefContainer") : bubble;
  if (await row.count() !== 1) return;
  if (ref.kind === "file" || ref.kind === "audio") return;
  if (ref.kind === "sticker") {
    if (ref.name) return;
    const selector = ref.quoted ? ".MessageItemEmojirefPreview img.MessageItemEmojirefImage, .MessageItemEmojiemojiBox img.MessageItemEmojiimage" : ".MessageItemEmojiemojiBox img.MessageItemEmojiimage";
    const frames = await extract(row.locator(selector), { sticker: ref }, signal);
    if (frames.length) return { kind: "sticker", frames };
    return;
  }
  if (ref.kind === "image") {
    const selector = ref.quoted ? ".MessageItemImagerefPreview img.MessageItemImagerefImage" : ".MessageItemImageImageBox img.commonMyImageimgReal";
    const frames = await extract(row.locator(selector), {}, signal);
    if (frames.length) return { kind: "image", frames };
    return;
  }
  const clip = await readClip(page, row, ref, signal, vision);
  if (clip.frames.length || !vision) return clip;
  const poster = ref.quoted ? ref.kind === "share" ? ".MessageItemShareAwemerefPreview img.MessageItemShareAwemerefImage" : ".MessageItemVideorefPreview img.MessageItemVideorefImage" : ref.kind === "share" ? ".MessageItemShareAwemecontainer > img.commonMyImageimgReal" : ".MessageItemVideovideoBox img.MessageItemVideopostImage";
  const cover = await extract(row.locator(poster), {}, signal).catch(() => []);
  signal.throwIfAborted();
  if (cover.length) return { ...clip, kind: "cover", frames: cover };
  return clip;
}
export {
  MediaChanged,
  MediaFailure,
  describeMedia,
  isClip,
  mediaFeedback,
  mediaLabels,
  readVisual,
  unavailable,
  withoutFrames
};
