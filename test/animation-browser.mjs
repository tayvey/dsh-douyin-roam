import assert from 'node:assert/strict'
import { inflateSync } from 'node:zlib'
import { readVisual } from '../lib/media.js'

// Three synthetic 16×16 frames, solid red, green, blue. Use opaque CDN paths so
// a file extension (or a mislabeled Content-Type) cannot stand in for decoding.
const samples = {
  webp: Buffer.from(
    'UklGRrQAAABXRUJQVlA4WAoAAAACAAAADwAADwAAQU5JTQYAAAAAAAAAAABBTk1GKAAAAAAAAAAAAA8AAA8AAGQAAAJWUDhMDwAAAC8PwAMABxD9j/4HIqL/AQBBTk1GKAAAAAAAAAAAAA8AAA8AAGQAAAJWUDhMDwAAAC8PwAMAB9D/iP4HIqL/AQBBTk1GKAAAAAAAAAAAAA8AAA8AAGQAAAJWUDhMDwAAAC8PwAMABxDR//4HIqL/AQA=',
    'base64',
  ),
  gif: inflateSync(
    Buffer.from(
      'eJxz93SzsEwUYBBgmMjA8J8BgRV/sjBwAWkdIGYAyTMwHWRxFBjSiBWrr3gOGwxphN1XIq6BQxqxMlgDAPaYi8Y=',
      'base64',
    ),
  ),
  png: Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAIAAACQkWg2AAAACGFjVEwAAAADAAAAAM7tusAAAAAaZmNUTAAAAAAAAAAQAAAAEAAAAAAAAAAAAAEACgAAY0bPJQAAABdJREFUeJxj+M/AQBIiTfWohlENQ0oDAJD5/wH54fp4AAAAGmZjVEwAAAABAAAAEAAAABAAAAAAAAAAAAABAAoAAPg1JfEAAAAZZmRBVAAAAAJ4nGNg+M9AGhrVMKph+GoAAJHq/wHQreotAAAAGmZjVEwAAAADAAAAEAAAABAAAAAAAAAAAAABAAoAABWj9hgAAAAZZmRBVAAAAAR4nGNgYPhPIhrVMKph2GoAAJLb/wHnHcswAAAAAElFTkSuQmCC',
    'base64',
  ),
}
export async function checkAnimations(context) {
  const page = await context.newPage()
  try {
    await page.route('**/*', (route) => route.abort())
    await page.route('https://www.douyin.com/offline-stickers', (route) =>
      route.fulfill({ contentType: 'text/html', body: '<main class="componentsRightPanelwrapper"></main>' }),
    )
    await page.goto('https://www.douyin.com/offline-stickers')
    const read = (ref) => readVisual(page, ref, new AbortController().signal)
    for (const [i, [type, body]] of Object.entries(samples).entries()) {
      const url = 'https://offline.douyinpic.com/animation-' + i
      const ref = { message: '112', kind: i === 2 ? 'image' : 'sticker', ...(i === 1 && { quoted: '110' }) }
      await page.route(url, (route) =>
        route.fulfill({
          headers: { 'Access-Control-Allow-Origin': '*' },
          contentType: i === 1 ? 'application/octet-stream' : 'image/' + type,
          body,
        }),
      )
      await page.evaluate(
        async ({ url, ref }) => {
          const main = document.querySelector('main')
          main.innerHTML = '<div data-message-server-id="112"></div>'
          const row = main.firstChild
          if (ref.quoted) row.innerHTML = '<div class="MessageBoxRefContainerrefContainer"></div>'
          const box = ref.quoted ? row.firstChild : row
          const data = { url: { url_list: [url] } }
          const m = {
            serverId: ref.quoted || ref.message,
            type: 5,
            content: JSON.stringify(data),
            parsedContent: data,
          }
          box.__reactFiber$mock = { return: { memoizedProps: ref.quoted ? { refMessage: m } : { message: m } } }
          box.innerHTML =
            ref.kind === 'image'
              ? '<div class="MessageItemImageImageBox"><img class="commonMyImageimgReal"></div>'
              : '<div class="MessageItemEmojiemojiBox"><img class="MessageItemEmojiimage"></div>'
          const img = box.querySelector('img')
          img.src = url
          await img.decode()
        },
        { url, ref },
      )
      const part = await read(ref)
      assert.equal(part?.frames.length, 3, type + ' should yield all three frames')
      assert.equal(part.animated, true)
      assert.equal(!!part.quoted, !!ref.quoted)
      assert.equal(part.kind, ref.kind)
      const colors = await page.evaluate(
        async (frames) => {
          const ctx = document.createElement('canvas').getContext('2d', { willReadFrequently: true })
          const colors = []
          for (const data of frames) {
            const img = new Image()
            img.src = 'data:image/jpeg;base64,' + data
            await img.decode()
            ctx.drawImage(img, 0, 0)
            const rgb = [...ctx.getImageData(8, 8, 1, 1).data].slice(0, 3)
            colors.push(rgb.indexOf(Math.max(...rgb)))
          }
          return colors
        },
        part.frames.map((f) => f.toString('base64')),
      )
      assert.deepEqual(colors, [0, 1, 2], type)
      if (type === 'webp') {
        await page.evaluate(() => {
          const row = document.querySelector('[data-message-server-id]')
          const m = row.__reactFiber$mock.return.memoizedProps.message
          const fetchImage = (window.__fetch = window.fetch)
          window.fetch = async (...args) => {
            const response = await fetchImage(...args)
            m.serverId = '113'
            return response
          }
        })
        assert.equal(await read(ref), undefined, 'a recycled bubble cannot supply any frames')
        await page.evaluate(() => {
          document.querySelector(
            '[data-message-server-id]',
          ).__reactFiber$mock.return.memoizedProps.message.serverId = '112'
          window.fetch = window.__fetch
          delete window.__fetch
        })
      }
    }
    await page.evaluate(() => {
      window.ImageDecoder = undefined
    })
    const still = await read({ message: '112', kind: 'image' })
    assert.equal(still.frames.length, 1)
    assert.equal(still.animated, undefined)
    console.log('Passed animated WebP, quoted GIF and animated PNG frame order checks.')
  } finally {
    await page.close()
  }
}
