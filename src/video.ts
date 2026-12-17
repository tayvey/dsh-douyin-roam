import { setTimeout as wait } from 'node:timers/promises'
import type { Locator, Page } from 'playwright-core'
import { sharePage, videoText, watchAudience, type Audience, type TimedText } from './audience.js'
import type { MediaRef } from './media.js'

type Clip = Extract<MediaRef, { kind: 'video' | 'share' }>
export type VideoInfo = Audience & {
  source: Clip['kind']
  quoted?: true
  caption?: string
  duration?: number
  times?: number[]
  subtitles?: TimedText[]
}
export type VideoPart = {
  kind: 'video' | 'cover' | 'unseenVideo' | 'unplayable'
  frames: Buffer[]
  video: VideoInfo
  captureIssue?: 'pixels' | 'player'
}

export function videoInfo(ref: Clip): VideoInfo {
  const caption = ref.kind === 'share' && videoText(ref.title, 360, true)
  return { source: ref.kind, ...(ref.quoted && { quoted: true as const }), ...(caption && { caption }) }
}

type Sample = { seconds: number; jpeg: string }
type Capture = { duration: number; samples: Sample[]; subtitles: TimedText[]; caption?: string }
type Player = { item?: string; client?: string; vision: boolean }

// This function is serialized into the player page. Never read a neighboring
// player (including preloaded recommendations) after a seek or a navigation.
async function capture({ item, client, vision }: Player): Promise<Capture | 'loading' | undefined> {
  const selector = item
    ? '[data-e2e-vid="' + item + '"] video, .video-detail-container.video_' + item + ' video'
    : '.commonFavoriteMediaPreviewpreview video'
  const visible = (el: Element) => !!el.getClientRects().length
  const player = () => {
    if (location.origin !== 'https://www.douyin.com') return
    const players = [...document.querySelectorAll<HTMLVideoElement>(selector)].filter(visible)
    const v = players[0]
    if (players.length !== 1 || !v) return
    if (item) {
      const url = new URL(location.href),
        modal = url.searchParams.getAll('modal_id')
      if (modal.length > 1 || (modal.length && modal[0] !== item)) return
      if (url.pathname.startsWith('/video/') ? url.pathname !== '/video/' + item : modal[0] !== item) return
      const feed = v.closest('[data-e2e-vid]'),
        detail = v.closest('.video-detail-container')
      if (feed && feed.getAttribute('data-e2e-vid') !== item) return
      if (detail && !detail.classList.contains('video_' + item) && !feed) return
      if (detail && [...detail.classList].some((k) => /^video_\d+$/.test(k) && k !== 'video_' + item)) return
    } else if (!client || v.closest('[data-preview-id]')?.getAttribute('data-preview-id') !== client) return
    return v
  }
  if (client && document.querySelector('.commonFavoriteMediaPreviewpreview .ErrorBoundaryFallbackfallback'))
    return
  const v = player()
  if (!v) return 'loading'
  if (v.error) return
  // Recheck the work even when the site reuses the same player and URL.
  const work = () => {
    const root = v.closest('.video-detail-container,[data-e2e-vid]')
    type Fiber = {
      return?: Fiber
      memoizedProps?: { awemeInfo?: { awemeId: string; desc?: string; caption?: string } }
    }
    const key = root && Object.keys(root).find((k) => k.startsWith('__reactFiber$'))
    let f = key && (root as unknown as Record<string, Fiber>)[key]
    for (let i = 0; f && i < 14; f = f.return, i++) {
      const a = f.memoizedProps?.awemeInfo
      if (a) return a
    }
  }
  const info = item ? work() : undefined
  if (info && info.awemeId !== item) return
  const text = info?.desc || info?.caption
  const caption = typeof text === 'string' ? text.slice(0, 1024) : undefined
  v.muted = true
  const duration = v.duration
  if (
    !Number.isFinite(duration) ||
    duration <= 0 ||
    v.readyState < 2 ||
    !v.videoWidth ||
    !v.videoHeight ||
    v.seeking
  ) {
    // A lazy shared player may be waiting for play() even with a source attached.
    if (item && vision && v.paused && !v.seeking && v.readyState < 2) void v.play().catch(() => {})
    return 'loading'
  }
  const src = v.currentSrc
  const current = () => {
    if (!v.isConnected || player() !== v || v.currentSrc !== src || !(Math.abs(v.duration - duration) < 0.1))
      return false
    const next = item && work()
    return next ? next.awemeId === item : !info
  }
  const samples: Sample[] = [],
    subtitles: TimedText[] = []
  if (vision) {
    // Let the shared player initialize its normal audience overlays before seeking.
    if (item && !v.paused) {
      await new Promise((resolve) => setTimeout(resolve, Math.min(450, duration * 100)))
      if (!current()) return 'loading'
    }
    v.pause()
    const count = duration <= 10 ? 6 : duration <= 30 ? 10 : duration <= 60 ? 14 : duration <= 180 ? 18 : 24
    const scale = Math.min(1, 768 / Math.max(v.videoWidth, v.videoHeight))
    const canvas = document.createElement('canvas'),
      thumb = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(v.videoWidth * scale))
    canvas.height = Math.max(1, Math.round(v.videoHeight * scale))
    thumb.width = 64
    thumb.height = 48
    const ctx = canvas.getContext('2d'),
      small = thumb.getContext('2d', { willReadFrequently: true })
    const signatures: Uint8ClampedArray[] = []
    const stop = Date.now() + 6200
    let unreadable = false
    const snapshot = () => {
      if (!ctx || !small || v.seeking || v.readyState < 2 || !Number.isFinite(v.currentTime)) return
      try {
        small.drawImage(v, 0, 0, 64, 48)
        const pixels = small.getImageData(0, 0, 64, 48).data
        const duplicate = signatures.some((prev) => {
          let diff = 0,
            changed = 0
          for (let i = 0; i < pixels.length; i += 4) {
            const delta =
              Math.abs(prev[i]! - pixels[i]!) +
              Math.abs(prev[i + 1]! - pixels[i + 1]!) +
              Math.abs(prev[i + 2]! - pixels[i + 2]!)
            diff += delta
            if (delta > 75) changed++
          }
          return diff < 64 * 48 * 12 && changed < 16
        })
        if (duplicate) return
        ctx.drawImage(v, 0, 0, canvas.width, canvas.height)
        const jpeg = canvas.toDataURL('image/jpeg', 0.84).split(',')[1]
        if (jpeg && jpeg.length < 2_600_000) {
          signatures.push(pixels)
          samples.push({ seconds: Math.round(v.currentTime * 1000) / 1000, jpeg })
        }
      } catch (error) {
        // Respect browser pixel-read restrictions. Other decode failures may be transient.
        if (error instanceof DOMException && error.name === 'SecurityError') unreadable = true
      }
    }
    // Seeking a partially buffered stream can make the only decoded picture
    // disappear. Keep it before attempting the first jump.
    if (item && !v.ended && v.currentTime < duration) snapshot()
    const initial = samples.pop()
    const firstPixels = signatures.pop()
    const order = new Set([0, count - 1, Math.floor(count / 2), ...Array.from({ length: count }, (_, i) => i)])
    let misses = 0
    for (const index of order) {
      if (unreadable || samples.length >= count || Date.now() >= stop || misses >= 2) break
      if (!current()) return 'loading'
      const margin = Math.min(0.4, duration * 0.07)
      const target = margin + ((duration - 2 * margin) * index) / (count - 1)
      try {
        v.currentTime = target
      } catch {
        misses++
        continue
      }
      const end = Math.min(stop, Date.now() + 1200)
      while ((v.seeking || v.readyState < 2) && Date.now() < end) {
        await new Promise((r) => setTimeout(r, 45))
        if (!current()) return 'loading'
      }
      if (!current()) return 'loading'
      if (v.seeking || v.readyState < 2 || Math.abs(v.currentTime - target) > 0.25) {
        misses++
        continue
      }
      misses = 0
      snapshot()
    }
    if (initial && firstPixels && !samples.length) {
      samples.push(initial)
      signatures.push(firstPixels)
    }
    // On a non-seekable share, sample normal muted playback within the same
    // time budget. Only record timestamps actually observed on this player.
    if (item && misses >= 2 && !unreadable && Date.now() < stop && current()) {
      v.muted = true
      void v.play().catch(() => {})
      const interval = Math.min(600, Math.max(100, (duration * 1000) / count))
      while (samples.length < count && !unreadable && Date.now() < stop && !v.ended) {
        await new Promise((resolve) =>
          setTimeout(resolve, Math.min(stop - Date.now(), samples.length ? interval : 80)),
        )
        if (!current()) return 'loading'
        snapshot()
        if (v.paused || v.error) break
      }
      v.pause()
    }
  }
  if (!current()) return 'loading'
  for (const track of Array.from(v.textTracks).slice(0, 3)) {
    if (track.kind !== 'captions' && track.kind !== 'subtitles') continue
    if (track.mode === 'disabled') {
      track.mode = 'hidden'
      const end = Date.now() + 500
      while (!track.cues?.length && Date.now() < end) await new Promise((resolve) => setTimeout(resolve, 50))
      if (!current()) return 'loading'
    }
    if (!track.cues) continue
    const count = Math.min(300, track.cues.length)
    for (let i = 0; i < count; i++) {
      const cue = track.cues[Math.round((i * (track.cues.length - 1)) / Math.max(1, count - 1))]
      if (
        cue &&
        'text' in cue &&
        typeof cue.text === 'string' &&
        cue.startTime >= 0 &&
        cue.startTime <= duration
      )
        subtitles.push({ seconds: cue.startTime, text: cue.text.slice(0, 240) })
    }
    if (subtitles.length) break
  }
  return { duration, samples: samples.sort((a, b) => a.seconds - b.seconds), subtitles, caption }
}

async function sample(page: Page, source: Player, signal: AbortSignal) {
  const end = Date.now() + 8000
  do {
    signal.throwIfAborted()
    const result = await page.evaluate(capture, source)
    if (result !== 'loading') return result
    await wait(160, undefined, { signal })
  } while (Date.now() < end)
}

export async function readClip(
  page: Page,
  row: Locator,
  ref: Clip,
  signal: AbortSignal,
  vision: boolean,
): Promise<VideoPart> {
  let result: Capture | undefined
  const video = videoInfo(ref)
  signal.throwIfAborted()
  if (ref.kind === 'share' && /^\d{6,22}$/.test(ref.item)) {
    const player = await page.context().newPage()
    const close = () => void player.close().catch(() => {})
    const audience = watchAudience(player, ref.item)
    signal.addEventListener('abort', close, { once: true })
    try {
      signal.throwIfAborted()
      await player.goto('https://www.douyin.com/video/' + ref.item, {
        waitUntil: 'domcontentloaded',
        timeout: 12000,
      })
      const until = Date.now() + 4500
      result = await sample(player, { item: ref.item, vision }, signal)
      while (!audience.ready() && Date.now() < until && sharePage(new URL(player.url()), ref.item))
        await wait(120, undefined, { signal })
      if (sharePage(new URL(player.url()), ref.item)) Object.assign(video, audience.result(result?.duration))
      else result = undefined
    } catch {
      signal.throwIfAborted()
    } finally {
      audience.close()
      signal.removeEventListener('abort', close)
      await player.close().catch(() => {})
    }
  } else if (ref.kind === 'video' && ref.client && vision) {
    const preview = page.locator('.commonFavoriteMediaPreviewpreview:visible')
    if (!(await preview.count())) {
      let opened = false
      try {
        signal.throwIfAborted()
        await row
          .locator(ref.quoted ? '.MessageItemVideorefPreview' : '.MessageItemVideovideoBox')
          .click({ timeout: 2500 })
        opened = true
        result = await sample(page, { client: ref.client, vision }, signal)
      } catch {
        signal.throwIfAborted()
      } finally {
        if (opened && (await preview.count()) === 1) {
          await preview
            .locator('button.commonFavoriteMediaPreviewclose')
            .click({ timeout: 1500 })
            .catch(() => {})
          await preview.waitFor({ state: 'hidden', timeout: 1500 }).catch(() => {})
        }
      }
    }
  }
  signal.throwIfAborted()
  if (result) {
    video.duration = Math.round(result.duration * 1000) / 1000
    const title = videoText(result.caption, 360, true)
    if (title) video.caption = title
    const cues = result.subtitles.flatMap(({ seconds, text }) => {
      const safe = videoText(text, 100)
      return safe ? [{ seconds, text: safe }] : []
    })
    if (cues.length)
      video.subtitles =
        cues.length <= 30
          ? cues
          : Array.from({ length: 30 }, (_, i) => cues[Math.round((i * (cues.length - 1)) / 29)]!)
    if (result.samples.length) {
      video.times = result.samples.map((s) => s.seconds)
      return { kind: 'video', video, frames: result.samples.map((s) => Buffer.from(s.jpeg, 'base64')) }
    }
  }
  return vision
    ? { kind: 'unplayable', video, frames: [], captureIssue: result ? 'pixels' : 'player' }
    : { kind: 'unseenVideo', video, frames: [] }
}
