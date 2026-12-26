import assert from 'node:assert/strict'
import { DraftPresent, groupSignature, latest } from '../lib/browser.js'
import { groupEditor } from '../lib/groups.js'

// Synthetic decoded objects are bound to the same UI elements as the web client.
// The caller's intercepted routes also serve the account verification response.
export async function checkGroupBrowser(channel, context, account, owner, sender, profileBase) {
  const group = '9123456789012345678',
    id = 'group:' + group
  const fixture = async (route) => {
    if (route.request().resourceType() !== 'document') return route.fallback()
    return route.fulfill({
      contentType: 'text/html; charset=utf-8',
      body: `
    <!doctype html><div data-e2e=user-info><h1>测试账号</h1></div>
    <div data-e2e=im-entry><button data-e2e=something-button onclick="document.querySelector('main').hidden=false">消息</button></div>
    <main class="imContainer" hidden>
      <div class="conversationConversationListwrapper"></div>
      <section class=componentsRightPanelwrapper hidden>
        <h2 class=StackLayoutStackChatHeadertitle>群聊</h2>
        <div contenteditable=true class=messageEditorinputArea></div>
        <button class=messageMsgInputpublishBtn>发送</button>
      </section>
    </main>
    <script>
      fetch('${profileBase}self/')
      const main=document.querySelector('main')
      const panel=document.querySelector('section'), box=panel.querySelector('[contenteditable]')
      const bind=(el,props)=>{el.__reactFiber$mock={return:{memoizedProps:props}}}
      let selected,active
      window.sends=0
      for(const conversation of [{id:'21',type:1,isMember:true},{id:'22',type:2,isMember:false},{id:'${group}',type:2,isMember:true,participantCount:4}]){
        const item=document.createElement('div')
        item.dataset.e2e='conversation-item'
        item.innerHTML='<span class=conversationConversationItemtitle>同名</span>'
        bind(item,{conversation})
        item.onmousedown=()=>{
          selected=conversation
          bind(panel.querySelector('h2'),{curConversation:conversation})
          panel.hidden=false
          add(10,'图片',false)
          add(11,'来信',false)
          add(12,'群友插话',false)
        }
        main.firstElementChild.append(item)
      }
      const mentionMembers=[{uid:'${sender}',name:'目标群友'},{uid:'987654321012345',name:'另一个群友'}]
      function showMentions(){
        let list=panel.querySelector('.messageMsgInputmentionContainer')
        if(list) list.remove()
        list=document.createElement('div')
        list.className='messageMsgInputmentionContainer'
        for(const member of mentionMembers){
          const item=document.createElement('div')
          item.className='MentionMentionItemcontainer'
          item.textContent=member.name
          item.__reactFiber$mention={memoizedProps:{mentionItemInfo:{uid:member.uid}}}
          item.onclick=()=>{
            list.remove()
            box.innerHTML=''
            const outer=document.createElement('span')
            outer.dataset.fakeText=' '
            outer.contentEditable='false'
            const inner=document.createElement('span')
            inner.dataset.uuid='mention2'
            inner.dataset.apmAction='输入框@'
            inner.textContent='@'+member.name+' '
            outer.append(inner)
            box.append(outer)
            box.dataset.mentions=member.uid
          }
          list.append(item)
        }
        panel.append(list)
      }
      box.addEventListener('input',()=>{if(box.innerText.endsWith('@')) showMentions()})
      function add(n,text,isFromMe,source){
        const serverId=String(n)
        const message={serverId,conversationType:2,conversationId:selected.id,indexInConversation:serverId,type:7,
          isNormalMsg:true,isStrangerMessage:false,isRecalled:false,serverStatus:0,isFromMe,
          sender:isFromMe?'${owner}':'${sender}',createdAt:new Date(),content:JSON.stringify({text}),
          mentionedUsers:n===11?['${owner}']:isFromMe&&box.dataset.mentions?[box.dataset.mentions]:[]}
        const row=document.createElement('div')
        row.dataset.messageServerId=serverId
        bind(row,{message})
        const body=document.createElement('div')
        body.dataset.e2e='msg-item-content'
        body.textContent=text
        if(n===10){
          message.type=27
          const canvas=document.createElement('canvas')
          canvas.width=canvas.height=100
          canvas.getContext('2d').fillRect(0,0,100,100)
          body.innerHTML='<div class="MessageItemImageImageBox"><img class="commonMyImageimgReal MessageItemImageImage"></div>'
          body.querySelector('img').src=canvas.toDataURL('image/webp')
        }
        row.append(body)
        if(n===15 || n===21){
          message.type=1
          message.content=JSON.stringify({aweType:255,scene:'continued_chat',tips:text})
          row.className='messageMessageBoxisFullRowCenterMessage'
          row.innerHTML='<div class="messageMessageBoxfullRowContent"><div class="SystemNormalSystemcontainer"></div></div>'
          row.querySelector('.SystemNormalSystemcontainer').textContent=text
        }
        if(source){
          message.referenceInfo={referenced_message_id:source.serverId,ref_message_type:'7',referenced_message_status:0}
          const ref=document.createElement('span')
          ref.className='MessageBoxRefContainerrefContainer'
          ref.textContent='引用'
          bind(ref,{refMessage:{...source,visible:true,isRefMessage:true,refMessageStatus:0,currentMessage:message}})
          row.append(ref)
        }
        panel.prepend(row)
        body.oncontextmenu=e=>{
          e.preventDefault()
          const menu=document.createElement('div')
          menu.className='MessageOperatePopWindowwrapper'
          menu.innerHTML='<button class=MessageOperatePopBodybuttonItem><span class=MessageOperatePopBodydesc>回复</span></button>'
          bind(menu.querySelector('span'),{message,messageBodyElement:body})
          menu.firstElementChild.onclick=()=>{
            menu.remove()
            active=message
            const ref=document.createElement('div')
            ref.className='MsgInputReferenceref_box'
            ref.innerHTML='<button class=MsgInputReferencecolumnArea3>取消</button>'
            bind(ref,{message})
            ref.firstElementChild.onclick=()=>{ref.remove();active=undefined}
            panel.append(ref)
            box.innerHTML='<span data-fake-text>@群友</span>'
          }
          panel.append(menu)
        }
      }
      panel.querySelector('.messageMsgInputpublishBtn').onclick=()=>{
        window.sends++
        add(window.sends===1?14:20,box.innerText,true,active)
        add(window.sends===1?15:21,'已连续互聊 3 天，点亮 “聊天火花”',true)
        box.innerText=''
        delete box.dataset.mentions
        panel.querySelector('.MsgInputReferenceref_box')?.remove()
      }
    </script>`,
    })
  }
  const path = 'https://www.douyin.com/user/self'
  await context.route(path, fixture)
  try {
    assert.deepEqual((await channel.groups(account, () => true)).items, [{ id, name: '同名', members: 4 }])
    const before = await channel.read(id, true)
    const page = context.pages().findLast((p) => p.url() === path)
    assert.equal(before[1].group.mention, 'me')
    const target = {
      sender,
      signature: groupSignature(before[1]),
      knownOutgoing: [],
      related: [{ id: '10', signature: groupSignature(before[0]) }],
    }
    const readPhoto = (t) => channel.media(id, before[0].media, '11', new AbortController().signal, true, t)
    await assert.rejects(readPhoto({ ...target, related: [] }))
    await assert.rejects(readPhoto({ ...target, sender: '123' }))
    assert.equal((await readPhoto(target)).frames.length, 1)
    const recall = (value) =>
      page.evaluate((recalled) => {
        const row = document.querySelector('[data-message-server-id="10"]')
        row.__reactFiber$mock.return.memoizedProps.message.isRecalled = recalled
      }, value)
    let valid = true
    const send = (prepare, override = target) =>
      channel.send(id, account, '11', '离线回复', () => valid, prepare, [], [], override)
    await recall(true)
    await assert.rejects(readPhoto(target))
    assert.equal(await send(async () => {}), false)
    await recall(false)
    assert.equal(await send(async () => {}, { ...target, sender: '123' }), false)
    assert.equal(
      await send(async () => {
        valid = false
      }),
      false,
    )
    assert.deepEqual(await groupEditor(page), { draft: '' })
    valid = true
    assert.equal(await send(async () => page.locator('[contenteditable]').fill('本人草稿')), false)
    assert.equal((await groupEditor(page)).draft, '本人草稿')
    await assert.rejects(channel.read(id), DraftPresent)
    await page.locator('[contenteditable]').fill('')
    assert.equal(await channel.reopenIfEmpty(id), false)
    await page.locator('.MsgInputReferencecolumnArea3').click()
    const result = await send(async () => page.evaluate(() => add(13, '又有人插话', false)))
    assert.equal(result.id, '14')
    assert.deepEqual(
      result.messages.slice(-3).map((m) => m.id),
      ['13', '14', '15'],
    )
    assert.equal(result.messages.at(-1).ignored, true)
    const after = await channel.read(id)
    assert.equal(latest(after), '14')
    assert.equal(after.at(-2).quote.original, '11')
    assert.equal(after.at(-2).text, '离线回复')
    assert.equal(await send(async () => {}), false)
    assert.equal(await page.evaluate(() => window.sends), 1)
    await page.evaluate(() => add(16, '请点名回复', false))
    const mentionBefore = await channel.read(id)
    const mentionAnchor = mentionBefore.at(-1)
    const mentionTarget = {
      sender,
      signature: groupSignature(mentionAnchor),
      knownOutgoing: [],
    }
    const mentioned = await channel.send(
      id,
      account,
      mentionAnchor.id,
      '点名回复',
      () => valid,
      async () => {},
      [],
      [],
      mentionTarget,
      [sender],
    )
    assert.equal(mentioned.id, '20')
    const mentionedRows = await channel.read(id)
    const echoed = mentionedRows.find((row) => row.id === mentioned.id)
    assert.deepEqual(echoed.group.mentionedUsers, [sender])
    assert.match(echoed.text, /点名回复$/)
    assert.equal(await page.evaluate(() => window.sends), 2)
    await channel.release(id)
  } finally {
    await context.unroute(path, fixture)
  }
}
