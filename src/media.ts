import type { Locator, Page } from 'playwright-core'
import { Notice } from './state.js'

// Identifiers stay inside the browser bridge. Only rendered pixels reach the model.
export type MediaRef = { quoted?: string } & (
  | { kind: 'image' | 'file' | 'audio'; message: string }
  | { kind: 'video'; message: string; client?: string }
  | { kind: 'share'; message: string; item: string }
)
export type Visual = { kind: 'image' | 'video' | 'cover'; frames: Buffer[] }
export type MediaPart =
  Visual | { kind: 'audio' | 'file' | 'unseenImage' | 'unseenVideo' | 'unplayable'; frames: [] }
export class MediaFailure extends Notice {}
export class MediaChanged extends Notice {
  constructor() {
    super('无法复核原单聊或媒体消息，已取消本轮回复。')
  }
}
export const mediaLabels = {
  image: '图片',
  video: '视频',
  share: '分享的视频',
  file: '媒体文件',
  audio: '语音',
}

export function describeMedia(part: MediaPart) {
  if (part.kind === 'video') return '视频按时间顺序抽取的 ' + part.frames.length + ' 帧，无音频'
  return {
    image: '图片',
    cover: '视频无法播放，仅有封面',
    audio: '语音或音频，听不到内容',
    file: '媒体文件，无法预览，可请对方直接发图片或视频',
    unseenImage: '图片，看不到内容',
    unseenVideo: '视频，看不到画面也听不到声音',
    unplayable: '视频打不开，没有画面或声音',
  }[part.kind]
}

export function withoutFrames(part: MediaPart): MediaPart {
  if (part.kind === 'cover') return { kind: 'unplayable', frames: [] }
  if (part.kind === 'image') return { kind: 'unseenImage', frames: [] }
  if (part.kind === 'video') return { kind: 'unseenVideo', frames: [] }
  return part
}

export function unavailable(part: MediaPart) {
  return part.kind !== 'image' && part.kind !== 'video'
}

// Last resort when even a text reply cannot be generated for an unreadable attachment.
export function mediaFeedback(parts: MediaPart[]) {
  const kinds = new Set(parts.filter(unavailable).map((p) => p.kind))
  if (kinds.size > 1) return '有些内容我这边打不开，能打字跟我说说吗？'
  if (kinds.has('audio')) return '这条语音我这边听不了，能打字跟我说下吗？'
  if (kinds.has('file')) return '这个文件我这边打不开，能直接发图片或视频吗？'
  if (kinds.has('unseenImage')) return '图我这边看不到，里面是什么呀？'
  if (kinds.has('cover')) return '我这边只能看到封面，视频播不出来，能再发一次吗？'
  if (kinds.has('unplayable')) return '这个视频我这边播不了，能再发一次吗？'
  return '我这边看不了视频，讲了什么呀？'
}

// Runs inside the page. Encode only the decoded raster, without URLs, EXIF, surrounding UI or audio.
async function pixels(element: Element, options: { item?: string; client?: string }) {
  const video = element instanceof HTMLVideoElement ? element : undefined
  const image = element instanceof HTMLImageElement ? element : undefined
  const source = video ?? image
  if (!source || location.origin !== 'https://www.douyin.com') return []
  const bound = () => {
    if (!source.isConnected) return false
    if (options.item) {
      const url = new URL(location.href)
      return (
        (url.pathname === '/video/' + options.item || url.searchParams.get('modal_id') === options.item) &&
        source.closest('[data-e2e-vid]')?.getAttribute('data-e2e-vid') === options.item
      )
    }
    if (options.client)
      return source.closest('[data-preview-id]')?.getAttribute('data-preview-id') === options.client
    return !!image
  }
  const render = (raster: HTMLImageElement | HTMLVideoElement = source) => {
    if (!bound()) return
    const w = video?.videoWidth ?? image!.naturalWidth
    const h = video?.videoHeight ?? image!.naturalHeight
    if (!w || !h || w * h > 40_000_000) return
    const ratio = Math.min(1, (video ? 768 : 1280) / Math.max(w, h))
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
  if (video && bound()) {
    video.muted = true
    video.pause()
    const duration = video.duration
    if (!Number.isFinite(duration) || duration <= 0) return []
    const src = video.currentSrc
    for (const fraction of [0.12, 0.5, 0.88]) {
      const target = duration * fraction
      if (!bound() || video.currentSrc !== src) return []
      video.currentTime = target
      const end = Date.now() + 1800
      while ((video.seeking || video.readyState < 2) && Date.now() < end)
        await new Promise((done) => setTimeout(done, 60))
      if (video.seeking || video.readyState < 2 || Math.abs(video.currentTime - target) > 0.3) continue
      if (video.currentSrc !== src || !bound()) return []
      const frame = render()
      if (frame) frames.push(frame)
    }
  } else if (image && image.complete) {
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

async function extract(target: Locator, options: { item?: string; client?: string }, signal: AbortSignal) {
  const end = Date.now() + (options.item || options.client ? 9000 : 2500)
  do {
    signal.throwIfAborted()
    const ready = await target.evaluateAll((els) => {
      const el = els[0]
      if (els.length === 1 && el instanceof HTMLVideoElement && el.error) return 'failed'
      return (
        els.length === 1 &&
        (el instanceof HTMLVideoElement
          ? el.readyState >= 2 &&
            !!el.videoWidth &&
            Number.isFinite(el.duration) &&
            el.duration > 0 &&
            !el.seeking
          : el instanceof HTMLImageElement && el.complete && !!el.naturalWidth)
      )
    })
    if (ready === 'failed') return []
    if (ready) {
      const encoded = await target.evaluate(pixels, options, { timeout: 6500 })
      signal.throwIfAborted()
      return encoded.map((v) => Buffer.from(v, 'base64')).filter((b) => b.length > 0 && b.length <= 2_000_000)
    }
    await new Promise((resolve) => setTimeout(resolve, 160))
  } while (Date.now() < end)
  return []
}

export async function readVisual(page: Page, ref: MediaRef, signal: AbortSignal): Promise<Visual | undefined> {
  signal.throwIfAborted()
  if (!/^[1-9]\d{0,19}$/.test(ref.message) || new URL(page.url()).origin !== 'https://www.douyin.com') return
  const bubble = page.locator('.componentsRightPanelwrapper [data-message-server-id="' + ref.message + '"]')
  const row = ref.quoted ? bubble.locator('.MessageBoxRefContainerrefContainer') : bubble
  if ((await row.count()) !== 1) return
  if (ref.kind === 'file' || ref.kind === 'audio') return
  if (ref.kind === 'image') {
    const selector = ref.quoted
      ? '.MessageItemImagerefPreview img.MessageItemImagerefImage'
      : '.MessageItemImageImageBox img.commonMyImageimgReal'
    const frames = await extract(row.locator(selector), {}, signal)
    if (frames.length) return { kind: 'image', frames }
    return
  }
  let frames: Buffer[] = []
  if (ref.kind === 'share' && /^\d{6,22}$/.test(ref.item)) {
    // Use a separate player so a share can never replace the live chat or select a recommended video.
    const player = await page.context().newPage()
    const close = () => void player.close().catch(() => {})
    signal.addEventListener('abort', close, { once: true })
    try {
      signal.throwIfAborted()
      await player.goto('https://www.douyin.com/video/' + ref.item, {
        waitUntil: 'domcontentloaded',
        timeout: 12000,
      })
      frames = await extract(
        player.locator('[data-e2e-vid="' + ref.item + '"] video:visible'),
        { item: ref.item },
        signal,
      )
    } catch {
      signal.throwIfAborted()
    } finally {
      signal.removeEventListener('abort', close)
      await player.close().catch(() => {})
    }
  } else if (ref.kind === 'video' && ref.client) {
    const preview = page.locator('.commonFavoriteMediaPreviewpreview:visible')
    if (await preview.count()) return
    let opened = false
    try {
      signal.throwIfAborted()
      await row
        .locator(ref.quoted ? '.MessageItemVideorefPreview' : '.MessageItemVideovideoBox')
        .click({ timeout: 2500 })
      opened = true
      frames = await extract(preview.locator('video:visible'), { client: ref.client }, signal)
    } catch {
      signal.throwIfAborted()
    } finally {
      if (opened && (await preview.count()) === 1) {
        const close = preview.locator('button.commonFavoriteMediaPreviewclose')
        await close.click({ timeout: 1500 }).catch(() => {})
        await preview.waitFor({ state: 'hidden', timeout: 1500 }).catch(() => {})
      }
    }
  }
  if (frames.length) return { kind: 'video', frames }
  const poster = ref.quoted
    ? ref.kind === 'share'
      ? '.MessageItemShareAwemerefPreview img.MessageItemShareAwemerefImage'
      : '.MessageItemVideorefPreview img.MessageItemVideorefImage'
    : ref.kind === 'share'
      ? '.MessageItemShareAwemecontainer > img.commonMyImageimgReal'
      : '.MessageItemVideovideoBox img.MessageItemVideopostImage'
  const cover = await extract(row.locator(poster), {}, signal)
  if (cover.length) return { kind: 'cover', frames: cover }
}
