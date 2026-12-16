import type { Page, Response } from 'playwright-core'
import type { MediaRef } from './media.js'
import { Notice, profileId } from './state.js'

const origin = 'https://www.douyin.com'
export type WebProfile = { uid: string; sec: string; number: string; name: string; mutual: boolean }

// Only use responses initiated by this navigation. The user's login window is never observed.
export async function webProfile(page: Page, peer?: string): Promise<WebProfile | undefined> {
  const path = '/aweme/v1/web/user/profile/' + (peer ? 'other/' : 'self/')
  const matches = (res: Response) => {
    const url = new URL(res.url())
    return (
      url.origin === origin &&
      url.pathname === path &&
      res.ok() &&
      res.frame() === page.mainFrame() &&
      (!peer || url.searchParams.get('sec_user_id') === peer)
    )
  }
  try {
    const response = await page.waitForResponse(matches, { timeout: 9000 })
    const { user, status_code } = await response.json()
    if (
      status_code !== 0 ||
      !user ||
      typeof user.uid !== 'string' ||
      !/^[1-9]\d{0,19}$/.test(user.uid) ||
      !profileId.safeParse(user.sec_uid).success ||
      (peer && user.sec_uid !== peer) ||
      typeof user.nickname !== 'string' ||
      !user.nickname.trim()
    )
      return
    const number = user.unique_id || user.short_id
    return {
      uid: user.uid,
      sec: user.sec_uid,
      name: user.nickname.trim().slice(0, 80),
      number: typeof number === 'string' && /^[a-zA-Z0-9_.-]+$/.test(number) ? number : '',
      mutual: user.follow_status === 2 && user.follower_status === 1,
    }
  } catch {
    return
  }
}

export function messageTime(stamp: string) {
  const time = /^\d{10}(?:\.\d+)?$/.test(stamp)
    ? Number(stamp) * 1000
    : /^\d{13}$/.test(stamp)
      ? Number(stamp)
      : /^\d{4}-\d{2}-\d{2}T/.test(stamp)
        ? Date.parse(stamp)
        : NaN
  return Number.isFinite(time) && time > 0 ? time : undefined
}

type Message = {
  clientId?: string
  conversationType: number
  conversationId: string
  serverId: string
  sender: string
  secSender: string
  isFromMe: boolean
  createdAt: Date
  content: string
  type: number
  serverStatus: number
  isRecalled: boolean
  isStrangerMessage: boolean
  isNormalMsg: boolean
  indexInConversation: { toString(): string }
}

// A partially rendered IM panel must never be mistaken for a legacy or empty conversation.
export class ChatLoading extends Notice {}

// Douyin renders a virtual list, newest first. The web IM client already decoded both
// history and push responses. Only read the object bound to this exact server ID.
export async function imSnapshot(
  page: Page,
  peer: { id: string; uid?: string },
  owner: string | undefined,
  catchUp: boolean,
) {
  const result = await page.evaluate(
    ({ peer, owner, catchUp, origin }) => {
      if (location.origin !== origin) return null
      const visible = (el: Element) => el.getClientRects().length > 0
      const editors = [
        ...document.querySelectorAll<HTMLElement>('.messageEditorinputArea[contenteditable=true]'),
      ].filter(visible)
      if (!editors.length) return
      const editor = editors[0]!
      const panel = editor.closest('.componentsRightPanelwrapper')
      const root = editor.closest('.imContainer')
      if (
        !panel ||
        !root ||
        editors.length !== 1 ||
        !peer.uid ||
        !owner ||
        owner === peer.uid ||
        editor.closest('[data-type="group"],[data-conversation-type="2"],[data-conversation-type="group"]')
      )
        return null
      const headers = [...root.querySelectorAll('.StackLayoutStackChatHeadertitle')].filter(visible)
      if (!headers.length) return 'profile'
      if (headers.length !== 1) return null
      type Fiber = {
        return?: Fiber
        memoizedProps?: {
          message?: Message
          curConversation?: { id: string; type?: number }
          opponentUserProfile?: { uid: string; sec_uid: string }
        }
      }
      const fiberOf = (el: Element) => {
        const key = Object.keys(el).find((k) => k.startsWith('__reactFiber$'))
        return key ? (el as unknown as Record<string, Fiber>)[key] : undefined
      }
      let head = fiberOf(headers[0]!)
      for (let i = 0; i < 12 && head && !head.memoizedProps?.curConversation; i++) head = head.return
      const recipient = head?.memoizedProps?.opponentUserProfile
      const conversation = head?.memoizedProps?.curConversation
      const selected = conversation?.id
      // The conversation and its messages can appear before the recipient profile.
      // Reject any conflicting data immediately, even when other fields are still loading.
      if (
        (conversation?.type != null && conversation.type !== 1) ||
        (recipient?.uid && recipient.uid !== peer.uid) ||
        (recipient?.sec_uid && recipient.sec_uid !== peer.id)
      )
        return null
      if (!selected) return 'profile'
      if (typeof selected !== 'string') return null
      const members = selected.split(':').slice(2)
      if (members.length !== 2 || !members.includes(owner) || !members.includes(peer.uid)) return null
      if (!recipient?.uid || !recipient.sec_uid) return 'profile'
      const nodes = [...panel.querySelectorAll<HTMLElement>('[data-message-server-id]')].filter(visible)
      if (!nodes.length) return 'messages'
      const rows: {
        raw: string
        side: 'out' | 'in'
        text: string
        stamp: string
        index: string
        media?: MediaRef
      }[] = []
      const seen = new Set<string>()
      const temporary = (value?: string) => value == null || value === '' || value === '0'
      let sending = false

      for (const node of nodes) {
        const msg = fiberOf(node)?.return?.memoizedProps?.message
        if (
          !msg ||
          msg.conversationType !== 1 ||
          msg.conversationId !== selected ||
          typeof msg.isStrangerMessage !== 'boolean' ||
          typeof msg.isFromMe !== 'boolean' ||
          msg.sender !== (msg.isFromMe ? owner : peer.uid) ||
          (!msg.isFromMe && msg.secSender !== peer.id)
        )
          return null
        // An outgoing bubble may appear before the server assigns its ID.
        // Never expose a partial list or let a placeholder count as a receipt.
        if (msg.isFromMe && temporary(msg.serverId) && temporary(node.dataset.messageServerId)) {
          sending = true
          continue
        }
        if (
          !/^[1-9]\d{0,19}$/.test(msg.serverId) ||
          msg.serverId !== node.dataset.messageServerId ||
          seen.has(msg.serverId)
        )
          return null
        seen.add(msg.serverId)
        const index = msg.indexInConversation?.toString()
        if (msg.isFromMe && temporary(index)) {
          sending = true
          continue
        }
        if (!index || !/^\d{1,20}$/.test(index)) return null
        const stamp = msg.createdAt instanceof Date ? msg.createdAt.getTime() : NaN
        let text = ''
        let media: MediaRef | undefined
        // A mutual friend's history can still contain stranger-marked messages.
        // Keep their verified position for deduplication and send checks, never their content.
        if (msg.isStrangerMessage === false && msg.serverStatus === 0 && msg.isNormalMsg && !msg.isRecalled) {
          const message = msg.serverId
          if (!msg.isFromMe && msg.type === 17) media = { kind: 'audio', message }
          else if (!msg.isFromMe && msg.type === 27) media = { kind: 'image', message }
          else if (!msg.isFromMe && msg.type === 30)
            media = {
              kind: 'video',
              message,
              client: typeof msg.clientId === 'string' ? msg.clientId : undefined,
            }
          else if (
            (msg.type === 7 || (!msg.isFromMe && (msg.type === 8 || msg.type === 150))) &&
            typeof msg.content === 'string' &&
            msg.content.length <= 65536
          ) {
            try {
              const body = JSON.parse(msg.content)
              if (msg.type === 7 && typeof body?.text === 'string') text = body.text.trim()
              if (msg.type === 8 && typeof body?.itemId === 'string' && /^\d{6,22}$/.test(body.itemId))
                media = { kind: 'share', message, item: body.itemId }
              if (msg.type === 150 && typeof body?.name === 'string') {
                if (/\.(?:mp3|wav|m4a|aac|flac|ogg|opus|amr)$/i.test(body.name))
                  media = { kind: 'audio', message }
                else if (/\.(?:jpe?g|png|webp|gif|avif|heic|mp4|webm|mov|m4v|mkv|avi)$/i.test(body.name))
                  media = { kind: 'file', message }
              }
            } catch {}
          }
        }
        rows.push({
          raw: msg.serverId,
          side: msg.isFromMe ? 'out' : 'in',
          text,
          media,
          stamp:
            Number.isSafeInteger(stamp) && stamp >= 1e12 && stamp <= Date.now() + 60000
              ? String(stamp)
              : node.dataset.timestamp ||
                node.dataset.sendTime ||
                node.dataset.createTime ||
                node.dataset.time ||
                node.querySelector('time[datetime]')?.getAttribute('datetime') ||
                '',
          index,
        })
      }
      if (sending) return 'sending'
      rows.sort((a, b) => Number(BigInt(a.index) - BigInt(b.index)))
      if (rows.some((r, i) => i > 0 && r.index === rows[i - 1]!.index)) return null
      const draft = editor.innerText.replace(/[\u200b\ufeff]/g, '').trim()
      return { rows: catchUp ? rows : rows.slice(-60), draft, empty: false }
    },
    { peer: { id: peer.id, uid: peer.uid }, owner, catchUp, origin },
  )
  if (result === 'profile') throw new ChatLoading('单聊好友资料尚未加载完整')
  if (result === 'messages') throw new ChatLoading('单聊消息列表尚未显示')
  if (result === 'sending') throw new ChatLoading('单聊消息正在等待服务器确认')
  if (result === null) throw new Notice('无法可靠确认单聊对象或消息列表，已暂停。请打开浏览器核对页面。')
  if (!result) return
  return {
    ...result,
    rows: result.rows.map(({ raw, side, text, stamp, media }) => ({
      raw,
      side,
      text,
      media,
      time: messageTime(stamp),
    })),
  }
}
