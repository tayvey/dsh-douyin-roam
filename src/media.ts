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
export type Visual =
  VideoPart | { kind: 'image'; frames: Buffer[] } | { kind: 'sticker'; name?: string; frames: Buffer[] }
export type Voice = { kind: 'audio'; frames: []; transcript?: string; quoted?: true }
export type MediaPart = Visual | Voice | { kind: 'file' | 'unseenImage'; frames: [] }
export class MediaFailure extends Notice {}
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
      cover: '视频无法播放，仅有封面',
      unseenVideo: '看不到画面也听不到声音',
      unplayable: '视频打不开，没有画面或声音',
    }[part.kind]
    return {
      媒体序号: index + 1,
      类型: (info.quoted ? '引用的' : '') + (info.source === 'share' ? '分享作品' : '直发视频'),
      画面: view,
      时长秒: info.duration,
      各帧秒数: info.times,
      作品文案: info.source === 'share' ? info.caption : undefined,
      字幕: info.subtitles,
      观众弹幕: info.source === 'share' ? info.danmaku : undefined,
      观众评论: info.source === 'share' ? info.comments : undefined,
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

export function withoutFrames(part: MediaPart): MediaPart {
  if (part.kind === 'sticker') return { ...part, frames: [] }
  if (isClip(part))
    return {
      ...part,
      kind: part.kind === 'cover' ? 'unplayable' : part.kind === 'video' ? 'unseenVideo' : part.kind,
      frames: [],
      video: { ...part.video, times: undefined },
    }
  if (part.kind === 'image') return { kind: 'unseenImage', frames: [] }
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

type PixelSource = { sticker?: Extract<MediaRef, { kind: 'sticker' }> }
// Runs inside the page. Encode only the decoded raster, without URLs, EXIF, surrounding UI or audio.
async function pixels(element: Element, options: PixelSource) {
  const image = element instanceof HTMLImageElement ? element : undefined
  const source = image
  if (!source || location.origin !== 'https://www.douyin.com') return []
  const bound = () => {
    if (!source.isConnected) return false
    if (options.sticker) {
      const { message, quoted } = options.sticker
      const row = image?.closest<HTMLElement>('[data-message-server-id]')
      const card = image?.closest('.MessageBoxRefContainerrefContainer')
      if (!image || row?.dataset.messageServerId !== message || !!card !== !!quoted) return false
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
        const url = new URL(image.currentSrc)
        return (
          Array.isArray(urls) &&
          urls.includes(image.currentSrc) &&
          url.protocol === 'https:' &&
          url.hostname.endsWith('.douyinpic.com') &&
          !url.username &&
          !url.password &&
          !url.port
        )
      } catch {
        return false
      }
    }
    return true
  }
  const render = (raster: HTMLImageElement = source) => {
    if (!bound()) return
    const w = source.naturalWidth
    const h = source.naturalHeight
    if (!w || !h || w * h > 40_000_000) return
    const ratio = Math.min(1, 1280 / Math.max(w, h))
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
  const frames: string[] = []
  if (image.complete) {
    let frame
    try {
      frame = render()
    } catch (error) {
      // A share poster can be displayed cross-origin but unavailable to canvas.
      // Only retry the exact rendered CDN image when the server permits anonymous CORS.
      if (!(error instanceof DOMException) || error.name !== 'SecurityError') return []
      const url = new URL(image.currentSrc)
      if (
        url.protocol !== 'https:' ||
        !url.hostname.endsWith('.douyinpic.com') ||
        url.port ||
        url.username ||
        url.password
      )
        return []
      const poster = new Image()
      poster.crossOrigin = 'anonymous'
      poster.referrerPolicy = 'no-referrer'
      poster.src = url.href
      const decoded = await Promise.race([
        poster.decode().then(
          () => true,
          () => false,
        ),
        new Promise<boolean>((done) => setTimeout(() => done(false), 2000)),
      ])
      if (
        !decoded ||
        !bound() ||
        image.currentSrc !== url.href ||
        image.naturalWidth !== poster.naturalWidth ||
        image.naturalHeight !== poster.naturalHeight
      )
        return []
      frame = render(poster)
    }
    if (frame) frames.push(frame)
  }
  return frames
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
      return encoded.map((v) => Buffer.from(v, 'base64')).filter((b) => b.length > 0 && b.length <= 2_000_000)
    }
    await new Promise((resolve) => setTimeout(resolve, 160))
  } while (Date.now() < end)
  return []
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
  if (ref.kind === 'sticker') {
    if (ref.name) return
    const selector = ref.quoted
      ? '.MessageItemEmojirefPreview img.MessageItemEmojirefImage, .MessageItemEmojiemojiBox img.MessageItemEmojiimage'
      : '.MessageItemEmojiemojiBox img.MessageItemEmojiimage'
    const frames = await extract(row.locator(selector), { sticker: ref }, signal)
    if (frames.length) return { kind: 'sticker', frames }
    return
  }
  if (ref.kind === 'image') {
    const selector = ref.quoted
      ? '.MessageItemImagerefPreview img.MessageItemImagerefImage'
      : '.MessageItemImageImageBox img.commonMyImageimgReal'
    const frames = await extract(row.locator(selector), {}, signal)
    if (frames.length) return { kind: 'image', frames }
    return
  }
  const clip = await readClip(page, row, ref, signal, vision)
  if (clip.frames.length || !vision) return clip
  const poster = ref.quoted
    ? ref.kind === 'share'
      ? '.MessageItemShareAwemerefPreview img.MessageItemShareAwemerefImage'
      : '.MessageItemVideorefPreview img.MessageItemVideorefImage'
    : ref.kind === 'share'
      ? '.MessageItemShareAwemecontainer > img.commonMyImageimgReal'
      : '.MessageItemVideovideoBox img.MessageItemVideopostImage'
  const cover = await extract(row.locator(poster), {}, signal).catch(() => [])
  signal.throwIfAborted()
  if (cover.length) return { ...clip, kind: 'cover', frames: cover }
  return clip
}
