import type { Page } from 'playwright-core'
import type { MediaRef, Voice } from './media.js'

// Runs inside the verified IM panel. The menu is a sibling of the message
// list items, while the transcript is rendered under its own voice bubble.
function transcribe({ id, message }: { id: string; message: string }) {
  const visible = (el: Element) => el.getClientRects().length > 0
  const editors = [
    ...document.querySelectorAll<HTMLElement>('.messageEditorinputArea[contenteditable=true]'),
  ].filter(visible)
  const editor = editors[0]
  const panel = editor?.closest('.componentsRightPanelwrapper')
  if (location.origin !== 'https://www.douyin.com' || editors.length !== 1 || !editor || !panel) return
  const selector = '[data-message-server-id="' + id + '"]'
  const rows = panel.querySelectorAll<HTMLElement>(selector)
  const row = rows[0]
  if (rows.length !== 1 || !row || !visible(row)) return
  const boxes = row.querySelectorAll<HTMLElement>(
    '.MessageItemAudioaudioBoxWrapper > .MessageItemAudioaudioBox',
  )
  const box = boxes[0]
  const wrapper = box?.parentElement
  if (
    boxes.length !== 1 ||
    !box ||
    !wrapper ||
    !visible(box) ||
    box.closest('.MessageBoxRefContainerrefContainer')
  )
    return

  type Source = {
    serverId: string
    type: number
    conversationId: string
    sender: string
    isFromMe: boolean
    isRecalled: boolean
    isNormalMsg: boolean
    isStrangerMessage: boolean
    serverStatus: number
  }
  type Props = { message?: Source; messageBodyElement?: Element }
  type Fiber = { return?: Fiber; memoizedProps?: Props }
  const binding = (el: Element) => {
    const key = Object.keys(el).find((k) => k.startsWith('__reactFiber$'))
    let node = key && (el as unknown as Record<string, Fiber>)[key]
    for (let i = 0; node && i < 8; i++, node = node.return) {
      if (node.memoizedProps?.message) return node.memoizedProps
    }
  }
  const original = binding(row)?.message
  if (!original || (message === id && original.isFromMe)) return
  const { conversationId, sender } = original
  const matches = (m?: Source) =>
    m?.serverId === id &&
    m.type === 17 &&
    m.conversationId === conversationId &&
    m.sender === sender &&
    m.isNormalMsg &&
    !m.isRecalled &&
    m.serverStatus === 0 &&
    m.isStrangerMessage === false
  const current = () =>
    panel.isConnected &&
    editor.closest('.componentsRightPanelwrapper') === panel &&
    !editor.innerText.replace(/[\u200b\ufeff]/g, '').trim() &&
    row.dataset.messageServerId === id &&
    panel.contains(row) &&
    row.contains(wrapper) &&
    box.parentElement === wrapper &&
    visible(box) &&
    matches(binding(row)?.message) &&
    (message === id ||
      panel.querySelectorAll('[data-message-server-id="' + message + '"] .MessageBoxRefContainerrefContainer')
        .length === 1)

  const menus = () =>
    [...document.querySelectorAll<HTMLElement>('.MessageOperatePopWindowwrapper')].filter(visible)
  const belongs = (item: Element) => {
    const props = binding(item)
    return (
      matches(props?.message) &&
      props?.messageBodyElement instanceof Element &&
      row.contains(props.messageBodyElement)
    )
  }
  let opened = false,
    requested = false,
    stopped = false
  const { promise: result, resolve } = Promise.withResolvers<string | undefined>()
  const stop = (text?: string) => {
    if (stopped) return
    stopped = true
    clearInterval(timer)
    document.removeEventListener('contextmenu', onMenu, true)
    resolve(text)
    // Only dismiss the menu we opened, never a pre-existing or replacement menu.
    const menu = menus()
    const label = menu[0]?.querySelector('.MessageOperatePopBodydesc')
    if (opened && menu.length === 1 && label && belongs(label)) {
      document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }))
      document.body.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    }
  }
  function onMenu() {
    opened = false
    stop()
  }
  const start = Date.now()
  const check = () => {
    if (!current() || Date.now() - start > 6500) return stop()
    const results = wrapper.querySelectorAll<HTMLElement>(':scope > .MessageItemAudiovoiceText')
    const item = results[0]
    if (item) {
      if (results.length !== 1 || !matches(binding(item)?.message)) return stop()
      if (!visible(item) || item.childElementCount) return
      const text = item.textContent.trim()
      if (!text || /^(?:正在转文字|正在转换|转文字中|转换中|识别中)[.…]*$/.test(text)) return
      if (
        text.length > 1500 ||
        /^(?:转文字失败|转换失败|转写失败|未识别出文字|无法识别语音)(?:[，,]请稍后重试)?[。！!]*$/.test(text)
      )
        return stop()
      return stop(text)
    }
    if (requested) return
    if (!opened) {
      if (menus().length) return stop()
      opened = true
      const r = box.getBoundingClientRect()
      box.dispatchEvent(
        new MouseEvent('contextmenu', {
          button: 2,
          bubbles: true,
          cancelable: true,
          view: window,
          clientX: r.x + 10,
          clientY: r.y + 10,
        }),
      )
      document.addEventListener('contextmenu', onMenu, true)
      return
    }
    const windows = menus()
    const menu = windows[0]
    if (windows.length > 1 || Date.now() - start > 1500) return stop()
    if (!menu?.classList.contains('MessageOperatePopWindowisReady')) return
    if (!panel.contains(menu)) return stop()
    const options = [
      ...menu.querySelectorAll<HTMLElement>('.MessageOperatePopBodybuttonItem > .MessageOperatePopBodydesc'),
    ].filter((el) => visible(el) && el.textContent.trim() === '转文字')
    const label = options[0]
    const button = label?.parentElement
    if (
      options.length !== 1 ||
      !label ||
      !button ||
      !belongs(label) ||
      button.matches(':disabled,[aria-disabled=true]')
    )
      return stop()
    requested = true
    button.click()
  }
  const poll = () => {
    try {
      check()
    } catch {
      stop()
    }
  }
  const timer = setInterval(poll, 80)
  poll()
  return { result, stop }
}

export async function readVoice(
  page: Page,
  ref: Extract<MediaRef, { kind: 'audio' }>,
  signal: AbortSignal,
): Promise<Voice | undefined> {
  signal.throwIfAborted()
  const id = ref.quoted ?? ref.message
  if (ref.file || ![id, ref.message].every((key) => /^[1-9]\d{0,19}$/.test(key))) return
  const job = await page.evaluateHandle(transcribe, { id, message: ref.message })
  const cancel = () => void job.evaluate((v) => v?.stop()).catch(() => {})
  signal.addEventListener('abort', cancel, { once: true })
  try {
    if (signal.aborted) cancel()
    const transcript = await job.evaluate((v) => v?.result)
    signal.throwIfAborted()
    if (transcript) return { kind: 'audio', frames: [], transcript }
  } finally {
    signal.removeEventListener('abort', cancel)
    await job.dispose().catch(() => {})
  }
}
