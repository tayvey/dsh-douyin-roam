import { setTimeout as wait } from 'node:timers/promises'
import type { Locator, Page } from 'playwright-core'
import { sharePage, videoText, watchAudience, type Audience, type TimedText } from './audience.js'
import type { MediaRef } from './media.js'
import { readSharePanel, shareStats, type ShareStats, type SummaryIssue } from './share.js'

type Clip = Extract<MediaRef, { kind: 'video' | 'share' }>
export type VideoInfo = Audience & {
  source: Clip['kind']
  quoted?: true
  caption?: string
  aiSummary?: string
  summaryIssue?: SummaryIssue
  stats?: ShareStats
  sampling?: { planned: number; captured: number; missed: number; duplicate: number; timedOut: boolean }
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
type Capture = {
  duration: number
  samples: Sample[]
  subtitles: TimedText[]
  caption?: string
  stats?: Record<string, unknown>
  sampling?: VideoInfo['sampling']
}
type Player = { item?: string; client?: string; vision: boolean; deadline?: number }

// This function is serialized into the player page. Never read a neighboring
// player (including preloaded recommendations) after a seek or a navigation.
async function capture({
  item,
  client,
  vision,
  deadline,
}: Player): Promise<Capture | 'loading' | 'reload' | undefined> {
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
    type Work = { awemeId: string; desc?: string; caption?: string; stats?: Record<string, unknown> }
    type Fiber = {
      return?: Fiber
      memoizedProps?: { awemeInfo?: Work; item?: Work }
    }
    const key = root && Object.keys(root).find((k) => k.startsWith('__reactFiber$'))
    let f = key && (root as unknown as Record<string, Fiber>)[key]
    for (let i = 0; f && i < 14; f = f.return, i++) {
      const a = f.memoizedProps?.awemeInfo
      if (a) return a
      if (f.memoizedProps?.item?.awemeId) return f.memoizedProps.item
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
  let sampling: Capture['sampling']
  if (vision) {
    // Let the shared player initialize its normal audience overlays before seeking.
    if (item && !v.paused) {
      await new Promise((resolve) => setTimeout(resolve, Math.min(450, duration * 100)))
      if (!current()) return 'loading'
    }
    v.pause()
    const count = 20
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
    const longShare = item && duration > 60
    const stop = Math.min(deadline ?? Infinity, Date.now() + (longShare ? count * 1440 : 6200))
    let missed = 0,
      duplicate = 0
    let unreadable = false
    const snapshot = () => {
      if (!ctx || !small || v.seeking || v.readyState < 2 || !Number.isFinite(v.currentTime)) return
      try {
        small.drawImage(v, 0, 0, 64, 48)
        const pixels = small.getImageData(0, 0, 64, 48).data
        const similar = signatures.some((prev) => {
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
        if (similar) {
          duplicate++
          return
        }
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
    // Split the widest remaining interval first. A partial result should
    // still represent the whole work, even on a slow segmented stream.
    const order = [0, count - 1]
    const gaps: [number, number][] = [[0, count - 1]]
    while (gaps.length) {
      gaps.sort(([a, b], [c, d]) => d - c - (b - a))
      const [start, end] = gaps.shift()!
      const mid = Math.round((start + end) / 2)
      order.push(mid)
      if (mid - start > 1) gaps.push([start, mid])
      if (end - mid > 1) gaps.push([mid, end])
    }
    let misses = 0
    // Near the end of a MediaSource stream the player can tear down its
    // source, preventing later seeks. Leave the terminal segment until last.
    if (longShare && src.startsWith('blob:')) order.push(...order.splice(1, 1))
    const maxMisses = longShare ? 4 : 2
    const retry: number[] = []
    for (const index of order) {
      if (unreadable || samples.length >= count || Date.now() >= stop || misses >= maxMisses) break
      if (!current()) return 'loading'
      const margin = Math.min(0.4, duration * 0.07)
      const target = margin + ((duration - 2 * margin) * index) / (count - 1)
      try {
        v.currentTime = target
      } catch {
        misses++
        missed++
        continue
      }
      const started = Date.now()
      const end = Math.min(stop, started + (longShare ? 3200 : 1200))
      let nudged = false
      while ((v.seeking || v.readyState < 2) && Date.now() < end) {
        if (longShare && !nudged && v.paused && Date.now() - started >= 700) {
          nudged = true
          v.muted = true
          void v.play().catch(() => {})
        }
        await new Promise((r) => setTimeout(r, 45))
        if (!current()) return longShare ? 'reload' : 'loading'
      }
      if (!current()) return longShare ? 'reload' : 'loading'
      if (nudged) v.pause()
      if (v.seeking || v.readyState < 2 || Math.abs(v.currentTime - target) > 0.25) {
        misses++
        missed++
        if (longShare && retry.length < 3 && !retry.includes(index)) {
          retry.push(index)
          order.push(index)
        }
        continue
      }
      misses = 0
      snapshot()
    }
    // A freshly mounted player may expose a blank canvas at time zero
    // before the first decoded frame. Keep it only if playback also fails.
    const blankStart = initial?.seconds === 0 && firstPixels?.every((v, i) => i % 4 === 3 || v === 0)
    if (initial && firstPixels && !samples.length && !blankStart) {
      samples.push(initial)
      signatures.push(firstPixels)
    }
    // On a non-seekable share, sample normal muted playback within the same
    // time budget. Only record timestamps actually observed on this player.
    if (item && misses >= 2 && !unreadable && Date.now() < stop && current()) {
      const playbackEnd = Math.min(stop, Date.now() + 6200)
      v.muted = true
      void v.play().catch(() => {})
      const interval = Math.min(600, Math.max(100, (duration * 1000) / count))
      while (samples.length < count && !unreadable && Date.now() < playbackEnd && !v.ended) {
        await new Promise((resolve) =>
          setTimeout(resolve, Math.min(playbackEnd - Date.now(), samples.length ? interval : 80)),
        )
        if (!current()) return 'loading'
        snapshot()
        if (v.paused || v.error) break
      }
      v.pause()
    }
    if (initial && !samples.length) samples.push(initial)
    sampling = { planned: count, captured: samples.length, missed, duplicate, timedOut: Date.now() >= stop }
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
  const { diggCount, commentCount, collectCount, shareCount } = info?.stats ?? {}
  return {
    duration,
    samples: samples.sort((a, b) => a.seconds - b.seconds),
    subtitles,
    caption,
    sampling,
    stats: { diggCount, commentCount, collectCount, shareCount },
  }
}

async function sample(page: Page, source: Player, signal: AbortSignal) {
  const deadline = Date.now() + 42000
  let end = Date.now() + 8000
  let retried = false
  do {
    signal.throwIfAborted()
    const result = await page.evaluate(capture, { ...source, deadline })
    if (result === 'reload') {
      if (retried) return
      retried = true
      end = Math.min(deadline, Date.now() + 5500)
    } else if (result !== 'loading') return result
    await wait(160, undefined, { signal })
  } while (Date.now() < end)
}

// The same work may have an AI button in the feed but none on /video/.
// Keep a verified player available while checking the other view. Never mix
// results from a tab which has advanced to another work.
async function readSharedClip(
  page: Page,
  item: string,
  video: VideoInfo,
  signal: AbortSignal,
  vision: boolean,
) {
  const views: { player: Page; audience: ReturnType<typeof watchAudience> }[] = []
  const valid = (p: Page) => !p.isClosed() && sharePage(new URL(p.url()), item)
  const close = () => {
    for (const { player } of views) void player.close().catch(() => {})
  }
  signal.addEventListener('abort', close, { once: true })
  video.summaryIssue = 'page'
  try {
    const detail = '/video/' + item
    for (const path of ['/jingxuan?modal_id=' + item, '/?modal_id=' + item, detail]) {
      signal.throwIfAborted()
      if (
        path === detail &&
        views.some(({ player }) => valid(player) && new URL(player.url()).pathname === detail)
      )
        continue
      const player = await page
        .context()
        .newPage()
        .catch(() => undefined)
      if (!player) {
        signal.throwIfAborted()
        break
      }
      const audience = watchAudience(player, item)
      views.push({ player, audience })
      signal.throwIfAborted()
      const panel = await player
        .goto('https://www.douyin.com' + path, {
          waitUntil: 'domcontentloaded',
          timeout: path === detail ? 12000 : 9000,
        })
        .then(() => readSharePanel(player, item, signal))
        .catch(() => undefined)
      signal.throwIfAborted()
      if (!valid(player)) continue
      if (panel) {
        Object.assign(video, panel)
        if (panel.aiSummary) {
          delete video.summaryIssue
          break
        }
        // A real but unusable answer or Q&A is not a missing entrance.
        if (panel.summaryIssue !== 'entry') break
      }
    }
    const until = Date.now() + 4500
    let result: Capture | undefined
    const sampleFrames = vision && !video.aiSummary
    for (const { player } of [...views].reverse()) {
      if (!valid(player)) continue
      const part = await sample(player, { item, vision: sampleFrames }, signal).catch(() => undefined)
      signal.throwIfAborted()
      if (!part || !valid(player)) continue
      result ??= part
      if (!sampleFrames || part.samples.length) {
        result = part
        break
      }
    }
    while (
      Date.now() < until &&
      views.some(({ player }) => valid(player)) &&
      !views.some(({ player, audience }) => valid(player) && audience.ready())
    )
      await wait(120, undefined, { signal })
    for (const { player, audience } of views) {
      if (valid(player)) Object.assign(video, audience.result(result?.duration))
    }
    return result
  } catch {
    signal.throwIfAborted()
  } finally {
    signal.removeEventListener('abort', close)
    await Promise.all(
      views.map(({ player, audience }) => {
        audience.close()
        return player.close().catch(() => {})
      }),
    )
  }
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
    result = await readSharedClip(page, ref.item, video, signal, vision)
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
    if (result.sampling) video.sampling = result.sampling
    const stats = shareStats(result.stats)
    if (stats && ref.kind === 'share') video.stats = { ...video.stats, ...stats }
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
  return vision && !video.aiSummary
    ? { kind: 'unplayable', video, frames: [], captureIssue: result ? 'pixels' : 'player' }
    : { kind: 'unseenVideo', video, frames: [] }
}
