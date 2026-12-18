import { strict as assert } from 'node:assert'
import { latest, quoteKey } from '../lib/browser.js'
import { checkVoice } from './voice-browser.mjs'
import { checkAnimations } from './animation-browser.mjs'

// Synthetic WebP and WebM, recorded and decoded entirely by the offline browser.
export async function checkMedia(channel, page, uid, account) {
  await checkAnimations(page.context())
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
          content: JSON.stringify({ itemId: '123456789123456789', content_title: '卡片里的文字 #风景' }),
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
          if (client !== 'broken' && client !== 'fallback') box.firstChild.src = window.photo
          box.onclick = () => {
            const preview = document.createElement('div')
            preview.className = 'commonFavoriteMediaPreviewpreview'
            preview.dataset.previewId = client === 'broken' ? client : 'video-client'
            preview.innerHTML =
              '<video muted></video><button class="commonFavoriteMediaPreviewclose">关闭</button>'
            preview.querySelector('button').onclick = () => preview.remove()
            document.body.prepend(preview)
            if (client === 'fallback') {
              preview.querySelector('video').outerHTML =
                '<div class="ErrorBoundaryFallbackfallback"><button>刷新重试</button></div>'
              preview.querySelector('.ErrorBoundaryFallbackfallback button').onclick = () =>
                (window.retried = true)
              return
            }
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
    return (anchor = latest(rows), vision = true, signal = new AbortController().signal) =>
      channel.media(uid, ref, anchor, signal, vision)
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
  assert.equal(video.video.source, 'video')
  assert.equal(video.video.comments, undefined)
  assert.equal(video.video.danmaku, undefined)
  assert.equal(video.video.times.length, 3)
  assert.ok(video.video.times[0] < video.video.times[1] && video.video.times[1] < video.video.times[2])
  assert.deepEqual(await colors(video), [0, 1, 2])
  assert.equal(await page.locator('.commonFavoriteMediaPreviewpreview').count(), 0)
  const wrong = await (await prepare(30, 'different-video'))()
  assert.equal(wrong.kind, 'cover')
  assert.deepEqual(await colors(wrong), [0])
  const broken = await prepare(30, 'broken')
  assert.equal((await broken()).kind, 'unplayable')
  assert.equal(await page.locator('.commonFavoriteMediaPreviewpreview').count(), 0)
  const fallback = await prepare(30, 'fallback')
  const before = Date.now()
  assert.equal((await fallback()).kind, 'unplayable')
  assert.ok(Date.now() - before < 6000)
  assert.equal(await page.evaluate(() => window.retried), undefined)
  assert.equal(await page.locator('.commonFavoriteMediaPreviewpreview').count(), 0)
  const audio = await prepare(17)
  assert.equal((await channel.read(uid)).at(-1).media.kind, 'audio')
  assert.equal(await audio(), undefined)
  await checkVoice(channel, page, uid)
  await assert.rejects(photo(), /原单聊或媒体消息/)
  const context = page.context()
  const count = context.pages().length
  const item = '123456789123456789'
  const videoPath = 'https://www.douyin.com/video/' + item
  const comments = '/aweme/v1/web/comment/list/?aweme_id=' + item
  const reactions = '/aweme/v1/web/danmaku/get_v2/?group_id=' + item + '&item_id=' + item
  await context.route(
    (url) =>
      url.origin === 'https://www.douyin.com' && [comments, reactions].includes(url.pathname + url.search),
    (route) => {
      const data = route.request().url().includes('comment/list')
        ? { comments: [{ aweme_id: item, reply_id: '0', status: 1, text: '蓝色最好看', digg_count: 123 }] }
        : { danmaku_list: [{ item_id: item, offset_time: 500, status: 1, text: '马上变绿了', digg_count: 42 }] }
      return route.fulfill({ json: { status_code: 0, ...data } })
    },
  )
  let layout = 'feed'
  const seeks = []
  const modal = 'https://www.douyin.com/?modal_id=' + item
  const feedModal = 'https://www.douyin.com/jingxuan?modal_id=' + item
  const aiClicks = []
  await context.exposeFunction('recordAI', (from) => aiClicks.push(from))
  await context.route(feedModal, (route) => {
    if (layout === 'redirect-no-entry') return route.fulfill({ status: 302, headers: { location: videoPath } })
    if (
      !['toolbar-first', 'toolbar-second', 'toolbar-tab-fallback', 'missing-ai', 'wrong-sidebar'].includes(
        layout,
      )
    )
      return route.abort()
    return route.fulfill({
      contentType: 'text/html; charset=utf-8',
      body: `
      <div data-e2e="feed-active-video" data-e2e-vid="${item}">
        <button class="ai-douyin-entry">AI</button>
        <div role="tablist"><button role="tab" id="semiTabcomment" aria-selected="true">评论</button>
        <button role="tab" data-tabkey="ai_card" aria-selected="false">AI</button></div>
      </div>
      <script>
      const root=document.querySelector('div'), entry=root.querySelector('button'),tab=root.querySelector('[data-tabkey]')
      const work={awemeId:'${item}',desc:'入口页文案',stats:{diggCount:21}}
      root.__reactFiber$mock={memoizedProps:{item:work}}
      fetch('${comments}')
      fetch('${reactions}')
      const mode='${layout}'
      if(mode==='toolbar-first')tab.parentElement.prepend(tab)
      if(mode==='wrong-sidebar')tab.__reactFiber$mock={memoizedProps:{item:{awemeId:'9999999'}}}
      if(mode==='missing-ai'){entry.remove();tab.remove()}
      entry.onclick=()=>{window.recordAI('toolbar');if(mode!=='toolbar-tab-fallback')summary()}
      tab.onclick=()=>{window.recordAI('tab');summary()}
      function summary(){
        tab.setAttribute('aria-selected','true')
        root.insertAdjacentHTML('beforeend','<div class="flower-chat-panel"><div class="round-answer flower-selection-answer"><p class="summary-paragraph">这条作品解释了蒸汽机的构造。</p><p class="summary-paragraph">00:22 气缸活塞实现往复</p><div class="a2ui-reference-notice">以上内容由AI生成</div></div></div>')
        const video=document.createElement('video')
        video.src='${videoUrl}'
        video.muted=true
        video.onloadedmetadata=()=>{if(!isFinite(video.duration))video.currentTime=100}
        root.append(video)
      }
      </script>`,
    })
  })
  await context.route(modal, (route) => {
    if (!layout.startsWith('ai') && layout !== 'redirect-no-entry') return route.abort()
    return route.fulfill({
      contentType: 'text/html; charset=utf-8',
      body: `
    <div data-e2e="feed-active-video" data-e2e-vid="${item}">
      <video muted src="${videoUrl}" onloadedmetadata="if(!isFinite(this.duration))this.currentTime=100"></video>
      <button data-e2e="feed-comment-icon" onclick="fetch('${comments}')">评论</button>
    </div>
    <div data-e2e-vid="9999999"><button class="ai-douyin-entry">错误入口</button></div>
    <script>
    const root=document.querySelector('div')
    const mode='${layout}'
    const work={awemeId:'${item}',stats:{diggCount:32000,commentCount:1359,collectCount:4452,shareCount:52000}}
    root.__reactFiber$mock={memoizedProps:{item:work}}
    fetch('${reactions}')
    if(mode==='ai-chat') {
      root.insertAdjacentHTML('beforeend','<div class="flower-chat-panel"><div class="round-answer"><div class="chat-markdown-assistant">以前询问的无关内容</div><div class="a2ui-reference-notice">以上内容由AI生成</div></div></div>')
    }
    if(mode==='ai-sidebar'||mode==='ai-inert') {
      root.querySelector('[data-e2e="feed-comment-icon"]').onclick=()=>{
        fetch('${comments}')
        const tab=document.createElement('button')
        tab.setAttribute('role','tab')
        tab.setAttribute('aria-selected','false')
        tab.id='semiTabai_card'
        tab.onclick=()=>{
          tab.setAttribute('aria-selected','true')
          root.insertAdjacentHTML('beforeend','<div class="flower-chat-panel"><div class="round-answer flower-selection-answer"><div class="chat-markdown-assistant">侧栏中这条视频的内容总结</div><div class="a2ui-reference-notice">以上内容由AI生成</div></div></div>')
        }
        root.append(tab)
      }
    }
    if(mode==='ai-open') {
      root.insertAdjacentHTML('beforeend','<div class="flower-chat-panel"><div class="round-answer flower-selection-answer"><div class="chat-markdown-assistant">骑车沿桥面回到入口，展示了车道的走向。</div><div class="a2ui-reference-notice">以上内容由AI生成，仅供参考</div></div></div>')
    }
    setTimeout(()=>{
      if(mode==='ai-sidebar')return
      const entry=document.createElement('button')
      entry.className='ai-douyin-entry'
      entry.__reactFiber$mock={return:{memoizedProps:{awemeInfo:work}}}
      entry.onclick=()=>{
        if(mode==='ai-inert'||mode==='ai-timeout')return
        if(mode==='ai-open') return root.querySelector('.flower-chat-panel').remove()
        root.insertAdjacentHTML('beforeend','<div class="flower-chat-panel"><div class="round-answer"><p class="summary-paragraph">${['ai', 'ai-late', 'redirect-no-entry'].includes(layout) ? '这是作品的有效内容总结' : '生成失败，请稍后再试'}</p><p>推荐提问</p><span class="a2ui-reference-notice">以上内容由AI生成</span></div></div>')
        if('${layout}'==='ai-switch') work.awemeId='9999999'
      }
      root.append(entry)
    },mode==='ai-late'?3200:300)
    </script>`,
    })
  })
  await context.exposeFunction('recordSample', (seconds) => seeks.push(seconds))
  await context.route(videoPath, (route) => {
    const attrs =
      layout === 'feed' ? 'data-e2e-vid="' + item + '"' : 'class="video-detail-container video_' + item + '"'
    return route.fulfill({
      contentType: 'text/html; charset=utf-8',
      body: `
    <div ${attrs}><video muted src="${videoUrl}" onloadedmetadata="if(!isFinite(this.duration))this.currentTime=100"></video></div>
    <div data-e2e-vid="9999999"><video></video></div>
    <script>
    const main=document.querySelector('video')
    main.parentElement.__reactFiber$mock={memoizedProps:{awemeInfo:{awemeId:'${layout === 'foreign' ? '9999999' : item}',desc:'作品文案 @某某 #色彩',stats:{diggCount:32000,commentCount:1359,collectCount:4452,shareCount:52000}}}}
    const mode='${layout}'
    if(mode==='detail-ai'||mode==='missing-ai') {
      const sidebar=document.createElement('aside')
      sidebar.innerHTML='<button role="tab" id="semiTabai_card" aria-selected="true">AI</button><div class="flower-chat-panel"><div class="round-answer flower-selection-answer"><div class="chat-markdown-assistant">塔克拉玛干沙漠洪水后，绿植复苏并带来丰富的夜间生物。</div><div class="a2ui-reference-notice">以上内容由AI生成</div></div></div>'
      document.body.append(sidebar)
    }
    if (mode==='restricted') {
      CanvasRenderingContext2D.prototype.getImageData = () => {throw new DOMException('not readable','SecurityError')}
    }
    if (mode==='lazy') {
      // Some players do not load their first frame until muted playback starts.
      main.removeAttribute('src')
      main.muted=false
      main.play=async function(){
        if (!this.muted) throw new Error('must start muted')
        if (!this.src) this.src='${videoUrl}'
      }
    }
    if (['noseek','drift','changed','rebind'].includes(mode)) {
      const proto=HTMLMediaElement.prototype
      const time=Object.getOwnPropertyDescriptor(proto,'currentTime')
      const duration=Object.getOwnPropertyDescriptor(proto,'duration')
      // WebM recordings first seek to the end to discover their duration.
      // Put a non-seekable fixture at the beginning before freezing its controls.
      if (mode==='noseek') main.addEventListener('durationchange',()=>{
        if (Number.isFinite(duration.get.call(main))) time.set.call(main,0)
      })
      let sought=false
      Object.defineProperties(main,{
        duration:{get(){return duration.get.call(this)+(mode==='drift' && sought ? 0.01 : 0)}},
        currentTime:{get(){return time.get.call(this)},set(t){
          if(!Number.isFinite(duration.get.call(this))) return time.set.call(this,t)
          sought=true
          if(mode==='noseek') throw new DOMException('cannot seek','InvalidStateError')
          if(mode==='changed') this.parentElement.__reactFiber$mock.memoizedProps.awemeInfo.awemeId='9999999'
          if(mode==='rebind') this.replaceWith(this.cloneNode(true))
          time.set.call(this,t)
        }}
      })
    }
    if (mode==='slow') {
      // The first seek resets a segmented stream. Two later seeks take
      // longer than the old 1.2 second limit. Each timestamp has its own color.
      let src='blob:initial', current=0, ready=0, jumps=0
      const draw=CanvasRenderingContext2D.prototype.drawImage
      CanvasRenderingContext2D.prototype.drawImage=function(image,...args){
        if(image!==main)return draw.call(this,image,...args)
        this.fillStyle='hsl('+current*0.72+' 95% 50%)'
        this.fillRect(...args)
      }
      main.play=async()=>{}
      Object.defineProperties(main,{
        duration:{get:()=>455},currentSrc:{get:()=>src},videoWidth:{get:()=>160},videoHeight:{get:()=>96},
        seeking:{get:()=>Date.now()<ready},readyState:{get:()=>Date.now()<ready?1:4},
        currentTime:{get:()=>current,set(t){
          current=t
          jumps++
          if(jumps===1){src='blob:reloaded';ready=Date.now()+250}
          if(jumps===3||jumps===4)ready=Date.now()+1450
        }}
      })
    }
    if (mode==='long') {
      // Stretch the synthetic clip's time axis while still decoding real WebM pixels.
      const media=HTMLMediaElement.prototype
      const time=Object.getOwnPropertyDescriptor(media,'currentTime')
      const duration=Object.getOwnPropertyDescriptor(media,'duration')
      Object.defineProperties(main,{
        duration:{get(){return Number.isFinite(duration.get.call(this)) ? 240 : Infinity}},
        currentTime:{get(){return 240*time.get.call(this)/duration.get.call(this)},set(t){
          const d=duration.get.call(this)
          if(!Number.isFinite(d))return time.set.call(this,t)
          window.recordSample(t)
          time.set.call(this,t*d/240)
        }}
      })
    }
    const track=main.addTextTrack('subtitles','中文','zh')
    track.addCue(new VTTCue(0.1,0.4,'开头是红色'))
    fetch('${comments}')
    setTimeout(()=>fetch('${reactions}'),250)
    </script>`,
    })
  })
  const inspectShare = await prepare(8)
  const share = await inspectShare()
  assert.equal(share.kind, 'video')
  assert.deepEqual(await colors(share), [0, 1, 2])
  assert.equal(share.video.sampling.planned, 20)
  assert.ok(share.frames.length < 20)
  assert.equal(context.pages().length, count)
  layout = 'detail'
  const detail = await inspectShare()
  assert.equal(detail.kind, 'video')
  assert.deepEqual(await colors(detail), [0, 1, 2])
  const text = await inspectShare(undefined, false)
  assert.equal(text.kind, 'unseenVideo')
  assert.equal(text.frames.length, 0)
  for (const part of [share, detail, text]) {
    assert.equal(part.video.caption, '作品文案 #色彩')
    assert.deepEqual(part.video.comments, ['蓝色最好看'])
    assert.deepEqual(part.video.danmaku, [{ seconds: 0.5, text: '马上变绿了' }])
    assert.deepEqual(part.video.subtitles, [{ seconds: 0.1, text: '开头是红色' }])
  }
  layout = 'long'
  const long = await inspectShare()
  assert.equal(long.video.duration, 240)
  assert.equal(seeks.length, 20)
  assert.equal(long.video.sampling.planned, 20)
  assert.ok(seeks[0] < 1 && seeks.at(-1) > 239 && seeks[1] > 110 && seeks[1] < 130)
  assert.deepEqual(await colors(long), [0, 1, 2])
  assert.equal(long.video.sampling.duplicate, 17)
  assert.ok(
    seeks.slice(0, 5).some((t) => t > 45 && t < 80) && seeks.slice(0, 5).some((t) => t > 160 && t < 200),
  )
  layout = 'slow'
  const slow = await inspectShare()
  assert.equal(slow.video.duration, 455)
  assert.equal(slow.frames.length, 20)
  assert.equal(slow.video.sampling.planned, 20)
  assert.equal(slow.video.sampling.missed, 0)
  assert.ok(slow.video.times[0] < 1 && slow.video.times.at(-1) > 454)
  assert.ok(slow.video.times.slice(1).every((t, i) => t - slow.video.times[i] < 25))
  layout = 'ai'
  for (const vision of [true, false]) {
    const ai = await inspectShare(undefined, vision)
    assert.equal(ai.video.aiSummary, '这是作品的有效内容总结')
    assert.deepEqual(ai.video.stats, { 点赞: 32000, 评论: 1359, 收藏: 4452, 分享: 52000 })
    assert.deepEqual(ai.video.comments, ['蓝色最好看'])
    assert.equal(ai.video.danmaku.length, 1)
    assert.equal(ai.video.sampling, undefined)
    assert.deepEqual(ai.frames, [])
  }
  for (layout of ['toolbar-first', 'toolbar-second', 'toolbar-tab-fallback']) {
    aiClicks.length = 0
    const ai = await inspectShare()
    assert.deepEqual(aiClicks, layout === 'toolbar-tab-fallback' ? ['toolbar', 'tab'] : ['toolbar'])
    assert.match(ai.video.aiSummary, /蒸汽机.*\n00:22 气缸活塞/)
    assert.equal(ai.frames.length, 0)
    assert.equal(ai.video.sampling, undefined)
  }
  layout = 'redirect-no-entry'
  const recovered = await inspectShare()
  assert.equal(recovered.video.aiSummary, '这是作品的有效内容总结')
  assert.equal(recovered.video.summaryIssue, undefined)
  assert.equal(recovered.video.sampling, undefined)
  assert.deepEqual(recovered.video.comments, ['蓝色最好看'])
  assert.equal(recovered.video.caption, '作品文案 #色彩')
  layout = 'missing-ai'
  const alternate = await inspectShare()
  assert.match(alternate.video.aiSummary, /塔克拉玛干/)
  assert.equal(alternate.frames.length, 0)
  layout = 'wrong-sidebar'
  aiClicks.length = 0
  const rejected = await inspectShare()
  assert.deepEqual(aiClicks, [])
  assert.equal(rejected.video.aiSummary, undefined)
  assert.deepEqual(await colors(rejected), [0, 1, 2])
  assert.equal(context.pages().length, count)
  for (layout of ['ai-failed', 'ai-switch', 'ai-chat', 'ai-timeout']) {
    const fallback = await inspectShare()
    assert.equal(fallback.video.aiSummary, undefined)
    assert.equal(
      fallback.video.summaryIssue,
      { 'ai-failed': 'unusable', 'ai-switch': 'entry', 'ai-chat': 'ambiguous', 'ai-timeout': 'timeout' }[
        layout
      ],
    )
    assert.deepEqual(await colors(fallback), [0, 1, 2])
  }
  for (layout of ['ai-sidebar', 'ai-inert']) {
    const sidebar = await inspectShare()
    assert.equal(sidebar.video.aiSummary, '侧栏中这条视频的内容总结')
    assert.deepEqual(sidebar.video.comments, ['蓝色最好看'])
    assert.equal(sidebar.video.summaryIssue, undefined)
    assert.equal(sidebar.frames.length, 0)
  }
  layout = 'ai-open'
  const opened = await inspectShare()
  assert.equal(opened.video.aiSummary, '骑车沿桥面回到入口，展示了车道的走向。'.normalize('NFKC'))
  assert.equal(opened.frames.length, 0)
  layout = 'ai-late'
  const late = await inspectShare()
  assert.equal(late.video.aiSummary, '这是作品的有效内容总结')
  assert.equal(late.frames.length, 0)
  layout = 'detail-ai'
  const directSummary = await inspectShare()
  assert.equal(
    directSummary.video.aiSummary,
    '塔克拉玛干沙漠洪水后，绿植复苏并带来丰富的夜间生物。'.normalize('NFKC'),
  )
  assert.equal(directSummary.video.summaryIssue, undefined)
  assert.deepEqual(directSummary.frames, [])
  assert.equal(directSummary.video.sampling, undefined)
  assert.deepEqual(directSummary.video.stats, { 点赞: 32000, 评论: 1359, 收藏: 4452, 分享: 52000 })
  assert.deepEqual(directSummary.video.comments, ['蓝色最好看'])
  assert.deepEqual(directSummary.video.danmaku, [{ seconds: 0.5, text: '马上变绿了' }])
  for (layout of ['noseek', 'drift', 'rebind', 'lazy']) {
    const result = await inspectShare()
    assert.equal(result.kind, 'video', layout)
    assert.deepEqual(await colors(result), [0, 1, 2], layout)
    assert.equal(result.frames.length, result.video.times.length)
    assert.deepEqual(
      result.video.times,
      [...result.video.times].sort((a, b) => a - b),
    )
  }
  layout = 'restricted'
  const blocked = await inspectShare()
  assert.equal(blocked.captureIssue, 'pixels')
  assert.deepEqual(blocked.frames, [])
  assert.equal(blocked.video.times, undefined)
  assert.deepEqual(blocked.video.comments, ['蓝色最好看'])
  assert.equal(blocked.video.caption, '作品文案 #色彩')
  layout = 'changed'
  const changed = await inspectShare()
  assert.equal(changed.frames.length, 0)
  assert.equal(changed.video.subtitles, undefined)
  layout = 'foreign'
  const foreign = await inspectShare()
  assert.equal(foreign.kind, 'unplayable')
  assert.equal(foreign.captureIssue, 'player')
  assert.equal(foreign.video.caption, '卡片里的文字 #风景')
  assert.equal(foreign.video.subtitles, undefined)
  layout = 'detail'
  const ctrl = new AbortController()
  const opening = context.waitForEvent('page')
  const cancelled = inspectShare(undefined, true, ctrl.signal)
  await opening
  ctrl.abort()
  await assert.rejects(cancelled)
  assert.equal(context.pages().length, count)
  console.log(
    'Passed share detail, timed subtitles, comments, danmaku, text-only model, wrong player and cancellation checks.',
  )
  // The virtual list need not contain the original. Use the quotation's own
  // player and thumbnail, never the avatar or the adjacent unquoted message.
  const quote = async (type) => {
    await page.evaluate((type) => {
      window.add(++window.i, '我给你发的这个你看了没有', false)
      const row = document.querySelector('[data-message-server-id]')
      const m = row.__reactFiber$mock.return.memoizedProps.message
      const original = String(9100000000000000000n + BigInt(window.i))
      m.referenceInfo = {
        referenced_message_id: { toString: () => original },
        ref_message_type: { toString: () => String(type) },
        referenced_message_status: 0,
      }
      const refMessage = {
        ...m,
        serverId: original,
        type,
        refMessageStatus: 0,
        isRefMessage: true,
        visible: true,
        currentMessage: { serverId: m.serverId, conversationId: m.conversationId },
        clientId: 'reference-video',
        parsedContent: { itemId: '123456789123456789', text: '被引用的文字' },
      }
      const box = document.createElement('div')
      box.className = 'MessageBoxRefContainerrefContainer'
      box.__reactFiber$mock = { return: { memoizedProps: { refMessage } } }
      const name = type === 27 ? 'Image' : type === 30 ? 'Video' : 'ShareAweme'
      box.innerHTML =
        '<div class="MessageItem' +
        name +
        'refPreview"><img class="commonMyImageimgReal MessageItem' +
        name +
        'refImage"><img class="commonMyImageimgReal" src="data:,"></div>'
      box.querySelector('img').src = window.photo
      if (type === 30)
        box.firstChild.onclick = () => {
          const preview = document.createElement('div')
          preview.className = 'commonFavoriteMediaPreviewpreview'
          preview.dataset.previewId = refMessage.clientId
          preview.innerHTML =
            '<video muted></video><button class="commonFavoriteMediaPreviewclose">关闭</button>'
          preview.querySelector('button').onclick = () => preview.remove()
          document.body.prepend(preview)
          const v = preview.querySelector('video')
          v.src = window.movie
          v.onloadedmetadata = () => {
            if (!Number.isFinite(v.duration)) v.currentTime = 100
          }
        }
      if (type === 27) setTimeout(() => row.append(box), 120)
      else row.append(box)
    }, type)
    const row = (await channel.read(uid)).at(-1)
    assert.equal(row.quote.side, 'in')
    assert.equal(row.text, '我给你发的这个你看了没有')
    return row
  }
  for (const type of [27, 30, 8]) {
    const row = await quote(type)
    const part = await channel.media(uid, row.media, row.id, new AbortController().signal)
    assert.deepEqual(await colors(part), type === 27 ? [0] : [0, 1, 2])
    assert.equal(context.pages().length, count)
    assert.equal(await page.locator('.commonFavoriteMediaPreviewpreview').count(), 0)
  }
  const quotedText = await quote(7)
  assert.equal(quotedText.quote.text, '被引用的文字')
  const clicksBefore = await page.evaluate(() => window.clicks)
  assert.equal(
    await channel.send(
      uid,
      account,
      quotedText.id,
      '不会发出',
      () => true,
      async () => {
        await page.evaluate(() => {
          document.querySelector(
            '[data-message-server-id]',
          ).__reactFiber$mock.return.memoizedProps.message.referenceInfo.referenced_message_status = 1
        })
      },
      [],
      [quoteKey(quotedText)],
    ),
    false,
  )
  assert.equal(await page.evaluate(() => window.clicks), clicksBefore)
  assert.equal(latest(await channel.read(uid)), quotedText.id)
  assert.equal((await page.locator('[contenteditable]').innerText()).trim(), '')
  console.log('Passed quoted photo, direct and shared video extraction and withdrawn text checks.')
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
  await page.evaluate(async (url) => {
    window.add(++window.i, '', false)
    const row = document.querySelector('[data-message-server-id]')
    const { message } = row.__reactFiber$mock.return.memoizedProps
    message.type = 5
    message.content = JSON.stringify({
      resource_type: 0,
      display_name: '',
      is_card: false,
      url: { url_list: [url] },
    })
    row.innerHTML =
      '<img class="semi-avatar" src="data:,"><div class="MessageItemEmojiemojiBox"><img class="commonMyImageimgReal MessageItemEmojiimage"></div>'
    const img = row.querySelector('.MessageItemEmojiimage')
    img.src = url
    await img.decode()
  }, posterUrl)
  const favorite = (await channel.read(uid)).at(-1)
  assert.equal(favorite.media.kind, 'sticker')
  assert.doesNotMatch(JSON.stringify(favorite), /douyinpic|webp/)
  const sticker = () => channel.media(uid, favorite.media, favorite.id, new AbortController().signal)
  const part = await sticker()
  assert.equal(part.kind, 'sticker')
  assert.deepEqual(await colors(part), [0])
  await page.evaluate(() => {
    const row = document.querySelector('[data-message-server-id]')
    const { message } = row.__reactFiber$mock.return.memoizedProps
    message.content = JSON.stringify({
      resource_type: 0,
      url: { url_list: ['https://offline.douyinpic.com/wrong.webp'] },
    })
  })
  assert.equal(await sticker(), undefined)
  const deniedUrl = 'https://offline.douyinpic.com/no-cors.webp'
  // Playwright adds a permissive CORS header if the fixture omits it.
  await context.route(deniedUrl, (route) =>
    route.fulfill({
      headers: { 'Access-Control-Allow-Origin': 'https://other.invalid' },
      contentType: 'image/webp',
      body: webp,
    }),
  )
  await page.evaluate(async (url) => {
    const row = document.querySelector('[data-message-server-id]')
    const { message } = row.__reactFiber$mock.return.memoizedProps
    message.content = JSON.stringify({ resource_type: 0, url: { url_list: [url] } })
    const img = row.querySelector('.MessageItemEmojiimage')
    img.src = url
    await img.decode()
  }, deniedUrl)
  assert.equal(await sticker(), undefined)
  await page.evaluate(() => {
    const row = document.querySelector('[data-message-server-id]')
    row.__reactFiber$mock.return.memoizedProps.message.isRecalled = true
  })
  await assert.rejects(sticker(), /原单聊或媒体消息/)
  const cited = await quote(5)
  await page.evaluate(async (url) => {
    const card = document.querySelector('[data-message-server-id] .MessageBoxRefContainerrefContainer')
    const { refMessage } = card.__reactFiber$mock.return.memoizedProps
    refMessage.parsedContent = { resource_type: 0, url: { url_list: [url] } }
    card.innerHTML = '<div class="MessageItemEmojiemojiBox"><img class="MessageItemEmojiimage"></div>'
    const img = card.querySelector('img')
    img.src = url
    await img.decode()
  }, posterUrl)
  const citedPart = await channel.media(uid, cited.media, cited.id, new AbortController().signal)
  assert.equal(citedPart.kind, 'sticker')
  assert.deepEqual(await colors(citedPart), [0])
  await page.evaluate(() => {
    window.add(++window.i, '', false)
    const row = document.querySelector('[data-message-server-id]')
    const { message } = row.__reactFiber$mock.return.memoizedProps
    message.type = 5
    message.content = JSON.stringify({ resource_type: 1, display_name: '爱心', is_card: false })
    window.add(++window.i, '', true)
    const gift = document.querySelector('[data-message-server-id]')
    gift.__reactFiber$mock.return.memoizedProps.message.type = 110
    gift.innerHTML =
      '<div class="MessageItemUnsuportunsupport"><div class="MessageItemUnsuporttips">暂不支持该消息类型展示</div></div>'
  })
  const burst = await channel.read(uid)
  assert.equal(burst.at(-1).ignored, true)
  assert.equal(burst.at(-2).media.name, '爱心')
  assert.equal(latest(burst), burst.at(-2).id)
  console.log('Passed offline favorite, built-in sticker, mismatched image, recall and spark gift checks.')
  // A recalled earlier item must invalidate a reply even if the trailing question is unchanged.
  const original = burst.at(-2).media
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
