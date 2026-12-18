import type { Locator, Page } from 'playwright-core'
import { readClip, type VideoPart } from './video.js'
import { Notice } from './state.js'

// Identifiers stay inside the browser bridge. File cards are never downloaded.
export type MediaRef = { quoted?: string } & (
  | { kind: 'image'; message: string }
  | { kind: 'file'; message: string }
  | { kind: 'sticker'; message: string; name?: string }
  | { kind: 'audio'; message: string; file?: true }
  | { kind: 'video'; message: string; client?: string }
  | { kind: 'share'; message: string; item: string; title?: string }
)
export type Picture = { frames: Buffer[]; animated?: true; quoted?: true } & (
  { kind: 'image' } | { kind: 'sticker'; name?: string }
)
export type Visual = VideoPart | Picture
export type Voice = { kind: 'audio'; frames: []; transcript?: string; quoted?: true }
export type MediaPart =
  | Visual
  | Voice
  | { kind: 'file'; frames: [] }
  | { kind: 'unseenImage'; frames: []; animated?: true; quoted?: true }
export type MediaFailureDiagnostic = {
  kind: 'image-model-unsupported' | 'attachments-unavailable' | 'attachments-rejected' | 'image-request-failed'
  code?: string
}
export class MediaFailure extends Notice {
  constructor(
    message: string,
    readonly diagnostic?: MediaFailureDiagnostic,
  ) {
    super(message)
  }
}
export class MediaChanged extends Notice {
  constructor() {
    super('无法复核原单聊或媒体消息，已取消本轮回复。')
  }
}
export const mediaLabels = {
  sticker: '表情',
  image: '图片',
  video: '视频',
  share: '分享的视频',
  file: '媒体文件',
  audio: '语音',
}

export function isClip(part: MediaPart): part is VideoPart {
  return (
    part.kind === 'video' || part.kind === 'cover' || part.kind === 'unseenVideo' || part.kind === 'unplayable'
  )
}

export function describeMedia(part: MediaPart, index = 0) {
  if (isClip(part)) {
    const info = part.video
    const view = {
      video: '按时间顺序附 ' + part.frames.length + ' 帧，无音频',
      cover: '仅附封面，未取得视频帧',
      unseenVideo:
        info.source === 'share' && info.aiSummary
          ? '已提供抖音 AI 总结，未另附画面或音频'
          : '看不到画面也听不到声音',
      unplayable: '未取得视频帧或封面，无音频',
    }[part.kind]
    return {
      媒体序号: index + 1,
      类型: (info.quoted ? '引用的' : '') + (info.source === 'share' ? '分享作品' : '直发视频'),
      画面: view,
      时长秒: info.duration,
      各帧秒数: info.times,
      作品文案: info.source === 'share' ? info.caption : undefined,
      抖音AI总结: info.source === 'share' ? info.aiSummary : undefined,
      互动数据: info.source === 'share' ? info.stats : undefined,
      字幕: info.subtitles,
      观众弹幕: info.source === 'share' ? info.danmaku : undefined,
      观众评论: info.source === 'share' ? info.comments : undefined,
    }
  }
  if ((part.kind === 'image' || part.kind === 'sticker' || part.kind === 'unseenImage') && part.animated) {
    const count = part.frames.length
    return {
      媒体序号: index + 1,
      类型: (part.quoted ? '引用的' : '') + (part.kind === 'sticker' ? '动态表情' : '动图'),
      画面:
        count > 1
          ? '同一张动图，按播放顺序附 ' + count + ' 帧'
          : count
            ? '仅有一帧，无法判断动作'
            : '没有画面，无法判断动作',
    }
  }
  if (part.kind === 'sticker') {
    if (part.name) return '抖音表情「' + part.name + '」'
    return part.frames.length ? '表情，附图' : '表情，无名称和画面'
  }
  if (part.kind === 'audio') {
    const label = part.quoted ? '引用的语音' : '语音'
    return part.transcript ? { 类型: label, 抖音转文字: part.transcript } : label + '，没有转写，听不到内容'
  }
  return {
    image: '图片',
    file: '媒体文件，无法预览，可请对方直接发图片或视频',
    unseenImage: '图片，看不到内容',
  }[part.kind]
}

export type MediaRecord = {
  index: number
  kind: 'share' | 'video' | 'image' | 'sticker'
  label: string
  sources: string
  detail?: string
  summary?: string
}

// Construct provenance from the final request, never from the model's claims.
// Keep the original media index even when other items have no memory entry.
export function mediaRecord(part: MediaPart, index: number): MediaRecord | undefined {
  const count = part.frames.length
  if (isClip(part)) {
    const { source, caption, subtitles, danmaku, comments } = part.video
    const view = part.kind === 'cover' && count ? '仅封面' : count ? count + ' 帧视频画面' : '无画面'
    const { aiSummary, stats, sampling, duration } = part.video
    const sources = source === 'share' && aiSummary && !count ? [] : [view]
    if (source === 'share' && aiSummary) sources.push('抖音 AI 总结')
    if (source === 'share' && stats) sources.push('互动数据')
    if (source === 'share' && caption) sources.push('文案')
    if (subtitles?.length) sources.push('字幕')
    if (source === 'share' && danmaku?.length) sources.push('弹幕')
    if (source === 'share' && comments?.length) sources.push('评论')
    const note: MediaRecord = { index, kind: source, label: mediaLabels[source], sources: sources.join('、') }
    const issue = part.video.summaryIssue
    if (source === 'share' && issue && !aiSummary) {
      const reason = {
        page: '未能打开或核对作品弹窗',
        entry: '未找到 AI 入口',
        timeout: '等待总结完成超时',
        unusable: '总结内容不可用',
        ambiguous: '无法确认是当前作品的总结',
      }[issue]
      note.detail = '未取得抖音 AI 总结，' + reason + '。'
    }
    if (part.captureIssue && (!count || part.kind === 'cover'))
      note.detail =
        (note.detail ?? '') +
        (part.captureIssue === 'pixels'
          ? '播放器已加载，未读到视频帧。'
          : '未找到可用的对应播放器，未取得视频帧。')
    if (sampling && duration) {
      const fields = [
        Math.round(duration) + ' 秒',
        '计划 ' + sampling.planned + ' 帧',
        '取得 ' + sampling.captured + ' 帧',
      ]
      if (sampling.missed) fields.push('跳转失败 ' + sampling.missed + ' 次')
      if (sampling.duplicate) fields.push('去重 ' + sampling.duplicate + ' 帧')
      if (sampling.timedOut) fields.push('达到抽帧时限')
      if (sampling.captured > count && count) fields.push('按本轮画面和上下文预算缩减')
      if (sampling.captured > 0 && count === 0) fields.push('抽到的画面未能交给模型')
      note.detail = (note.detail ?? '') + fields.join('，') + '。'
    }
    return note
  }
  if (
    (part.kind === 'sticker' && !part.name) ||
    ((part.kind === 'image' || part.kind === 'unseenImage') && part.animated)
  ) {
    const kind = part.kind === 'sticker' ? 'sticker' : 'image'
    const label = part.animated ? (kind === 'sticker' ? '动态表情' : '动图') : mediaLabels[kind]
    return { index, kind, label, sources: count ? count + ' 帧画面' : '无画面' }
  }
}

export function withoutFrames(part: MediaPart): MediaPart {
  if (part.kind === 'sticker') return { ...part, frames: [] }
  if (isClip(part))
    return {
      ...part,
      kind: part.frames.length ? 'unseenVideo' : part.kind,
      frames: [],
      video: { ...part.video, times: undefined },
    }
  if (part.kind === 'image') return { ...part, kind: 'unseenImage', frames: [] }
  return part
}

export function unavailable(part: MediaPart) {
  return part.kind === 'file' || part.kind === 'unseenImage'
}

// Last resort when even a text reply cannot be generated for an unreadable attachment.
export function mediaFeedback(parts: MediaPart[]) {
  // Leave video, voice and sticker reactions to the selected model.
  if (parts.some((p) => isClip(p) || p.kind === 'audio' || p.kind === 'sticker')) return
  const kinds = new Set(parts.filter(unavailable).map((p) => p.kind))
  if (kinds.size > 1) return '有些内容我这边打不开，能打字跟我说说吗？'
  if (kinds.has('file')) return '这个文件我这边打不开，能直接发图片或视频吗？'
  if (!kinds.has('unseenImage')) return
  return '图我这边看不到，里面是什么呀？'
}

type PixelSource = { sticker?: Extract<MediaRef, { kind: 'sticker' }>; picture?: true }
// Runs inside the page. Encode only the decoded raster, without URLs, EXIF, surrounding UI or audio.
async function pixels(element: Element, options: PixelSource) {
  if (!(element instanceof HTMLImageElement) || location.origin !== 'https://www.douyin.com') return
  const image = element
  const src = image.currentSrc
  const w = image.naturalWidth
  const h = image.naturalHeight
  if (!src || !image.complete || !w || !h || w * h > 40_000_000) return
  const url = new URL(src)
  const cdn =
    url.protocol === 'https:' &&
    url.hostname.endsWith('.douyinpic.com') &&
    !url.username &&
    !url.password &&
    !url.port
  const bound = () => {
    if (!image.isConnected || image.currentSrc !== src || image.naturalWidth !== w || image.naturalHeight !== h)
      return false
    if (options.sticker) {
      const { message, quoted } = options.sticker
      const row = image.closest<HTMLElement>('[data-message-server-id]')
      const card = image.closest('.MessageBoxRefContainerrefContainer')
      if (!cdn || row?.dataset.messageServerId !== message || !!card !== !!quoted) return false
      const node = card || row
      const key = Object.keys(node).find((k) => k.startsWith('__reactFiber$'))
      if (!key) return false
      type Content = {
        type: number
        serverId: string
        content: string
        parsedContent?: { url?: { url_list?: unknown } }
      }
      type Fiber = { return?: { memoizedProps?: { message?: Content; refMessage?: Content } } }
      const props = (node as unknown as Record<string, Fiber>)[key]?.return?.memoizedProps
      const m = quoted ? props?.refMessage : props?.message
      if (m?.type !== 5 || m.serverId !== (quoted ?? message)) return false
      try {
        const body =
          (quoted && m.parsedContent) ||
          (typeof m.content === 'string' && m.content.length <= 65536 && JSON.parse(m.content))
        const urls = body?.url?.url_list
        return Array.isArray(urls) && urls.includes(src)
      } catch {
        return false
      }
    }
    return true
  }
  if (!bound()) return
  const render = (raster: HTMLImageElement | VideoFrame) => {
    if (!bound()) return
    const ratio = Math.min(1, (animated ? 768 : 1280) / Math.max(w, h))
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(w * ratio))
    canvas.height = Math.max(1, Math.round(h * ratio))
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    ctx.fillStyle = 'white'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    ctx.drawImage(raster, 0, 0, canvas.width, canvas.height)
    return canvas.toDataURL('image/jpeg', 0.86).split(',')[1]
  }
  // drawImage(<img>) exposes a single still. Decode the exact displayed resource
  // in the page, without credentials or redirects. Never return source bytes.
  let animated: true | undefined
  const local =
    (url.protocol === 'blob:' && url.origin === location.origin) ||
    (src.length <= 12_000_000 && /^data:image\/(gif|png|webp|avif|apng)[;,]/i.test(src))
  if (
    (options.sticker || options.picture) &&
    (cdn || local) &&
    typeof ImageDecoder !== 'undefined' &&
    w * h <= 4_000_000
  ) {
    const controller = new AbortController()
    let decoder: ImageDecoder | undefined
    const timeout = setTimeout(() => {
      controller.abort()
      decoder?.close()
    }, 2800)
    try {
      const response = await fetch(src, {
        credentials: 'omit',
        mode: 'cors',
        redirect: 'error',
        referrerPolicy: 'no-referrer',
        signal: controller.signal,
      })
      const limit = 8 * 1024 * 1024
      if (!response.ok || !response.body || Number(response.headers.get('content-length')) > limit || !bound())
        throw new Error()
      const reader = response.body.getReader()
      const chunks: Uint8Array[] = []
      let size = 0
      for (;;) {
        const { value, done } = await reader.read()
        if (done) break
        size += value.byteLength
        if (size > limit) throw new Error()
        chunks.push(value)
      }
      if (!bound()) return
      const data = new Uint8Array(size)
      let offset = 0
      for (const chunk of chunks) {
        data.set(chunk, offset)
        offset += chunk.length
      }
      const magic = String.fromCharCode(...data.subarray(0, 12))
      const type = magic.startsWith('GIF8')
        ? 'image/gif'
        : magic.slice(8) === 'WEBP'
          ? 'image/webp'
          : magic.startsWith('\x89PNG')
            ? 'image/png'
            : response.headers.get('content-type')?.split(';')[0]
      if (!type || !['image/gif', 'image/webp', 'image/png', 'image/avif'].includes(type)) throw new Error()
      decoder = new ImageDecoder({ data, type, preferAnimation: true })
      await decoder.tracks.ready
      const track = decoder.tracks.selectedTrack
      if (!track || !bound()) throw new Error()
      const count = track.frameCount
      if (track.animated && count > 1) animated = true
      if (!count || count > 1000 || w * h * count > 200_000_000) throw new Error()
      const samples = animated ? Math.min(8, count) : 1
      const frames: string[] = []
      for (let i = 0; i < samples; i++) {
        const frameIndex = Math.round((i * (count - 1)) / Math.max(1, samples - 1))
        const { image: frame, complete } = await decoder.decode({ frameIndex })
        try {
          if (!bound()) return
          if (!complete || frame.displayWidth !== w || frame.displayHeight !== h) throw new Error()
          const encoded = render(frame)
          // Preserve a return to the initial pose, only drop consecutive repeats.
          if (encoded && encoded !== frames.at(-1)) frames.push(encoded)
        } finally {
          frame.close()
        }
      }
      if (frames.length) return { frames, animated }
    } catch {
      // A static preview is still useful if decoding or anonymous fetch failed.
    } finally {
      clearTimeout(timeout)
      controller.abort()
      decoder?.close()
    }
  }
  if (!bound()) return
  let frame
  try {
    frame = render(image)
  } catch (error) {
    if (!cdn || !(error instanceof DOMException) || error.name !== 'SecurityError') return
    const poster = new Image()
    poster.crossOrigin = 'anonymous'
    poster.referrerPolicy = 'no-referrer'
    poster.src = src
    const decoded = await Promise.race([
      poster.decode().then(
        () => true,
        () => false,
      ),
      new Promise<boolean>((done) => setTimeout(() => done(false), 2000)),
    ])
    if (!decoded || !bound() || w !== poster.naturalWidth || h !== poster.naturalHeight) return
    frame = render(poster)
  }
  if (frame) return { frames: [frame], animated }
}

async function extract(target: Locator, options: PixelSource, signal: AbortSignal) {
  const end = Date.now() + 2500
  do {
    signal.throwIfAborted()
    const ready = await target.evaluateAll((els) => {
      const el = els[0]
      return els.length === 1 && el instanceof HTMLImageElement && el.complete && !!el.naturalWidth
    })
    if (ready) {
      const encoded = await target.evaluate(pixels, options, { timeout: 6500 })
      signal.throwIfAborted()
      if (!encoded) return
      const frames = encoded.frames
        .map((v) => Buffer.from(v, 'base64'))
        .filter((b) => b.length > 0 && b.length <= 2_000_000)
      if (frames.length) return { frames, ...(encoded.animated && { animated: true as const }) }
      return
    }
    await new Promise((resolve) => setTimeout(resolve, 160))
  } while (Date.now() < end)
}

export async function readVisual(
  page: Page,
  ref: MediaRef,
  signal: AbortSignal,
  vision = true,
): Promise<Visual | undefined> {
  signal.throwIfAborted()
  if (!/^[1-9]\d{0,19}$/.test(ref.message) || new URL(page.url()).origin !== 'https://www.douyin.com') return
  const bubble = page.locator('.componentsRightPanelwrapper [data-message-server-id="' + ref.message + '"]')
  const row = ref.quoted ? bubble.locator('.MessageBoxRefContainerrefContainer') : bubble
  if ((await row.count()) !== 1) return
  if (ref.kind === 'file' || ref.kind === 'audio') return
  if (!vision && ref.kind !== 'share' && ref.kind !== 'video') return
  const quote = ref.quoted ? { quoted: true as const } : {}
  if (ref.kind === 'sticker') {
    if (ref.name) return
    const selector = ref.quoted
      ? '.MessageItemEmojirefPreview img.MessageItemEmojirefImage, .MessageItemEmojiemojiBox img.MessageItemEmojiimage'
      : '.MessageItemEmojiemojiBox img.MessageItemEmojiimage'
    const picture = await extract(row.locator(selector), { sticker: ref }, signal)
    if (picture) return { kind: 'sticker', ...picture, ...quote }
    return
  }
  if (ref.kind === 'image') {
    const selector = ref.quoted
      ? '.MessageItemImagerefPreview img.MessageItemImagerefImage'
      : '.MessageItemImageImageBox img.commonMyImageimgReal'
    const picture = await extract(row.locator(selector), { picture: true }, signal)
    if (picture) return { kind: 'image', ...picture, ...quote }
    return
  }
  const clip = await readClip(page, row, ref, signal, vision)
  if (clip.frames.length || !vision || clip.video.aiSummary) return clip
  const poster = ref.quoted
    ? ref.kind === 'share'
      ? '.MessageItemShareAwemerefPreview img.MessageItemShareAwemerefImage'
      : '.MessageItemVideorefPreview img.MessageItemVideorefImage'
    : ref.kind === 'share'
      ? '.MessageItemShareAwemecontainer > img.commonMyImageimgReal'
      : '.MessageItemVideovideoBox img.MessageItemVideopostImage'
  const cover = await extract(row.locator(poster), {}, signal).catch(() => undefined)
  signal.throwIfAborted()
  if (cover) return { ...clip, kind: 'cover', frames: cover.frames }
  return clip
}
