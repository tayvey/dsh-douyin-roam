// Render the built DSH client against an in-memory demo host. No account or network access.
import { build } from 'esbuild'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
const { name, version, dsh } = JSON.parse(await readFile('package.json', 'utf8'))
const runtime = await build({
  stdin: {
    contents: `
import React from 'react'
import {createRoot} from 'react-dom/client'
import {defaults,firstReplyPrefix,formatReply} from './lib/shared.js'
const pkg=__DEMO_PKG__
const next=pkg.version.replace(/[0-9]+$/, n=>String(Number(n)+1))
const sha='a'.repeat(40)
let checkedForUpdates=false
const mutuals=[
  {id:'test_01232A',name:'阿澈'},
  {id:'test_9H4T6K',name:'林小满'},
  {id:'test_Z6A8WF',name:'松果'},
  {id:'test_4EX2V9',name:'云朵收集员'},
  {id:'test_0T5Y2P',name:'松果'},
]
const groups=[
  {id:'group:84926531',name:'周末去哪儿',members:8},
  {id:'group:62835401',name:'电影放映室',members:16},
  {id:'group:64324090',name:'周末去哪儿',members:5}
]
const state={
  groups:[],
  browser:{mode:'auto'},activeBrowser:'edge',browserPending:false,
  account:'示例账号 · 尾号 0726',phase:'ready',roaming:true,autoReply:false,note:'账号已登录，开启自动回复后才会读取指定会话。',
  settings:{...defaults,workspace:'chat',provider:'demo',model:'demo-chat'},
  revision:0,checked:Date.now(),friends:[{name:'阿澈',id:'test_01232A',enabled:true,until:0}],
  stats:{received:12,sent:6,calls:8,tokens:1840},
  logs:[
    {at:Date.now()-45000,message:'已在原会话确认回复。'},
    {at:Date.now()-180000,message:'本人接管已结束，该会话已恢复自动回复。'}
  ],uncertain:[],resumeAfterTakeover:false
}
window.fetch=async(url,init)=>{
  const body=JSON.parse(init.body||'{}')
  const json=value=>Response.json(value)
  if (typeof url==='string' && url.startsWith('https://api.github.com/')) {
    const path=new URL(url).pathname
    if(path.endsWith('/tags')){
      const versions=checkedForUpdates?[next,pkg.version]:[pkg.version]
      checkedForUpdates=true
      return json(versions.map(version=>({name:'v'+version,commit:{sha:version===next?sha:'b'.repeat(40)}})))
    }
    if(path.endsWith('/contents/package.json'))return json({...pkg,version:new URL(url).searchParams.get('ref')===sha?next:pkg.version})
    return json({tag_name:path.split('/').at(-1),body:'离线示例 · 此处展示所选版本的发布说明。点击更新只会模拟安装。'})
  }
  if(body.op==='catalog')return json({workspaces:[{id:'chat',name:'抖音漫游'}],models:[{id:'demo-chat',name:'示例模型',providerName:'本地预览',provider:'demo',vision:true}]})
  if(body.op==='efforts')return json([{id:'low',name:'低'},{id:'high',name:'高'}])
  if(body.op==='setBrowser'){
    state.browser=body.browser
    state.browserPending=!!state.activeBrowser&&body.browser.mode!=='edge'&&body.browser.mode!=='auto'
  }
  if(body.op==='configure'){
    body.settings.aiName=body.settings.aiName.trim()
    state.settings=body.settings;state.revision++
  }
  if(body.op==='start'){
    state.autoReply=true;state.phase='running';state.note='模拟运行中，不会向外发送消息。'
  }
  if(body.op==='writePersona'){
    return json({persona:'你有点慢热，刚认识时话不多，熟了就很会接梗。平时回消息一两句就够，偶尔用冷幽默逗朋友笑。朋友认真聊心事时，你会收起玩笑，顺着对方的话聊下去。很少用表情，语气自然随意。'})
  }
  if(body.op==='trial'){
    const name=body.settings.aiName.trim()
    const text=body.settings.role==='assistant'?'我是帮忙回消息的 AI 助手。':name?'我是'+name+'呀，怎么啦？':'是我呀，怎么啦？'
    return json({action:'reply',text:formatReply(firstReplyPrefix(body.settings),text)})
  }
  if(body.op==='pause'){
    state.autoReply=false
    if(state.phase==='running')state.phase='ready'
  }
  if(body.op==='stop'||body.op==='prepareUpdate'){
    state.activeBrowser=undefined;state.browserPending=false
    if(body.op==='stop')state.roaming=false
    state.phase='stopped';state.note='专用浏览器已关闭，保留本机登录。'
  }
  if(body.op==='connect'){state.activeBrowser=state.browser.mode==='chrome'?'chrome':'edge';state.roaming=true;state.phase=state.autoReply?'running':'ready';state.note='模拟后台已连接。'}
  if(body.op==='groups')return json({items:groups,partial:false})
  if(body.op==='addGroups')for(const g of groups){
    if(body.ids.includes(g.id)&&!state.groups.some(v=>v.id===g.id))state.groups.push({...g,enabled:true,until:0})
    if(state.autoReply&&state.groups.length&&state.phase==='ready')state.phase='running'
  }
  if(body.op==='mutuals')return json({items:mutuals,partial:false})
  if(body.op==='addFriends')for(const f of mutuals){
    if(body.ids.includes(f.id)&&!state.friends.some(v=>v.id===f.id))state.friends.push({...f,enabled:true,until:0})
    if(state.autoReply&&state.friends.length&&state.phase==='ready')state.phase='running'
  }
  if((body.op==='friend'||body.op==='group')&&body.action==='remove'){
    state.groups=state.groups.filter(g=>g.id!==body.id)
    state.friends=state.friends.filter(f=>f.id!==body.id)
    if(!state.friends.length&&!state.groups.length){
      if(state.phase==='running'){state.phase='ready';state.note='自动回复已开启，正在等待添加可回复的好友或群聊。'}
    }
  }
  if(['manual','logout','forgetAll'].includes(body.op)||body.action==='forget')return Response.json({error:'此操作仅在安装插件后可用。'},{status:400})
  return json(state)
}
const main=document.querySelector('main')
if(main.dataset.tab==='指定群聊'||main.dataset.tab==='指定好友'){
  if(main.dataset.tab==='指定群聊')state.groups=groups.slice(0,2).map(g=>({...g,enabled:true,until:0}))
  state.phase='running'
  state.autoReply=true
  state.note='模拟运行中，不会向外发送消息。'
  state.friends=mutuals.slice(0,3).map(f=>({...f,enabled:true,until:0}))
}
if(main.dataset.tab){
  const observer=new MutationObserver(()=>{
    const tab=Array.from(main.querySelectorAll('[role=tab]')).find(el=>el.textContent===main.dataset.tab)
    if(!tab)return
    observer.disconnect()
    tab.click()
  })
  observer.observe(main,{childList:true,subtree:true})
}
window.__ModuleLoader__={load({factory}){
  const manager={
    listBundles:async()=>({ok:true,value:[{name:pkg.name,version:pkg.version,update:'git',source:'github:tayvey/'+pkg.name+'#'+'b'.repeat(40)}]}),
    updateBundle:async()=>({ok:true,value:{step:'install',result:{application:'restart-required'}}})
  }
  factory(()=>React).apply({
    get:()=>manager,effect:start=>window.addEventListener('pagehide',start(),{once:true}),
    slots:{inject:(_,mount)=>mount(),register:(info,component)=>{
      if(info.name==='settings.section')createRoot(main).render(React.createElement(component))
      return ()=>{}
    }}
  })
}}
`,
    resolveDir: process.cwd(),
  },
  write: false,
  bundle: true,
  minify: true,
  platform: 'browser',
  define: { 'process.env.NODE_ENV': '"production"', __DEMO_PKG__: JSON.stringify({ name, version, dsh }) },
})
const js = runtime.outputFiles[0].text + '\n' + (await readFile('lib/client.js', 'utf8'))
await mkdir('artifacts', { recursive: true })
for (const [file, tab] of Object.entries({
  preview: '',
  friends: '指定好友',
  groups: '指定群聊',
  reply: '自动回复',
})) {
  await writeFile(
    'artifacts/' + file + '.html',
    `<!doctype html><html lang="zh"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'"><title>抖音漫游 · 设置预览</title>
<style>body{font:14px "Segoe UI","Microsoft YaHei",sans-serif;margin:24px auto;padding:0 20px;max-width:700px;color:#252930;background:#fff}aside{color:#3569df;margin-bottom:18px;font-size:12px}button,input,textarea,select{font-family:inherit}@media(prefers-color-scheme:dark){body{background:#1c1c20;color:#efefef;color-scheme:dark}}</style>
<aside>离线交互预览　·　全部为示例数据，不会安装更新、登录、调用模型或发送消息</aside><main data-tab="${tab}"></main>
<script>${js.replaceAll('</script', '<\\/script')}</script></html>`,
  )
}
