import { strict as assert } from 'node:assert'
import { latest } from '../lib/browser.js'

// Synthetic WebP and WebM, recorded and decoded entirely by the offline browser.
export async function checkMedia(channel, page, uid, account) {
  const videoUrl = await page.evaluate(async () => {
    const canvas = document.createElement('canvas')
    canvas.width = 160
    canvas.height = 96
    const ctx = canvas.getContext('2d')
    const draw = (color) => {
      ctx.fillStyle = color
      ctx.fillRect(0, 0, 160, 96)
    }
    draw('red')
    window.photo = canvas.toDataURL('image/webp')
    const stream = canvas.captureStream(16)
    const recorder = new MediaRecorder(stream, { mimeType: 'video/webm;codecs=vp8' })
    const chunks = []
    recorder.ondataavailable = (e) => chunks.push(e.data)
    const done = new Promise((resolve) => (recorder.onstop = resolve))
    recorder.start()
    for (const color of ['red', 'lime', 'blue']) {
      for (let i = 0; i < 8; i++) {
        draw(color)
        await new Promise((resolve) => setTimeout(resolve, 70))
      }
    }
    recorder.stop()
    await done
    stream.getTracks().forEach((t) => t.stop())
    window.movie = URL.createObjectURL(new Blob(chunks, { type: 'video/webm' }))
    return window.movie
  })
  const prepare = async (type, client) => {
    await page.evaluate(
      ({ type, client }) => {
        window.add((window.i = (window.i ?? 100) + 1), '', false)
        const node = document.querySelector('[data-message-server-id]')
        const { message } = node.__reactFiber$mock.return.memoizedProps
        Object.assign(message, {
          type,
          clientId: client,
          content: JSON.stringify({ itemId: '123456789123456789' }),
        })
        node.innerHTML = '<img class="semi-avatar" src="data:,">'
        if (type === 27) {
          node.insertAdjacentHTML(
            'beforeend',
            '<div class="MessageItemImageImageBox"><img class="commonMyImageimgReal MessageItemImageImage"></div>',
          )
          node.querySelector('.MessageItemImageImage').src = window.photo
        }
        if (type === 30) {
          const box = document.createElement('div')
          box.className = 'MessageItemVideovideoBox'
          box.innerHTML =
            '<img class="commonMyImageimgReal MessageItemVideopostImage"><img class="commonMyImageimgReal MessageItemVideoplayIcon">'
          if (client !== 'broken') box.firstChild.src = window.photo
          box.onclick = () => {
            const preview = document.createElement('div')
            preview.className = 'commonFavoriteMediaPreviewpreview'
            preview.dataset.previewId = client === 'broken' ? client : 'video-client'
            preview.innerHTML =
              '<video muted></video><button class="commonFavoriteMediaPreviewclose">关闭</button>'
            preview.querySelector('button').onclick = () => preview.remove()
            document.body.prepend(preview)
            const v = preview.querySelector('video')
            v.src = client === 'broken' ? 'data:video/webm;base64,AAAA' : window.movie
            v.onloadedmetadata = () => {
              if (!Number.isFinite(v.duration)) v.currentTime = 100
            }
          }
          node.append(box)
        }
      },
      { type, client },
    )
    const rows = await channel.read(uid)
    const ref = rows.at(-1).media
    assert.ok(ref)
    return (anchor = latest(rows)) => channel.media(uid, ref, anchor, new AbortController().signal)
  }
  const colors = (result) =>
    page.evaluate(
      async (images) =>
        Promise.all(
          images.map(async (data) => {
            const img = new Image()
            img.src = 'data:image/jpeg;base64,' + data
            await img.decode()
            const ctx = document.createElement('canvas').getContext('2d')
            ctx.drawImage(img, 0, 0)
            const rgb = [...ctx.getImageData(8, 8, 1, 1).data].slice(0, 3)
            return rgb.indexOf(Math.max(...rgb))
          }),
        ),
      result.frames.map((b) => b.toString('base64')),
    )
  const photo = await prepare(27)
  await assert.rejects(photo('stale'), /原单聊或媒体消息/)
  const picture = await photo()
  assert.equal(picture.kind, 'image')
  assert.deepEqual(await colors(picture), [0])
  const video = await (await prepare(30, 'video-client'))()
  assert.equal(video.kind, 'video')
  assert.deepEqual(await colors(video), [0, 1, 2])
  assert.equal(await page.locator('.commonFavoriteMediaPreviewpreview').count(), 0)
  const wrong = await (await prepare(30, 'different-video'))()
  assert.equal(wrong.kind, 'cover')
  assert.deepEqual(await colors(wrong), [0])
  const broken = await prepare(30, 'broken')
  assert.equal(await broken(), undefined)
  assert.equal(await page.locator('.commonFavoriteMediaPreviewpreview').count(), 0)
  const audio = await prepare(17)
  assert.equal((await channel.read(uid)).at(-1).media.kind, 'audio')
  assert.equal(await audio(), undefined)
  await assert.rejects(photo(), /原单聊或媒体消息/)
  const context = page.context()
  const count = context.pages().length
  await context.route('https://www.douyin.com/video/123456789123456789', (route) =>
    route.fulfill({
      contentType: 'text/html',
      body:
        '<div data-e2e-vid="123456789123456789"><video muted src="' +
        videoUrl +
        '" onloadedmetadata="if(!isFinite(this.duration))this.currentTime=100"></video></div><div data-e2e-vid="9999999"><video></video></div>',
    }),
  )
  const share = await (await prepare(8))()
  assert.equal(share.kind, 'video')
  assert.deepEqual(await colors(share), [0, 1, 2])
  assert.equal(context.pages().length, count)
  const posterUrl = 'https://offline.douyinpic.com/example.webp'
  const webp = Buffer.from((await page.evaluate(() => window.photo)).split(',')[1], 'base64')
  await context.route(posterUrl, (route) =>
    route.fulfill({
      headers: { 'Access-Control-Allow-Origin': '*' },
      contentType: 'image/webp',
      body: webp,
    }),
  )
  await context.route('https://www.douyin.com/video/123456789123456789', (route) => route.abort())
  const cover = await prepare(8)
  await page.evaluate((url) => {
    const row = document.querySelector('[data-message-server-id]')
    row.innerHTML =
      '<div class="MessageItemShareAwemecontainer"><img class="commonMyImageimgReal"><div><img class="commonMyImageimgReal" src="data:,"></div></div>'
    row.querySelector('img').src = url
  }, posterUrl)
  const poster = await cover()
  assert.equal(poster.kind, 'cover')
  assert.deepEqual(await colors(poster), [0])
  assert.equal(context.pages().length, count)
  // A recalled earlier item must invalidate a reply even if the trailing question is unchanged.
  const original = (await channel.read(uid)).at(-1).media
  await page.evaluate(() => window.add(++window.i, '看过吗', false))
  const anchor = latest(await channel.read(uid))
  const clicks = await page.evaluate(() => window.clicks)
  let prepared = false
  assert.equal(
    await channel.send(
      uid,
      account,
      anchor,
      '不该发送',
      () => true,
      async () => {
        prepared = true
        await page.evaluate((message) => {
          const node = document.querySelector('[data-message-server-id="' + message + '"]')
          node.__reactFiber$mock.return.memoizedProps.message.isRecalled = true
        }, original.message)
      },
      [original],
    ),
    false,
  )
  assert.equal(prepared, true)
  assert.equal(latest(await channel.read(uid)), anchor)
  assert.equal(await page.evaluate(() => window.clicks), clicks)
  assert.equal((await page.locator('[contenteditable]').innerText()).trim(), '')
  console.log('Passed offline image, video preview, mismatched player and shared video checks.')
}
