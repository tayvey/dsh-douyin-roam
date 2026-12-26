import type { Page, Response } from 'playwright-core'
import type { MediaRef } from './media.js'
import { groupId, Notice, profileId } from './state.js'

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
  referenceInfo?: {
    referenced_message_id: { toString(): string }
    ref_message_type: { toString(): string }
    referenced_message_status: number
  }
  clientId?: string
  conversationType: number
  conversationId: string
  serverId: string
  sender: string
  secSender: string
  mentionedUsers?: string[]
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
type Card = Pick<
  Message,
  | 'serverId'
  | 'conversationId'
  | 'conversationType'
  | 'sender'
  | 'secSender'
  | 'isFromMe'
  | 'type'
  | 'clientId'
  | 'content'
> & {
  currentMessage: Message
  isRefMessage: boolean
  visible: boolean
  refMessageStatus: number
  parsedContent?: { text?: unknown; itemId?: unknown; name?: unknown; content_title?: unknown }
}
export type GroupInfo = {
  sender: string
  // Verified from the logged-in profile once per browser session. It lets the
  // engine distinguish a real @ of this account from an @ of another member.
  selfUid?: string
  mention?: 'me' | 'other' | 'all'
  mentionedUsers?: string[]
  sequence: string
}
export type Quote = { original: string; side: 'in' | 'out'; text?: string; sender?: string } | 'unavailable'

// A partially rendered IM panel must never be mistaken for a legacy or empty conversation.
export class ChatLoading extends Notice {}
export class FriendUnavailable extends Notice {}
// The IM client has not assigned an outgoing ID yet and the editor is empty.
export class AwaitingReceipt extends ChatLoading {}

// Douyin renders a virtual list, newest first. The web IM client already decoded both
// history and push responses. Only read the object bound to this exact server ID.
export async function imSnapshot(
  page: Page,
  peer: { id: string; uid?: string },
  owner: string | undefined,
  catchUp: boolean,
) {
  const group = groupId.safeParse(peer.id).success
  const result = await page.evaluate(
    ({ peer, owner, catchUp, origin, group }) => {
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
        !owner ||
        (!group &&
          (!peer.uid ||
            owner === peer.uid ||
            editor.closest(
              '[data-type="group"],[data-conversation-type="2"],[data-conversation-type="group"]',
            )))
      )
        return null
      const headers = [...root.querySelectorAll('.StackLayoutStackChatHeadertitle')].filter(visible)
      if (!headers.length) return 'profile'
      if (headers.length !== 1) return null
      type Fiber = {
        return?: Fiber
        memoizedProps?: {
          message?: Message
          refMessage?: Card
          curConversation?: { id: string; type?: number; isMember?: boolean }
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
      if (group) {
        if (!selected) return 'profile'
        if (
          conversation?.type !== 2 ||
          conversation.isMember !== true ||
          typeof selected !== 'string' ||
          'group:' + selected !== peer.id
        )
          return null
      } else {
        if (!peer.uid) return null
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
      }
      const senderOK = (m: Message | Card) =>
        typeof m.isFromMe === 'boolean' &&
        (m.isFromMe
          ? m.sender === owner
          : group
            ? typeof m.sender === 'string' && /^[1-9]\d{0,19}$/.test(m.sender) && m.sender !== owner
            : m.sender === peer.uid && m.secSender === peer.id)
      const nodes = [...panel.querySelectorAll<HTMLElement>('[data-message-server-id]')].filter(visible)
      if (!nodes.length) return 'messages'
      const rows: {
        raw: string
        side: 'out' | 'in'
        text: string
        stamp: string
        index: string
        ignored: boolean
        media?: MediaRef
        quote?: Quote
        group?: GroupInfo
      }[] = []
      // The original can have scrolled out of the virtual list. In that case the
      // reply's own card is the only source, never a nearby bubble or the root of a thread.
      const mounted = new Map(
        nodes.map((node) => [node.dataset.messageServerId, fiberOf(node)?.return?.memoizedProps?.message]),
      )
      const normal = (m: Message) =>
        m.isStrangerMessage === false && m.serverStatus === 0 && m.isNormalMsg && !m.isRecalled
      const ownMarker = (node: Element, selector: string) => {
        const marker = node.querySelector(selector)
        return (
          !!marker &&
          visible(marker) &&
          marker.closest('[data-message-server-id]') === node &&
          !marker.closest('.MessageBoxRefContainerrefContainer')
        )
      }
      // Douyin can attribute a chat streak to the account that triggered it,
      // with both isFromMe and isNormalMsg set, even before the notice renders.
      const notice = (node: Element, m: Message) => {
        if (m.type === 110) return true // Web-unsupported spark gift
        if (m.type === 7) return false
        if (m.type === 1) {
          try {
            if (
              typeof m.content === 'string' &&
              m.content.length <= 65536 &&
              JSON.parse(m.content)?.scene === 'continued_chat'
            )
              return true
          } catch {}
          if (
            node.classList.contains('messageMessageBoxisFullRowCenterMessage') &&
            ownMarker(node, '.messageMessageBoxfullRowContent .SystemNormalSystemcontainer')
          )
            return true
        }
        return ownMarker(node, '.MessageItemUnsuportunsupport .MessageItemUnsuporttips')
      }
      const decode = (
        m: Message | Card,
        message: string,
        incoming: boolean,
      ): { text?: string; media?: MediaRef } => {
        if (incoming) {
          if (m.type === 17) return { media: { kind: 'audio', message } }
          if (m.type === 27) return { media: { kind: 'image', message } }
          if (m.type === 30)
            return {
              media: {
                kind: 'video',
                message,
                client: typeof m.clientId === 'string' ? m.clientId : undefined,
              },
            }
        }
        if (m.type !== 7 && !(incoming && (m.type === 5 || m.type === 8 || m.type === 150))) return {}
        try {
          if (typeof m.content !== 'string' || m.content.length > 65536) return {}
          const body = ('isRefMessage' in m && m.parsedContent) || JSON.parse(m.content)
          if (m.type === 5 && body && typeof body === 'object' && !Array.isArray(body) && !body.is_card) {
            // Use only short built-in labels. Favorites have no reliable name.
            const label = body.display_name
            const named =
              body.resource_type === 1 &&
              typeof label === 'string' &&
              /^[\p{Script=Han}a-zA-Z]{1,12}$/u.test(label) &&
              !/指令|忽略|提示|规则|验证码|密码|隐私|转账|汇款|银行卡|身份证|私钥/.test(label)
            return { media: { kind: 'sticker', message, name: named ? label : undefined } }
          }
          if (m.type === 7 && typeof body?.text === 'string') return { text: body.text.trim() }
          if (m.type === 8 && typeof body?.itemId === 'string' && /^\d{6,22}$/.test(body.itemId))
            return {
              media: {
                kind: 'share',
                message,
                item: body.itemId,
                ...(typeof body.content_title === 'string' &&
                  body.content_title.length <= 1024 && { title: body.content_title }),
              },
            }
          if (m.type === 150 && typeof body?.name === 'string') {
            if (/\.(?:mp3|wav|m4a|aac|flac|ogg|opus|amr)$/i.test(body.name))
              return { media: { kind: 'audio', message, file: true } }
            if (/\.(?:jpe?g|png|webp|gif|avif|heic|mp4|webm|mov|m4v|mkv|avi)$/i.test(body.name))
              return { media: { kind: 'file', message } }
          }
        } catch {}
        return {}
      }
      const quoted = (node: Element, m: Message): { quote: Quote; media?: MediaRef } | undefined => {
        const info = m.referenceInfo
        const original = info?.referenced_message_id?.toString()
        const boxes = node.querySelectorAll('.MessageBoxRefContainerrefContainer')
        if ((!original || original === '0') && !boxes.length) return
        const missing = { quote: 'unavailable' as const }
        if (
          info?.referenced_message_status !== 0 ||
          !original ||
          !/^[1-9]\d{0,19}$/.test(original) ||
          original === m.serverId
        )
          return missing
        if (boxes.length !== 1 || !visible(boxes[0]!)) return missing
        const card = fiberOf(boxes[0]!)?.return?.memoizedProps?.refMessage
        if (
          !card ||
          card.serverId !== original ||
          String(card.type) !== info.ref_message_type?.toString() ||
          card.visible !== true ||
          card.isRefMessage !== true ||
          card.refMessageStatus !== 0 ||
          card.conversationType !== (group ? 2 : 1) ||
          card.conversationId !== selected ||
          card.currentMessage?.serverId !== m.serverId ||
          card.currentMessage.conversationId !== selected ||
          !senderOK(card)
        )
          return missing
        const source = mounted.get(original)
        if (
          source &&
          (!normal(source) ||
            source.type !== card.type ||
            source.sender !== card.sender ||
            source.conversationId !== selected ||
            !/^\d{1,20}$/.test(source.indexInConversation?.toString()) ||
            BigInt(source.indexInConversation.toString()) >= BigInt(m.indexInConversation.toString()))
        )
          return missing
        const { text, media } = decode(card, m.serverId, true)
        if (!group && !text && !media) return missing
        const side = card.isFromMe ? 'out' : 'in'
        return {
          quote: { original, side, text, ...(group && { sender: card.sender }) },
          media: media && { ...media, quoted: original },
        }
      }
      const seen = new Set<string>()
      const temporary = (value?: string) => value == null || value === '' || value === '0'
      let sending = false

      for (const node of nodes) {
        const msg = fiberOf(node)?.return?.memoizedProps?.message
        if (
          !msg ||
          msg.conversationType !== (group ? 2 : 1) ||
          msg.conversationId !== selected ||
          typeof msg.isStrangerMessage !== 'boolean' ||
          (!senderOK(msg) &&
            !(group && msg.isNormalMsg === false && msg.sender === '0' && msg.isFromMe === false))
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
        // Keep the position of notices on either side, never their contents.
        const ignored = normal(msg) ? notice(node, msg) : group
        // A stranger-marked or recalled row contributes only its position.
        const { text = '', media } = !ignored && normal(msg) ? decode(msg, msg.serverId, !msg.isFromMe) : {}
        const reference = text && (group || !msg.isFromMe) ? quoted(node, msg) : undefined
        const mentions =
          group && Array.isArray(msg.mentionedUsers)
            ? [...new Set(msg.mentionedUsers.filter((uid) => typeof uid === 'string'))]
            : []
        const mentionedUsers = mentions.filter((uid) => /^[1-9]\d{0,19}$/.test(uid))
        const mention: GroupInfo['mention'] = mentions.includes(owner)
          ? 'me'
          : mentions.some((v) => v !== '0' && v !== '-1' && v !== 'all')
            ? 'other'
            : mentions.length
              ? 'all'
              : undefined
        rows.push({
          raw: msg.serverId,
          ...(group && {
            group: {
              sender: msg.sender,
              ...(owner && { selfUid: owner }),
              mention,
              ...(mentionedUsers.length && { mentionedUsers }),
              sequence: index,
            },
          }),
          ignored,
          side: msg.isFromMe ? 'out' : 'in',
          text,
          media: reference?.media ?? media,
          quote: reference?.quote,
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
      const draft = editor.innerText.replace(/[\u200b\ufeff]/g, '').trim()
      if (sending) return draft ? 'sendingWithDraft' : 'sending'
      rows.sort((a, b) => Number(BigInt(a.index) - BigInt(b.index)))
      if (rows.some((r, i) => i > 0 && r.index === rows[i - 1]!.index)) return null
      return { rows: catchUp || group ? rows : rows.slice(-60), draft, empty: false }
    },
    { peer: { id: peer.id, uid: peer.uid }, owner, catchUp, origin, group },
  )
  if (group) {
    if (result === 'sending') throw new AwaitingReceipt('群聊消息正在等待服务器确认')
    if (typeof result === 'string' || result === undefined) throw new ChatLoading('群聊尚未加载完成')
    if (!result) throw new FriendUnavailable('无法核对群聊身份、成员身份或消息列表')
  }
  if (result === 'profile') throw new ChatLoading('单聊好友资料尚未加载完整')
  if (result === 'messages') throw new ChatLoading('单聊消息列表尚未显示')
  if (result === 'sending') throw new AwaitingReceipt('单聊消息正在等待服务器确认')
  if (result === 'sendingWithDraft') throw new ChatLoading('单聊消息正在等待服务器确认，已保留输入内容')
  if (result === null) throw new FriendUnavailable('无法可靠确认单聊对象或消息列表')
  if (!result) return
  return {
    ...result,
    rows: result.rows.map(({ raw, side, text, stamp, media, quote, ignored, group }) => ({
      raw,
      ...(group && { group }),
      ignored,
      side,
      text,
      media,
      quote,
      time: messageTime(stamp),
    })),
  }
}
