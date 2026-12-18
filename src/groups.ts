import type { Page } from 'playwright-core'
import { FriendUnavailable } from './im.js'
import type { Choice, MutualList } from './shared.js'

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

// Only the conversation list is inspected here. Opening a group is a separate,
// explicitly targeted operation. Never use the display name as a locator.
export async function groupList(page: Page, valid: () => boolean, open?: string): Promise<MutualList> {
  const list = page.locator('.imContainer .conversationConversationListwrapper:visible')
  if (!(await list.count())) {
    await page.locator('[data-e2e=im-entry] [data-e2e=something-button]:visible').click({ timeout: 6000 })
    await list.waitFor({ timeout: 7000 })
  }
  await list.locator('[data-e2e=conversation-item]').first().waitFor({ timeout: 4500 })
  const found = new Map<string, Choice>()
  let partial = false
  let bottom = false
  for (let pass = 0; pass < 80 && valid(); pass++) {
    const result = await list.evaluate(
      (root, { open, first }) => {
        if (location.origin !== 'https://www.douyin.com') return
        const items: { id: string; name: string; members?: number }[] = []
        let partial = false
        const nodes = [...root.querySelectorAll<HTMLElement>('[data-e2e=conversation-item]')]
        let match: HTMLElement | undefined
        for (const node of nodes) {
          const key = Object.keys(node).find((k) => k.startsWith('__reactFiber$'))
          type Item = {
            return?: {
              memoizedProps?: {
                conversation?: { type: number; id: string; isMember: boolean; participantCount: number }
              }
            }
          }
          const c = key
            ? (node as unknown as Record<string, Item>)[key]?.return?.memoizedProps?.conversation
            : undefined
          if (!c) {
            partial = true
            continue
          }
          if (c.type !== 2 || c.isMember !== true) continue
          const name = node.querySelector('.conversationConversationItemtitle')?.textContent?.trim()
          if (!name || typeof c.id !== 'string' || !/^[1-9]\d{0,19}$/.test(c.id)) {
            partial = true
            continue
          }
          const id = 'group:' + c.id
          items.push({
            id,
            name: name.slice(0, 100),
            ...(Number.isSafeInteger(c.participantCount) &&
              c.participantCount > 0 && { members: c.participantCount }),
          })
          if (id === open) {
            if (match) return
            match = node
          }
        }
        if (match && match.getClientRects().length) {
          // The item selects on mousedown. Reuse this exact binding before a virtual row can be recycled.
          match.dispatchEvent(
            new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0, view: window }),
          )
          return { items, partial, opened: true, end: false }
        }
        const start = first && root.scrollTop > 0
        const end = !start && root.scrollHeight - root.clientHeight - root.scrollTop <= 2
        if (start) root.scrollTop = 0
        else if (!end) root.scrollTop += Math.max(1, Math.floor(root.clientHeight * 0.8))
        return { items, partial, opened: false, end }
      },
      { open, first: pass === 0 },
    )
    if (!result || !valid()) break
    partial ||= result.partial
    for (const item of result.items) found.set(item.id, item)
    if (result.opened) {
      await page
        .locator('.componentsRightPanelwrapper .messageEditorinputArea[contenteditable=true]:visible')
        .waitFor({ timeout: 6500 })
      return { items: [found.get(open!)!], partial }
    }
    if (result.end && bottom && !open) return { items: [...found.values()], partial }
    if (result.end && bottom) break
    bottom = result.end
    await pause(bottom ? 450 : 200)
  }
  if (open || !valid()) throw new FriendUnavailable('未在当前账号的会话列表中核对到指定群聊')
  return { items: [...found.values()], partial: true }
}

// Douyin inserts a mention when selecting Reply. Only an untouched auto-mention
// for the selected reference may be replaced by our text.
export async function groupEditor(page: Page) {
  return page.evaluate(() => {
    const visible = (e: Element) => !!e.getClientRects().length
    const editors = [
      ...document.querySelectorAll<HTMLElement>('.messageEditorinputArea[contenteditable=true]'),
    ].filter(visible)
    const editor = editors[0]
    const panel = editor?.closest('.componentsRightPanelwrapper')
    if (location.origin !== 'https://www.douyin.com' || editors.length !== 1 || !panel || !editor) return
    const boxes = [...panel.querySelectorAll<HTMLElement>('.MsgInputReferenceref_box')].filter(visible)
    const clean = (s: string) => s.replace(/[\u200b\ufeff]/g, '').trim()
    const draft = clean(editor.innerText)
    const box = boxes[0]
    if (!box) return { draft }
    type Link = {
      return?: {
        memoizedProps?: {
          message?: {
            serverId: string
            conversationType: number
            conversationId: string
            sender: string
            isFromMe: boolean
          }
        }
      }
    }
    const key = Object.keys(box).find((k) => k.startsWith('__reactFiber$'))
    const m = key ? (box as unknown as Record<string, Link>)[key]?.return?.memoizedProps?.message : undefined
    if (boxes.length !== 1 || m?.conversationType !== 2 || m.isFromMe !== false) return
    const tag = editor.querySelector<HTMLElement>('[data-fake-text]')
    return {
      draft,
      group: 'group:' + m.conversationId,
      target: m.serverId,
      sender: m.sender,
      automatic: !draft || (!!tag && clean(tag.innerText) === draft && draft.startsWith('@')),
    }
  })
}

export async function selectReply(page: Page, id: string, message: string, sender: string) {
  if (!/^[1-9]\d{0,19}$/.test(message)) return false
  const area = page.locator(
    '.componentsRightPanelwrapper [data-message-server-id="' +
      message +
      '"] [data-e2e=msg-item-content]:visible',
  )
  if ((await area.count()) !== 1) return false
  const bubble = area.locator('.MessageItemTextbubbleContent:visible').first()
  await ((await bubble.count()) ? bubble : area).click({ button: 'right', timeout: 2000 })
  const menu = page
    .locator('.componentsRightPanelwrapper .MessageOperatePopWindowwrapper:visible .MessageOperatePopBodydesc')
    .filter({ hasText: /^回复$/ })
  await menu.waitFor({ timeout: 1800 })
  if (
    !(await menu.evaluate(
      (label, { id, message, sender }) => {
        const key = Object.keys(label).find((k) => k.startsWith('__reactFiber$'))
        type Fiber = {
          return?: Fiber
          memoizedProps?: {
            message?: {
              serverId: string
              conversationType: number
              conversationId: string
              sender: string
              isFromMe: boolean
            }
            messageBodyElement?: Element
          }
        }
        let node = key ? (label as unknown as Record<string, Fiber>)[key] : undefined
        for (let i = 0; node && i < 8; i++, node = node.return) {
          const m = node.memoizedProps?.message
          if (!m) continue
          const body = node.memoizedProps?.messageBodyElement
          const button = label.parentElement
          if (
            m.isFromMe !== false ||
            m.conversationType !== 2 ||
            'group:' + m.conversationId !== id ||
            m.serverId !== message ||
            m.sender !== sender ||
            body?.closest('[data-message-server-id]')?.getAttribute('data-message-server-id') !== message ||
            !button?.matches('.MessageOperatePopBodybuttonItem:not([aria-disabled=true])')
          )
            return false
          button.click()
          return true
        }
        return false
      },
      { id, message, sender },
    ))
  )
    return false
  await page
    .locator('.componentsRightPanelwrapper .MsgInputReferenceref_box:visible')
    .waitFor({ timeout: 1800 })
  const e = await groupEditor(page)
  return e?.group === id && e.target === message && e.sender === sender && !!e.automatic
}

export async function clearReply(page: Page, id: string, message: string, sender: string) {
  const current = await groupEditor(page)
  if (!current) return false
  if (!current.target) return !current.draft
  if (current.target !== message || current.group !== id || current.sender !== sender || !current.automatic)
    return false
  if (current.draft) await page.locator('.messageEditorinputArea[contenteditable=true]:visible').fill('')
  const check = await groupEditor(page)
  if (check?.target !== message || check.group !== id || check.draft) return false
  await page
    .locator('.componentsRightPanelwrapper .MsgInputReferenceref_box:visible .MsgInputReferencecolumnArea3')
    .click({ timeout: 1500 })
  const final = await groupEditor(page)
  return !!final && !final.draft && !final.target
}
