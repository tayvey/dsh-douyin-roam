import { readClip } from "./video.js";
import { Notice } from "./state.js";
class MediaFailure extends Notice {
  constructor(message, diagnostic) {
    super(message);
    this.diagnostic = diagnostic;
  }
  diagnostic;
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
      cover: "\u4EC5\u9644\u5C01\u9762\uFF0C\u672A\u53D6\u5F97\u89C6\u9891\u5E27",
      unseenVideo: info.source === "share" && info.aiSummary ? "\u5DF2\u63D0\u4F9B\u6296\u97F3 AI \u603B\u7ED3\uFF0C\u672A\u53E6\u9644\u753B\u9762\u6216\u97F3\u9891" : "\u770B\u4E0D\u5230\u753B\u9762\u4E5F\u542C\u4E0D\u5230\u58F0\u97F3",
      unplayable: "\u672A\u53D6\u5F97\u89C6\u9891\u5E27\u6216\u5C01\u9762\uFF0C\u65E0\u97F3\u9891"
    }[part.kind];
    return {
      \u5A92\u4F53\u5E8F\u53F7: index + 1,
      \u7C7B\u578B: (info.quoted ? "\u5F15\u7528\u7684" : "") + (info.source === "share" ? "\u5206\u4EAB\u4F5C\u54C1" : "\u76F4\u53D1\u89C6\u9891"),
      \u753B\u9762: view,
      \u65F6\u957F\u79D2: info.duration,
      \u5404\u5E27\u79D2\u6570: info.times,
      \u4F5C\u54C1\u6587\u6848: info.source === "share" ? info.caption : void 0,
      \u6296\u97F3AI\u603B\u7ED3: info.source === "share" ? info.aiSummary : void 0,
      \u4E92\u52A8\u6570\u636E: info.source === "share" ? info.stats : void 0,
      \u5B57\u5E55: info.subtitles,
      \u89C2\u4F17\u5F39\u5E55: info.source === "share" ? info.danmaku : void 0,
      \u89C2\u4F17\u8BC4\u8BBA: info.source === "share" ? info.comments : void 0
    };
  }
  if ((part.kind === "image" || part.kind === "sticker" || part.kind === "unseenImage") && part.animated) {
    const count = part.frames.length;
    return {
      \u5A92\u4F53\u5E8F\u53F7: index + 1,
      \u7C7B\u578B: (part.quoted ? "\u5F15\u7528\u7684" : "") + (part.kind === "sticker" ? "\u52A8\u6001\u8868\u60C5" : "\u52A8\u56FE"),
      \u753B\u9762: count > 1 ? "\u540C\u4E00\u5F20\u52A8\u56FE\uFF0C\u6309\u64AD\u653E\u987A\u5E8F\u9644 " + count + " \u5E27" : count ? "\u4EC5\u6709\u4E00\u5E27\uFF0C\u65E0\u6CD5\u5224\u65AD\u52A8\u4F5C" : "\u6CA1\u6709\u753B\u9762\uFF0C\u65E0\u6CD5\u5224\u65AD\u52A8\u4F5C"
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
function mediaRecord(part, index) {
  const count = part.frames.length;
  if (isClip(part)) {
    const { source, caption, subtitles, danmaku, comments } = part.video;
    const view = part.kind === "cover" && count ? "\u4EC5\u5C01\u9762" : count ? count + " \u5E27\u89C6\u9891\u753B\u9762" : "\u65E0\u753B\u9762";
    const { aiSummary, stats, sampling, duration } = part.video;
    const sources = source === "share" && aiSummary && !count ? [] : [view];
    if (source === "share" && aiSummary) sources.push("\u6296\u97F3 AI \u603B\u7ED3");
    if (source === "share" && stats) sources.push("\u4E92\u52A8\u6570\u636E");
    if (source === "share" && caption) sources.push("\u6587\u6848");
    if (subtitles?.length) sources.push("\u5B57\u5E55");
    if (source === "share" && danmaku?.length) sources.push("\u5F39\u5E55");
    if (source === "share" && comments?.length) sources.push("\u8BC4\u8BBA");
    const note = { index, kind: source, label: mediaLabels[source], sources: sources.join("\u3001") };
    const issue = part.video.summaryIssue;
    if (source === "share" && issue && !aiSummary) {
      const reason = {
        page: "\u672A\u80FD\u6253\u5F00\u6216\u6838\u5BF9\u4F5C\u54C1\u5F39\u7A97",
        entry: "\u672A\u627E\u5230 AI \u5165\u53E3",
        timeout: "\u7B49\u5F85\u603B\u7ED3\u5B8C\u6210\u8D85\u65F6",
        unusable: "\u603B\u7ED3\u5185\u5BB9\u4E0D\u53EF\u7528",
        ambiguous: "\u65E0\u6CD5\u786E\u8BA4\u662F\u5F53\u524D\u4F5C\u54C1\u7684\u603B\u7ED3"
      }[issue];
      note.detail = "\u672A\u53D6\u5F97\u6296\u97F3 AI \u603B\u7ED3\uFF0C" + reason + "\u3002";
    }
    if (part.captureIssue && (!count || part.kind === "cover"))
      note.detail = (note.detail ?? "") + (part.captureIssue === "pixels" ? "\u64AD\u653E\u5668\u5DF2\u52A0\u8F7D\uFF0C\u672A\u8BFB\u5230\u89C6\u9891\u5E27\u3002" : "\u672A\u627E\u5230\u53EF\u7528\u7684\u5BF9\u5E94\u64AD\u653E\u5668\uFF0C\u672A\u53D6\u5F97\u89C6\u9891\u5E27\u3002");
    if (sampling && duration) {
      const fields = [
        Math.round(duration) + " \u79D2",
        "\u8BA1\u5212 " + sampling.planned + " \u5E27",
        "\u53D6\u5F97 " + sampling.captured + " \u5E27"
      ];
      if (sampling.missed) fields.push("\u8DF3\u8F6C\u5931\u8D25 " + sampling.missed + " \u6B21");
      if (sampling.duplicate) fields.push("\u53BB\u91CD " + sampling.duplicate + " \u5E27");
      if (sampling.timedOut) fields.push("\u8FBE\u5230\u62BD\u5E27\u65F6\u9650");
      if (sampling.captured > count && count) fields.push("\u6309\u672C\u8F6E\u753B\u9762\u548C\u4E0A\u4E0B\u6587\u9884\u7B97\u7F29\u51CF");
      if (sampling.captured > 0 && count === 0) fields.push("\u62BD\u5230\u7684\u753B\u9762\u672A\u80FD\u4EA4\u7ED9\u6A21\u578B");
      note.detail = (note.detail ?? "") + fields.join("\uFF0C") + "\u3002";
    }
    return note;
  }
  if (part.kind === "sticker" && !part.name || (part.kind === "image" || part.kind === "unseenImage") && part.animated) {
    const kind = part.kind === "sticker" ? "sticker" : "image";
    const label = part.animated ? kind === "sticker" ? "\u52A8\u6001\u8868\u60C5" : "\u52A8\u56FE" : mediaLabels[kind];
    return { index, kind, label, sources: count ? count + " \u5E27\u753B\u9762" : "\u65E0\u753B\u9762" };
  }
}
function withoutFrames(part) {
  if (part.kind === "sticker") return { ...part, frames: [] };
  if (isClip(part))
    return {
      ...part,
      kind: part.frames.length ? "unseenVideo" : part.kind,
      frames: [],
      video: { ...part.video, times: void 0 }
    };
  if (part.kind === "image") return { ...part, kind: "unseenImage", frames: [] };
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
  if (!(element instanceof HTMLImageElement) || location.origin !== "https://www.douyin.com") return;
  const image = element;
  const src = image.currentSrc;
  const w = image.naturalWidth;
  const h = image.naturalHeight;
  if (!src || !image.complete || !w || !h || w * h > 4e7) return;
  const url = new URL(src);
  const cdn = url.protocol === "https:" && url.hostname.endsWith(".douyinpic.com") && !url.username && !url.password && !url.port;
  const bound = () => {
    if (!image.isConnected || image.currentSrc !== src || image.naturalWidth !== w || image.naturalHeight !== h)
      return false;
    if (options.sticker) {
      const { message, quoted } = options.sticker;
      const row = image.closest("[data-message-server-id]");
      const card = image.closest(".MessageBoxRefContainerrefContainer");
      if (!cdn || row?.dataset.messageServerId !== message || !!card !== !!quoted) return false;
      const node = card || row;
      const key = Object.keys(node).find((k) => k.startsWith("__reactFiber$"));
      if (!key) return false;
      const props = node[key]?.return?.memoizedProps;
      const m = quoted ? props?.refMessage : props?.message;
      if (m?.type !== 5 || m.serverId !== (quoted ?? message)) return false;
      try {
        const body = quoted && m.parsedContent || typeof m.content === "string" && m.content.length <= 65536 && JSON.parse(m.content);
        const urls = body?.url?.url_list;
        return Array.isArray(urls) && urls.includes(src);
      } catch {
        return false;
      }
    }
    return true;
  };
  if (!bound()) return;
  const render = (raster) => {
    if (!bound()) return;
    const ratio = Math.min(1, (animated ? 768 : 1280) / Math.max(w, h));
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
  let animated;
  const local = url.protocol === "blob:" && url.origin === location.origin || src.length <= 12e6 && /^data:image\/(gif|png|webp|avif|apng)[;,]/i.test(src);
  if ((options.sticker || options.picture) && (cdn || local) && typeof ImageDecoder !== "undefined" && w * h <= 4e6) {
    const controller = new AbortController();
    let decoder;
    const timeout = setTimeout(() => {
      controller.abort();
      decoder?.close();
    }, 2800);
    try {
      const response = await fetch(src, {
        credentials: "omit",
        mode: "cors",
        redirect: "error",
        referrerPolicy: "no-referrer",
        signal: controller.signal
      });
      const limit = 8 * 1024 * 1024;
      if (!response.ok || !response.body || Number(response.headers.get("content-length")) > limit || !bound())
        throw new Error();
      const reader = response.body.getReader();
      const chunks = [];
      let size = 0;
      for (; ; ) {
        const { value, done } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > limit) throw new Error();
        chunks.push(value);
      }
      if (!bound()) return;
      const data = new Uint8Array(size);
      let offset = 0;
      for (const chunk of chunks) {
        data.set(chunk, offset);
        offset += chunk.length;
      }
      const magic = String.fromCharCode(...data.subarray(0, 12));
      const type = magic.startsWith("GIF8") ? "image/gif" : magic.slice(8) === "WEBP" ? "image/webp" : magic.startsWith("\x89PNG") ? "image/png" : response.headers.get("content-type")?.split(";")[0];
      if (!type || !["image/gif", "image/webp", "image/png", "image/avif"].includes(type)) throw new Error();
      decoder = new ImageDecoder({ data, type, preferAnimation: true });
      await decoder.tracks.ready;
      const track = decoder.tracks.selectedTrack;
      if (!track || !bound()) throw new Error();
      const count = track.frameCount;
      if (track.animated && count > 1) animated = true;
      if (!count || count > 1e3 || w * h * count > 2e8) throw new Error();
      const samples = animated ? Math.min(8, count) : 1;
      const frames = [];
      for (let i = 0; i < samples; i++) {
        const frameIndex = Math.round(i * (count - 1) / Math.max(1, samples - 1));
        const { image: frame2, complete } = await decoder.decode({ frameIndex });
        try {
          if (!bound()) return;
          if (!complete || frame2.displayWidth !== w || frame2.displayHeight !== h) throw new Error();
          const encoded = render(frame2);
          if (encoded && encoded !== frames.at(-1)) frames.push(encoded);
        } finally {
          frame2.close();
        }
      }
      if (frames.length) return { frames, animated };
    } catch {
    } finally {
      clearTimeout(timeout);
      controller.abort();
      decoder?.close();
    }
  }
  if (!bound()) return;
  let frame;
  try {
    frame = render(image);
  } catch (error) {
    if (!cdn || !(error instanceof DOMException) || error.name !== "SecurityError") return;
    const poster = new Image();
    poster.crossOrigin = "anonymous";
    poster.referrerPolicy = "no-referrer";
    poster.src = src;
    const decoded = await Promise.race([
      poster.decode().then(
        () => true,
        () => false
      ),
      new Promise((done) => setTimeout(() => done(false), 2e3))
    ]);
    if (!decoded || !bound() || w !== poster.naturalWidth || h !== poster.naturalHeight) return;
    frame = render(poster);
  }
  if (frame) return { frames: [frame], animated };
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
      if (!encoded) return;
      const frames = encoded.frames.map((v) => Buffer.from(v, "base64")).filter((b) => b.length > 0 && b.length <= 2e6);
      if (frames.length) return { frames, ...encoded.animated && { animated: true } };
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 160));
  } while (Date.now() < end);
}
async function readVisual(page, ref, signal, vision = true) {
  signal.throwIfAborted();
  if (!/^[1-9]\d{0,19}$/.test(ref.message) || new URL(page.url()).origin !== "https://www.douyin.com") return;
  const bubble = page.locator('.componentsRightPanelwrapper [data-message-server-id="' + ref.message + '"]');
  const row = ref.quoted ? bubble.locator(".MessageBoxRefContainerrefContainer") : bubble;
  if (await row.count() !== 1) return;
  if (ref.kind === "file" || ref.kind === "audio") return;
  if (!vision && ref.kind !== "share" && ref.kind !== "video") return;
  const quote = ref.quoted ? { quoted: true } : {};
  if (ref.kind === "sticker") {
    if (ref.name) return;
    const selector = ref.quoted ? ".MessageItemEmojirefPreview img.MessageItemEmojirefImage, .MessageItemEmojiemojiBox img.MessageItemEmojiimage" : ".MessageItemEmojiemojiBox img.MessageItemEmojiimage";
    const picture = await extract(row.locator(selector), { sticker: ref }, signal);
    if (picture) return { kind: "sticker", ...picture, ...quote };
    return;
  }
  if (ref.kind === "image") {
    const selector = ref.quoted ? ".MessageItemImagerefPreview img.MessageItemImagerefImage" : ".MessageItemImageImageBox img.commonMyImageimgReal";
    const picture = await extract(row.locator(selector), { picture: true }, signal);
    if (picture) return { kind: "image", ...picture, ...quote };
    return;
  }
  const clip = await readClip(page, row, ref, signal, vision);
  if (clip.frames.length || !vision || clip.video.aiSummary) return clip;
  const poster = ref.quoted ? ref.kind === "share" ? ".MessageItemShareAwemerefPreview img.MessageItemShareAwemerefImage" : ".MessageItemVideorefPreview img.MessageItemVideorefImage" : ref.kind === "share" ? ".MessageItemShareAwemecontainer > img.commonMyImageimgReal" : ".MessageItemVideovideoBox img.MessageItemVideopostImage";
  const cover = await extract(row.locator(poster), {}, signal).catch(() => void 0);
  signal.throwIfAborted();
  if (cover) return { ...clip, kind: "cover", frames: cover.frames };
  return clip;
}
export {
  MediaChanged,
  MediaFailure,
  describeMedia,
  isClip,
  mediaFeedback,
  mediaLabels,
  mediaRecord,
  readVisual,
  unavailable,
  withoutFrames
};
