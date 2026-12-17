import assert from 'node:assert/strict'

// Match the incoming bubble, detached operation menu and result observed in Edge.
export async function checkVoice(channel, page, peer) {
  await page.evaluate(() => {
    const row = document.querySelector('[data-message-server-id]')
    const message = row.__reactFiber$mock.return.memoizedProps.message
    const panel = row.closest('.componentsRightPanelwrapper')
    row.innerHTML =
      '<div class="MessageItemAudioaudioBoxWrapper"><div class="MessageItemAudioaudioBox"><span class="MessageItemAudioduration">2"</span></div></div>'
    const box = row.querySelector('.MessageItemAudioaudioBox')
    const wrapper = box.parentElement
    const voice = (window.voice = { play: 0, menu: 0, requests: 0, unsafe: 0 })
    box.onclick = () => voice.play++
    const wrong = { ...message, serverId: '333' }
    const render = (text, source = message) => {
      const item = document.createElement('div')
      item.className = 'MessageItemAudiovoiceText'
      item.textContent = text
      item.__reactFiber$mock = { return: { return: { return: { memoizedProps: { message: source } } } } }
      wrapper.append(item)
      return item
    }
    const menu = () => {
      const { mode } = voice
      voice.menu++
      const pop = document.createElement('div')
      pop.className = 'MessageOperatePopWindowwrapper MessageOperatePopWindowisReady'
      const option = (name) => {
        const item = document.createElement('div')
        item.className = 'MessageOperatePopBodybuttonItem'
        const desc = document.createElement('span')
        desc.className = 'MessageOperatePopBodydesc'
        desc.textContent = name
        const props = {
          message: mode === 'wrong-menu' ? wrong : message,
          messageBodyElement: mode === 'wrong-body' ? panel : wrapper,
        }
        desc.__reactFiber$mock = { return: { return: { memoizedProps: props } } }
        item.append(desc)
        item.onclick = () => {
          if (name !== '转文字') {
            voice.unsafe++
            return
          }
          voice.requests++
          pop.remove()
          if (mode === 'timeout') return
          if (mode === 'withdraw') message.isRecalled = true
          if (mode === 'failed') return render('转文字失败')
          if (mode === 'wrong-result') return render('隔壁消息', wrong)
          if (mode === 'duplicate') render('隔壁消息')
          const result = render('转文字中…')
          setTimeout(() => {
            result.textContent = '嗯 啊噻 咋个嘛'
          }, 125)
        }
        pop.append(item)
      }
      option('回复')
      option('删除')
      option('重新转文字')
      if (mode !== 'missing') option('转文字')
      if (mode === 'ambiguous') option('转文字')
      if (mode === 'pending') pop.classList.remove('MessageOperatePopWindowisReady')
      panel.append(pop)
      document.body.addEventListener('mousedown', () => pop.remove(), { once: true })
    }
    box.oncontextmenu = (event) => {
      event.preventDefault()
      menu()
    }
    voice.setup = (mode) => {
      voice.mode = mode
      for (const el of panel.querySelectorAll('.MessageOperatePopWindowwrapper, .MessageItemAudiovoiceText'))
        el.remove()
      if (mode === 'existing') menu()
      if (mode === 'cached') render('哦')
    }
  })
  const row = (await channel.read(peer)).at(-1)
  const read = async (mode, signal = new AbortController().signal) => {
    await page.evaluate((mode) => window.voice.setup(mode), mode)
    return channel.media(peer, row.media, row.id, signal)
  }
  const counts = () =>
    page.evaluate(() => {
      const { requests, play, unsafe, menu } = window.voice
      return { requests, play, unsafe, menu }
    })
  const menus = () => page.locator('.MessageOperatePopWindowwrapper').count()
  assert.deepEqual(await read('valid'), { kind: 'audio', frames: [], transcript: '嗯 啊噻 咋个嘛' })
  assert.equal((await read('cached')).transcript, '哦')
  assert.deepEqual(await counts(), { requests: 1, play: 0, unsafe: 0, menu: 1 })
  for (const mode of ['existing', 'wrong-menu', 'wrong-body', 'ambiguous', 'missing']) {
    assert.equal(await read(mode), undefined, mode)
    assert.equal((await counts()).requests, 1, mode)
    assert.equal(await menus(), ['existing', 'wrong-menu', 'wrong-body'].includes(mode) ? 1 : 0, mode)
  }
  for (const mode of ['wrong-result', 'duplicate', 'failed', 'timeout']) {
    assert.equal(await read(mode), undefined, mode)
    assert.equal(await menus(), 0)
  }
  const ctrl = new AbortController()
  const pending = read('pending', ctrl.signal)
  await page.locator('.MessageOperatePopWindowwrapper').waitFor({ timeout: 2000 })
  ctrl.abort()
  await assert.rejects(pending, { name: 'AbortError' })
  assert.equal(await menus(), 0)
  assert.equal((await counts()).requests, 5)
  const interrupted = read('pending')
  await page.locator('.MessageOperatePopWindowwrapper').waitFor({ timeout: 2000 })
  await page.evaluate(() => {
    document.body.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true }))
    window.voice.setup('existing')
  })
  assert.equal(await interrupted, undefined)
  assert.equal(await menus(), 1)
  assert.equal((await counts()).requests, 5)
  await assert.rejects(read('withdraw'), /原单聊或媒体消息/)
  // A new reply can reference the old voice while its original bubble is mounted.
  await page.evaluate(() => {
    const original =
      document.querySelector('[data-message-server-id]').__reactFiber$mock.return.memoizedProps.message
    original.isRecalled = false
    window.voice.setup('valid')
    window.add(++window.i, '这个呢', false)
    const node = document.querySelector('[data-message-server-id]')
    const message = node.__reactFiber$mock.return.memoizedProps.message
    message.referenceInfo = {
      referenced_message_id: original.serverId,
      ref_message_type: '17',
      referenced_message_status: 0,
    }
    const card = document.createElement('div')
    card.className = 'MessageBoxRefContainerrefContainer'
    card.textContent = '语音'
    card.__reactFiber$mock = {
      return: {
        memoizedProps: {
          refMessage: {
            ...original,
            currentMessage: message,
            visible: true,
            refMessageStatus: 0,
            isRefMessage: true,
          },
        },
      },
    }
    node.append(card)
  })
  const quote = (await channel.read(peer)).at(-1)
  assert.equal(quote.media.quoted, row.media.message)
  const hearQuote = () => channel.media(peer, quote.media, quote.id, new AbortController().signal)
  assert.equal((await hearQuote()).transcript, '嗯 啊噻 咋个嘛')
  const before = await counts()
  await page.evaluate(() =>
    document.querySelector('.MessageItemAudioaudioBox').closest('[data-message-server-id]').remove(),
  )
  assert.equal(await hearQuote(), undefined)
  assert.deepEqual(await counts(), before)
  assert.equal(before.play, 0)
  assert.equal(before.unsafe, 0)
  console.log(
    'Passed offline voice transcription, menu binding, caching, failure, timeout, cancellation, quote and withdrawal.',
  )
}
