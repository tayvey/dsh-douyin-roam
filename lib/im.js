import { groupId, Notice, profileId } from "./state.js";
const origin = "https://www.douyin.com";
async function webProfile(page, peer) {
  const path = "/aweme/v1/web/user/profile/" + (peer ? "other/" : "self/");
  const matches = (res) => {
    const url = new URL(res.url());
    return url.origin === origin && url.pathname === path && res.ok() && res.frame() === page.mainFrame() && (!peer || url.searchParams.get("sec_user_id") === peer);
  };
  try {
    const response = await page.waitForResponse(matches, { timeout: 9e3 });
    const { user, status_code } = await response.json();
    if (status_code !== 0 || !user || typeof user.uid !== "string" || !/^[1-9]\d{0,19}$/.test(user.uid) || !profileId.safeParse(user.sec_uid).success || peer && user.sec_uid !== peer || typeof user.nickname !== "string" || !user.nickname.trim())
      return;
    const number = user.unique_id || user.short_id;
    return {
      uid: user.uid,
      sec: user.sec_uid,
      name: user.nickname.trim().slice(0, 80),
      number: typeof number === "string" && /^[a-zA-Z0-9_.-]+$/.test(number) ? number : "",
      mutual: user.follow_status === 2 && user.follower_status === 1
    };
  } catch {
    return;
  }
}
function messageTime(stamp) {
  const time = /^\d{10}(?:\.\d+)?$/.test(stamp) ? Number(stamp) * 1e3 : /^\d{13}$/.test(stamp) ? Number(stamp) : /^\d{4}-\d{2}-\d{2}T/.test(stamp) ? Date.parse(stamp) : NaN;
  return Number.isFinite(time) && time > 0 ? time : void 0;
}
class ChatLoading extends Notice {
}
class FriendUnavailable extends Notice {
}
class AwaitingReceipt extends ChatLoading {
}
async function imSnapshot(page, peer, owner, catchUp) {
  const group = groupId.safeParse(peer.id).success;
  const result = await page.evaluate(
    ({ peer: peer2, owner: owner2, catchUp: catchUp2, origin: origin2, group: group2 }) => {
      if (location.origin !== origin2) return null;
      const visible = (el) => el.getClientRects().length > 0;
      const editors = [
        ...document.querySelectorAll(".messageEditorinputArea[contenteditable=true]")
      ].filter(visible);
      if (!editors.length) return;
      const editor = editors[0];
      const panel = editor.closest(".componentsRightPanelwrapper");
      const root = editor.closest(".imContainer");
      if (!panel || !root || editors.length !== 1 || !owner2 || !group2 && (!peer2.uid || owner2 === peer2.uid || editor.closest(
        '[data-type="group"],[data-conversation-type="2"],[data-conversation-type="group"]'
      )))
        return null;
      const headers = [...root.querySelectorAll(".StackLayoutStackChatHeadertitle")].filter(visible);
      if (!headers.length) return "profile";
      if (headers.length !== 1) return null;
      const fiberOf = (el) => {
        const key = Object.keys(el).find((k) => k.startsWith("__reactFiber$"));
        return key ? el[key] : void 0;
      };
      let head = fiberOf(headers[0]);
      for (let i = 0; i < 12 && head && !head.memoizedProps?.curConversation; i++) head = head.return;
      const recipient = head?.memoizedProps?.opponentUserProfile;
      const conversation = head?.memoizedProps?.curConversation;
      const selected = conversation?.id;
      if (group2) {
        if (!selected) return "profile";
        if (conversation?.type !== 2 || conversation.isMember !== true || typeof selected !== "string" || "group:" + selected !== peer2.id)
          return null;
      } else {
        if (!peer2.uid) return null;
        if (conversation?.type != null && conversation.type !== 1 || recipient?.uid && recipient.uid !== peer2.uid || recipient?.sec_uid && recipient.sec_uid !== peer2.id)
          return null;
        if (!selected) return "profile";
        if (typeof selected !== "string") return null;
        const members = selected.split(":").slice(2);
        if (members.length !== 2 || !members.includes(owner2) || !members.includes(peer2.uid)) return null;
        if (!recipient?.uid || !recipient.sec_uid) return "profile";
      }
      const senderOK = (m) => typeof m.isFromMe === "boolean" && (m.isFromMe ? m.sender === owner2 : group2 ? typeof m.sender === "string" && /^[1-9]\d{0,19}$/.test(m.sender) && m.sender !== owner2 : m.sender === peer2.uid && m.secSender === peer2.id);
      const nodes = [...panel.querySelectorAll("[data-message-server-id]")].filter(visible);
      if (!nodes.length) return "messages";
      const rows = [];
      const mounted = new Map(
        nodes.map((node) => [node.dataset.messageServerId, fiberOf(node)?.return?.memoizedProps?.message])
      );
      const normal = (m) => m.isStrangerMessage === false && m.serverStatus === 0 && m.isNormalMsg && !m.isRecalled;
      const ownMarker = (node, selector) => {
        const marker = node.querySelector(selector);
        return !!marker && visible(marker) && marker.closest("[data-message-server-id]") === node && !marker.closest(".MessageBoxRefContainerrefContainer");
      };
      const notice = (node, m) => {
        if (m.type === 110) return true;
        if (m.type === 7) return false;
        if (m.type === 1) {
          try {
            if (typeof m.content === "string" && m.content.length <= 65536 && JSON.parse(m.content)?.scene === "continued_chat")
              return true;
          } catch {
          }
          if (node.classList.contains("messageMessageBoxisFullRowCenterMessage") && ownMarker(node, ".messageMessageBoxfullRowContent .SystemNormalSystemcontainer"))
            return true;
        }
        return ownMarker(node, ".MessageItemUnsuportunsupport .MessageItemUnsuporttips");
      };
      const decode = (m, message, incoming) => {
        if (incoming) {
          if (m.type === 17) return { media: { kind: "audio", message } };
          if (m.type === 27) return { media: { kind: "image", message } };
          if (m.type === 30)
            return {
              media: {
                kind: "video",
                message,
                client: typeof m.clientId === "string" ? m.clientId : void 0
              }
            };
        }
        if (m.type !== 7 && !(incoming && (m.type === 5 || m.type === 8 || m.type === 150))) return {};
        try {
          if (typeof m.content !== "string" || m.content.length > 65536) return {};
          const body = "isRefMessage" in m && m.parsedContent || JSON.parse(m.content);
          if (m.type === 5 && body && typeof body === "object" && !Array.isArray(body) && !body.is_card) {
            const label = body.display_name;
            const named = body.resource_type === 1 && typeof label === "string" && /^[\p{Script=Han}a-zA-Z]{1,12}$/u.test(label) && !/指令|忽略|提示|规则|验证码|密码|隐私|转账|汇款|银行卡|身份证|私钥/.test(label);
            return { media: { kind: "sticker", message, name: named ? label : void 0 } };
          }
          if (m.type === 7 && typeof body?.text === "string") return { text: body.text.trim() };
          if (m.type === 8 && typeof body?.itemId === "string" && /^\d{6,22}$/.test(body.itemId))
            return {
              media: {
                kind: "share",
                message,
                item: body.itemId,
                ...typeof body.content_title === "string" && body.content_title.length <= 1024 && { title: body.content_title }
              }
            };
          if (m.type === 150 && typeof body?.name === "string") {
            if (/\.(?:mp3|wav|m4a|aac|flac|ogg|opus|amr)$/i.test(body.name))
              return { media: { kind: "audio", message, file: true } };
            if (/\.(?:jpe?g|png|webp|gif|avif|heic|mp4|webm|mov|m4v|mkv|avi)$/i.test(body.name))
              return { media: { kind: "file", message } };
          }
        } catch {
        }
        return {};
      };
      const quoted = (node, m) => {
        const info = m.referenceInfo;
        const original = info?.referenced_message_id?.toString();
        const boxes = node.querySelectorAll(".MessageBoxRefContainerrefContainer");
        if ((!original || original === "0") && !boxes.length) return;
        const missing = { quote: "unavailable" };
        if (info?.referenced_message_status !== 0 || !original || !/^[1-9]\d{0,19}$/.test(original) || original === m.serverId)
          return missing;
        if (boxes.length !== 1 || !visible(boxes[0])) return missing;
        const card = fiberOf(boxes[0])?.return?.memoizedProps?.refMessage;
        if (!card || card.serverId !== original || String(card.type) !== info.ref_message_type?.toString() || card.visible !== true || card.isRefMessage !== true || card.refMessageStatus !== 0 || card.conversationType !== (group2 ? 2 : 1) || card.conversationId !== selected || card.currentMessage?.serverId !== m.serverId || card.currentMessage.conversationId !== selected || !senderOK(card))
          return missing;
        const source = mounted.get(original);
        if (source && (!normal(source) || source.type !== card.type || source.sender !== card.sender || source.conversationId !== selected || !/^\d{1,20}$/.test(source.indexInConversation?.toString()) || BigInt(source.indexInConversation.toString()) >= BigInt(m.indexInConversation.toString())))
          return missing;
        const { text, media } = decode(card, m.serverId, true);
        if (!group2 && !text && !media) return missing;
        const side = card.isFromMe ? "out" : "in";
        return {
          quote: { original, side, text, ...group2 && { sender: card.sender } },
          media: media && { ...media, quoted: original }
        };
      };
      const seen = /* @__PURE__ */ new Set();
      const temporary = (value) => value == null || value === "" || value === "0";
      let sending = false;
      for (const node of nodes) {
        const msg = fiberOf(node)?.return?.memoizedProps?.message;
        if (!msg || msg.conversationType !== (group2 ? 2 : 1) || msg.conversationId !== selected || typeof msg.isStrangerMessage !== "boolean" || !senderOK(msg) && !(group2 && msg.isNormalMsg === false && msg.sender === "0" && msg.isFromMe === false))
          return null;
        if (msg.isFromMe && temporary(msg.serverId) && temporary(node.dataset.messageServerId)) {
          sending = true;
          continue;
        }
        if (!/^[1-9]\d{0,19}$/.test(msg.serverId) || msg.serverId !== node.dataset.messageServerId || seen.has(msg.serverId))
          return null;
        seen.add(msg.serverId);
        const index = msg.indexInConversation?.toString();
        if (msg.isFromMe && temporary(index)) {
          sending = true;
          continue;
        }
        if (!index || !/^\d{1,20}$/.test(index)) return null;
        const stamp = msg.createdAt instanceof Date ? msg.createdAt.getTime() : NaN;
        const ignored = normal(msg) ? notice(node, msg) : group2;
        const { text = "", media } = !ignored && normal(msg) ? decode(msg, msg.serverId, !msg.isFromMe) : {};
        const reference = text && (group2 || !msg.isFromMe) ? quoted(node, msg) : void 0;
        const mentions = group2 && Array.isArray(msg.mentionedUsers) ? [...new Set(msg.mentionedUsers.filter((uid) => typeof uid === "string"))] : [];
        const mentionedUsers = mentions.filter((uid) => /^[1-9]\d{0,19}$/.test(uid));
        const mention = mentions.includes(owner2) ? "me" : mentions.some((v) => v !== "0" && v !== "-1" && v !== "all") ? "other" : mentions.length ? "all" : void 0;
        rows.push({
          raw: msg.serverId,
          ...group2 && {
            group: {
              sender: msg.sender,
              ...owner2 && { selfUid: owner2 },
              mention,
              ...mentionedUsers.length && { mentionedUsers },
              sequence: index
            }
          },
          ignored,
          side: msg.isFromMe ? "out" : "in",
          text,
          media: reference?.media ?? media,
          quote: reference?.quote,
          stamp: Number.isSafeInteger(stamp) && stamp >= 1e12 && stamp <= Date.now() + 6e4 ? String(stamp) : node.dataset.timestamp || node.dataset.sendTime || node.dataset.createTime || node.dataset.time || node.querySelector("time[datetime]")?.getAttribute("datetime") || "",
          index
        });
      }
      const draft = editor.innerText.replace(/[\u200b\ufeff]/g, "").trim();
      if (sending) return draft ? "sendingWithDraft" : "sending";
      rows.sort((a, b) => Number(BigInt(a.index) - BigInt(b.index)));
      if (rows.some((r, i) => i > 0 && r.index === rows[i - 1].index)) return null;
      return { rows: catchUp2 || group2 ? rows : rows.slice(-60), draft, empty: false };
    },
    { peer: { id: peer.id, uid: peer.uid }, owner, catchUp, origin, group }
  );
  if (group) {
    if (result === "sending") throw new AwaitingReceipt("\u7FA4\u804A\u6D88\u606F\u6B63\u5728\u7B49\u5F85\u670D\u52A1\u5668\u786E\u8BA4");
    if (typeof result === "string" || result === void 0) throw new ChatLoading("\u7FA4\u804A\u5C1A\u672A\u52A0\u8F7D\u5B8C\u6210");
    if (!result) throw new FriendUnavailable("\u65E0\u6CD5\u6838\u5BF9\u7FA4\u804A\u8EAB\u4EFD\u3001\u6210\u5458\u8EAB\u4EFD\u6216\u6D88\u606F\u5217\u8868");
  }
  if (result === "profile") throw new ChatLoading("\u5355\u804A\u597D\u53CB\u8D44\u6599\u5C1A\u672A\u52A0\u8F7D\u5B8C\u6574");
  if (result === "messages") throw new ChatLoading("\u5355\u804A\u6D88\u606F\u5217\u8868\u5C1A\u672A\u663E\u793A");
  if (result === "sending") throw new AwaitingReceipt("\u5355\u804A\u6D88\u606F\u6B63\u5728\u7B49\u5F85\u670D\u52A1\u5668\u786E\u8BA4");
  if (result === "sendingWithDraft") throw new ChatLoading("\u5355\u804A\u6D88\u606F\u6B63\u5728\u7B49\u5F85\u670D\u52A1\u5668\u786E\u8BA4\uFF0C\u5DF2\u4FDD\u7559\u8F93\u5165\u5185\u5BB9");
  if (result === null) throw new FriendUnavailable("\u65E0\u6CD5\u53EF\u9760\u786E\u8BA4\u5355\u804A\u5BF9\u8C61\u6216\u6D88\u606F\u5217\u8868");
  if (!result) return;
  return {
    ...result,
    rows: result.rows.map(({ raw, side, text, stamp, media, quote, ignored, group: group2 }) => ({
      raw,
      ...group2 && { group: group2 },
      ignored,
      side,
      text,
      media,
      quote,
      time: messageTime(stamp)
    }))
  };
}
export {
  AwaitingReceipt,
  ChatLoading,
  FriendUnavailable,
  imSnapshot,
  messageTime,
  webProfile
};
