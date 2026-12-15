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
let marked=false
const state={
  account:'小漫 · 尾号 0726',phase:'ready',note:'账号已登录，点击「开始运行」后才会读取指定会话。',
  settings:{...defaults,mode:'draft',workspace:'chat',provider:'demo',model:'demo-chat'},
  revision:0,checked:Date.now(),friends:[{name:'阿澈',id:'test_01232A',enabled:true,until:0}],
  stats:{received:12,sent:6,calls:8,tokens:1840},logs:[],uncertain:[],drafts:[]
}
window.fetch=async(url,init)=>{
  const body=JSON.parse(init.body||'{}')
  const json=value=>Response.json(value)
  if (typeof url==='string' && url.startsWith('https://api.github.com/')) {
    const path=new URL(url).pathname
    if(path.endsWith('/tags'))return json([next,pkg.version].map(version=>({name:'v'+version,commit:{sha}})))
    if(path.endsWith('/contents/package.json'))return json({...pkg,version:next})
    return json({tag_name:path.split('/').at(-1),body:'离线示例 · 此处展示所选版本的发布说明。点击更新只会模拟安装。'})
  }
  if(body.op==='catalog')return json({workspaces:[{id:'chat',name:'抖音漫游'}],models:[{id:'demo-chat',name:'示例模型',providerName:'本地预览',provider:'demo'}]})
  if(body.op==='efforts')return json([{id:'low',name:'低'},{id:'high',name:'高'}])
  if(body.op==='configure'){
    if(state.phase==='running'){state.phase='ready';state.note='已暂停，设置已保存。';state.drafts=[]}
    state.settings=body.settings;state.revision++
  }
  if(body.op==='start'){
    state.phase='running';state.note='模拟运行中，不会向外发送消息。'
    state.drafts=state.settings.mode==='draft'?[{id:'test',peer:state.friends[0].id,input:'周末想去海边走走，你觉得呢？',text:'好呀，记得帮我看看落日！',prefix:marked?'':firstReplyPrefix(state.settings),expires:Date.now()+300000}]:[]
  }
  if(body.op==='trial'){
    const text=body.settings.role==='assistant'?'我是帮忙回消息的 AI 助手。':'我是小漫呀，怎么啦？'
    return json({action:'reply',text:formatReply(firstReplyPrefix(body.settings),text)})
  }
  if(body.op==='draft'){
    if(body.text && state.drafts[0]?.prefix)marked=true
    state.drafts=[]
  }
  if(body.op==='pause'||body.op==='stop'){
    state.phase=body.op==='stop'?'stopped':'ready'
    state.note=body.op==='stop'?'模拟后台已停止，保留本机登录。':'模拟已暂停'
    state.drafts=[]
  }
  if(body.op==='connect'){state.phase='ready';state.note='模拟后台已连接。'}
  if(body.op==='friend'&&['enable','disable'].includes(body.action))state.friends[0].enabled=body.action==='enable'
  if(['manual','logout','add','forgetAll'].includes(body.op)||['remove','forget'].includes(body.action))return Response.json({error:'此操作仅在安装插件后可用。'},{status:400})
  return json(state)
}
window.__ModuleLoader__={load({factory}){
  const manager={
    listBundles:async()=>({ok:true,value:[{name:pkg.name,version:pkg.version,update:'git',source:'github:tayvey/'+pkg.name+'#'+'b'.repeat(40)}]}),
    updateBundle:async()=>({ok:true,value:{step:'install',result:{application:'restart-required'}}})
  }
  factory(()=>React).apply({
    get:()=>manager,effect:start=>window.addEventListener('pagehide',start(),{once:true}),
    slots:{inject:(_,mount)=>mount(),register:(info,component)=>{
      if(info.name==='settings.section')createRoot(document.querySelector('main')).render(React.createElement(component))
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
await writeFile(
  'artifacts/preview.html',
  `<!doctype html><html lang="zh"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'"><title>抖音漫游 · 设置预览</title>
<style>body{font:14px "Segoe UI","Microsoft YaHei",sans-serif;margin:24px auto;padding:0 20px;max-width:700px;color:#252930;background:#fff}aside{color:#3569df;margin-bottom:18px;font-size:12px}button,input,textarea,select{font-family:inherit}@media(prefers-color-scheme:dark){body{background:#1c1c20;color:#efefef;color-scheme:dark}}</style>
<aside>离线交互预览　·　全部为示例数据，不会安装更新、登录、调用模型或发送消息</aside><main></main>
<script>${js.replaceAll('</script', '<\\/script')}</script></html>`,
)
