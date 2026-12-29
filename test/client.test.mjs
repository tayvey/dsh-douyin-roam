import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { JSDOM } from 'jsdom'
import React, { act } from 'react'
import { defaults } from '../lib/shared.js'
import { initial } from '../lib/state.js'

import pkg from '../package.json' with { type: 'json' }

const api = 'https://api.github.com/repos/tayvey/dsh-douyin-roam'
async function renderSettings(
  t,
  {
    github = () => new Response(null, { status: 404 }),
    manager,
    phase = 'stopped',
    autoReply = phase === 'running',
    settings = defaults,
    vision,
    friends = [],
    groups = [],
    groupList = [],
    waiting = [],
    retrying = [],
    withDraft = [],
    uncertain = [],
    logs = [],
    note = '',
    account = '',
    mutuals,
    writePersona,
    stop,
    logout,
    installed = pkg.version,
  } = {},
) {
  const dom = new JSDOM('<main></main>', { url: 'https://test.invalid/dsh/', runScripts: 'outside-only' })
  const w = dom.window
  globalThis.window = w
  globalThis.document = w.document
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  // React detects native input event support when the client module loads.
  const { createRoot } = await import('react-dom/client')
  const root = createRoot(w.document.querySelector('main'))
  const state = {
    browser: { mode: 'auto' },
    activeBrowser: ['running', 'ready', 'manual', 'manualLogin'].includes(phase) ? 'edge' : undefined,
    browserPending: false,
    phase,
    settings,
    roaming: phase !== 'stopped',
    autoReply,
    resumeAfterTakeover: false,
    note,
    revision: 0,
    account,
    friends,
    groups,
    waiting,
    retrying,
    withDraft,
    logs,
    stats: initial().stats,
    uncertain,
    feed: { configured: false, inWindow: false, running: false, paused: false, sessionCount: 0, limit: 0, recent: [] },
  }
  const ops = []
  const checks = []
  const disposers = []
  const dispose = () => {
    while (disposers.length) disposers.pop()()
  }
  t.after(async () => {
    await act(async () => root.unmount())
    dispose()
    w.close()
    delete globalThis.document
    delete globalThis.window
    delete globalThis.IS_REACT_ACT_ENVIRONMENT
  })
  w.fetch = async (url, opt) => {
    if (typeof url === 'string' && url.startsWith(api + '/')) {
      const path = url.slice(api.length)
      checks.push(path)
      assert.equal(opt.credentials, 'omit')
      assert.equal(opt.redirect, 'error')
      assert.equal(opt.referrerPolicy, 'no-referrer')
      assert.equal(opt.body, undefined)
      assert.deepEqual(Object.keys(opt.headers), ['Accept'])
      return github(path, opt)
    }
    assert.equal(url.href, 'https://test.invalid/dsh/api/dsh-douyin-roam')
    const data = opt.body ? JSON.parse(opt.body) : {}
    ops.push(data)
    if (data.op === 'catalog')
      return Response.json({
        workspaces: [{ id: 'w', name: '私聊' }],
        models: [{ id: 'm', name: 'Chat', provider: 'p', providerName: 'Provider', vision }],
      })
    if (data.op === 'efforts') return Response.json([{ id: 'lite', name: 'Lite' }])
    if (data.op === 'statistics')
      return Response.json({
        received: 5,
        sent: 3,
        calls: 4,
        tokens: 120,
        feed: { videos: 2, likes: 1, favorites: 1, comments: 0, shares: 0, failures: 0 },
      })
    if (data.op === 'openLogs') return Response.json({ path: '/tmp/run.log' })
    if (data.op === 'writePersona') return writePersona(data)
    if (data.op === 'trial') return Response.json({ action: 'reply', text: '试聊结果' })
    if (data.op === 'setBrowser') {
      state.browser = data.browser
      state.browserPending = !!state.activeBrowser
    }
    if (data.op === 'groups') return Response.json({ items: groupList, partial: false })
    if (data.op === 'addGroups')
      state.groups.push(
        ...groupList.filter((g) => data.ids.includes(g.id)).map((g) => ({ ...g, enabled: true, until: 0, shareEnabled: false })),
      )
    if (data.op === 'group' && data.action === 'remove')
      state.groups = state.groups.filter((g) => g.id !== data.id)
    if (data.op === 'mutuals') return mutuals()
    if (data.op === 'addFriends') {
      state.friends.push(...data.ids.map((id) => ({ id, name: '核验后昵称', enabled: true, until: 0, shareEnabled: false })))
    }
    if (data.op === 'friend' && data.action === 'remove')
      state.friends = state.friends.filter((f) => f.id !== data.id)
    if (data.op === 'contactPermission') {
      const contact = [...state.friends, ...state.groups].find((item) => item.id === data.id)
      if (contact) {
        if (data.permission === 'share') contact.shareEnabled = data.enabled
        else contact.enabled = data.enabled
      }
    }
    if (data.op === 'start') {
      state.phase = 'running'
      state.autoReply = true
    }
    if (data.op === 'pause') {
      state.autoReply = false
      state.resumeAfterTakeover = false
      if (state.phase === 'running') state.phase = 'ready'
    }
    if (data.op === 'logout' && logout) return logout(state)
    if (data.op === 'manual') {
      state.resumeAfterTakeover = state.phase === 'running'
      state.phase = !state.account || ['login', 'verify'].includes(state.phase) ? 'manualLogin' : 'manual'
    }
    if (data.op === 'stop' || data.op === 'prepareUpdate') {
      if (stop) return stop(state)
      if (data.op === 'stop') state.roaming = false
      state.activeBrowser = undefined
      state.browserPending = false
      state.phase = 'stopped'
    }
    if (data.op === 'configure') {
      state.revision++
      state.settings = data.settings
    }
    return Response.json(state)
  }
  let panel
  w.__ModuleLoader__ = {
    load({ id, factory }) {
      assert.equal(id, 'dsh-douyin-roam')
      const mod = factory((n) => {
        assert.equal(n, 'react')
        return React
      })
      mod.apply({
        get(name) {
          assert.equal(name, 'remote.pluginManager')
          return manager
        },
        effect(start) {
          disposers.push(start())
        },
        slots: {
          inject: (_, fn) => fn(),
          register: (o, c) => {
            if (o.name === 'settings.section') panel = c
            return () => {}
          },
        },
      })
    },
  }
  const client = await readFile('lib/client.js', 'utf8')
  w.eval(client.replace(JSON.stringify(pkg.version), JSON.stringify(installed)))
  const open = () => act(async () => root.render(React.createElement(panel)))
  const button = (text) =>
    [...w.document.querySelectorAll('button:not([role=tab])')].find((btn) => btn.textContent.includes(text))
  const tab = async (label) => {
    const node = [...w.document.querySelectorAll('[role=tab]')].find((el) => el.textContent === label)
    assert(node, label)
    await act(async () => node.click())
    assert.equal(node.getAttribute('aria-selected'), 'true')
    const panel = w.document.getElementById(node.getAttribute('aria-controls'))
    assert.equal(panel.hidden, false)
    assert.equal(panel.getAttribute('aria-labelledby'), node.id)
    assert.equal(w.document.querySelectorAll('[role=tabpanel]:not([hidden])').length, 1)
    return panel
  }
  const click = (text) =>
    act(async () => {
      const node = button(text)
      assert(node && !node.disabled, text)
      node.click()
    })
  await open()
  const select = async (label, value) =>
    act(async () => {
      const el = [...w.document.querySelectorAll('label')]
        .find((e) => e.textContent.includes(label))
        .querySelector('select')
      el.value = value
      el.dispatchEvent(new w.Event('change', { bubbles: true }))
    })
  return { root, open, click, button, select, tab, checks, ops, dispose }
}

for (const vision of [true, false, undefined]) {
  test('settings explain media handling and report only known model capabilities ' + vision, async (t) => {
    const { tab } = await renderSettings(t, {
      vision,
      settings: { ...defaults, workspace: 'w', provider: 'p', model: 'm' },
    })
    const config = await tab('运行配置')
    assert.equal(config.textContent.includes('Chat · 支持图片'), vision === true)
    assert.equal(config.textContent.includes('当前模型不支持图片输入'), vision === false)
    assert.doesNotMatch(config.textContent, /支持语音/)
    const reply = await tab('自动回复')
    assert.match(reply.textContent, /内置表情优先使用名称.*收藏表情.*本机保存并提交表情图/)
    assert.match(reply.textContent, /抖音自带的「转文字」.*不播放或上传音频.*记入聊天记忆/)
    assert.match(reply.textContent, /转写失败.*方言.*所选模型.*设定的语气/)
    assert.match(reply.textContent, /分享作品.*弹幕、评论.*纯文字模型.*观众观点仅供参考/)
    assert.match(reply.textContent, /视频打不开.*视频摘要.*聊天记忆/)
    assert.match(reply.textContent, /清空记忆不会删除 DSH 附件/)
  })
}

test('a slow chat keeps the reply switch on and identifies the waiting friend without a manual action', async (t) => {
  const { tab, click, ops } = await renderSettings(t, {
    phase: 'running',
    account: '示例账号',
    friends: ['friend-a', 'friend-b'].map((id) => ({ id, name: id, enabled: true, until: 0 })),
    waiting: ['friend-b'],
  })
  const reply = await tab('自动回复')
  assert.equal(reply.querySelector('[role=switch]').getAttribute('aria-checked'), 'true')
  assert.match(reply.textContent, /1 位好友的单聊正在加载/)
  await click('查看指定会话')
  const rows = [...document.querySelectorAll('.bar.row')].filter((el) => el.textContent.includes('friend-'))
  assert.equal(rows.length, 2)
  assert.doesNotMatch(rows[0].textContent, /等待单聊/)
  assert.match(rows[1].textContent, /等待单聊加载/)
  assert.equal(
    ops.some((op) => ['pause', 'stop', 'start', 'connect'].includes(op.op)),
    false,
  )
})

test('a failed friend check explains automatic recovery and distinguishes uncertain deliveries', async (t) => {
  const { tab, click } = await renderSettings(t, {
    phase: 'running',
    account: '示例账号',
    friends: ['friend-a', 'friend-b', 'friend-c'].map((id) => ({ id, name: id, enabled: true, until: 0 })),
    retrying: ['friend-a', 'friend-b'],
    uncertain: ['friend-b'],
  })
  const reply = await tab('自动回复')
  assert.match(reply.textContent, /2 位好友正在自动复查/)
  assert.match(reply.textContent, /合并回复漏掉的来信.*手动暂停和接管期间的消息不补发/)
  assert.doesNotMatch(reply.textContent, /发送结果待核对/)
  await click('查看指定会话')
  const rows = [...document.querySelectorAll('.bar.row')].filter((el) => el.textContent.includes('friend-'))
  assert.match(rows[0].textContent, /确认互关和单聊/)
  assert.match(rows[1].textContent, /核对发送结果，不会重发/)
  assert.doesNotMatch(rows[2].textContent, /自动复查|自动恢复/)
})

test('pending receipts are checked automatically without a manual confirmation button', async (t) => {
  const { tab, click, ops } = await renderSettings(t, {
    phase: 'running',
    account: '示例账号',
    friends: ['friend-a', 'friend-b'].map((id) => ({ id, name: id, enabled: true, until: 0 })),
    uncertain: ['friend-b'],
  })
  const reply = await tab('自动回复')
  assert.equal(reply.querySelector('[role=switch]').getAttribute('aria-checked'), 'true')
  assert.match(reply.textContent, /1 位好友的发送结果待核对.*不会重发/)
  await click('查看指定会话')
  const rows = [...document.querySelectorAll('.bar.row')].filter((el) => el.textContent.includes('friend-'))
  assert.doesNotMatch(rows[0].textContent, /核对发送/)
  assert.match(rows[1].textContent, /正在自动复查发送结果.*不会重发/)
  assert.doesNotMatch(rows[1].textContent, /已核对，恢复|我已核对/)
  assert.equal(
    ops.some((op) => ['pause', 'stop', 'start', 'connect'].includes(op.op)),
    false,
  )
})

test('a draft shows which friend needs attention while leaving the switch on', async (t) => {
  const { tab, click } = await renderSettings(t, {
    phase: 'running',
    account: '示例账号',
    friends: [{ id: 'friend-a', name: '测试', enabled: true, until: 0 }],
    withDraft: ['friend-a'],
    uncertain: ['friend-a'],
  })
  const reply = await tab('自动回复')
  assert.equal(reply.querySelector('[role=switch]').getAttribute('aria-checked'), 'true')
  assert.match(reply.textContent, /草稿，处理后自动复查/)
  assert.doesNotMatch(reply.textContent, /正在自动复查/)
  await click('查看指定会话')
  assert.match(document.body.textContent, /测试.*草稿清空后自动复查/)
})

test('the reply tab shows the actual interruption reason instead of asking a signed-in user to log in', async (t) => {
  const note = '无法可靠确认单聊对象或消息列表，已暂停。'
  const { tab } = await renderSettings(t, { phase: 'error', account: '示例账号', note })
  const reply = await tab('自动回复')
  assert.ok(reply.textContent.includes(note))
  assert.doesNotMatch(reply.textContent, /请先登录抖音账号/)
})

test('top navigation separates login, configuration, friends, replies and statistics without triggering actions', async (t) => {
  const { tab, ops, checks, click } = await renderSettings(t, {
    phase: 'ready',
    account: '示例账号',
    note: '后台已连接，AI 回复已暂停。开启后只处理新消息。',
    friends: [{ id: 'friend-a', enabled: true, name: '示例好友', until: 0 }],
    logs: [{ at: 1000, message: '已在原会话确认回复。' }],
  })
  const tabs = [...document.querySelectorAll('[role=tablist] [role=tab]')]
  assert.deepEqual(
    tabs.map((el) => el.textContent),
    ['账号登录', '运行配置', '指定会话', '自动回复', '自动刷流', '统计'],
  )
  assert.equal(tabs[0].getAttribute('aria-selected'), 'true')
  const account = await tab('账号登录')
  assert.match(account.textContent, /示例账号.*账号已登录.*人工接管/)
  assert.doesNotMatch(
    account.textContent,
    /自动回复|开启后只处理新消息|我同意|示例好友|今日收到|模型调用|Token/,
  )
  assert.equal(account.querySelector('input,select,textarea,[role=switch]'), null)
  await click('退出 / 换号')
  assert.match(account.textContent, /确认清除并退出/)

  const config = await tab('运行配置')
  assert.ok(config.querySelector('[aria-label="性格"]'))
  assert.doesNotMatch(config.textContent, /我同意|今日收到|本人接管/)
  const friends = await tab('指定会话')
  assert.match(friends.textContent, /示例好友/)
  assert.match(friends.textContent, /选择互关好友/)
  assert.match(friends.textContent, /群聊/)
  assert.ok(friends.querySelector('[aria-label="允许对示例好友自动回复"]'))
  assert.ok(friends.querySelector('[aria-label="允许向示例好友分享作品"]'))
  assert.doesNotMatch(friends.textContent, /主页链接|验证并添加/)
  assert.equal(friends.querySelector('[aria-label="好友主页链接"]'), null)
  assert.match(friends.textContent, /清空全部记忆/)
  const reply = await tab('自动回复')
  assert.ok(reply.querySelector('[role=switch]'))
  assert.match(reply.textContent, /所选模型提供方.*回复规则.*本人接管/)
  assert.deepEqual(
    [...reply.querySelectorAll('.rules label')].map((label) => label.textContent),
    ['合并连发（秒）', '本人接管（分钟）'],
  )
  assert.equal(reply.querySelector('input[type=time]'), null)
  assert.doesNotMatch(reply.textContent, /静默|回复上限/)
  assert.doesNotMatch(reply.textContent, /今日收到|已在原会话确认回复/)
  const stats = await tab('统计')
  assert.match(stats.textContent, /运行统计.*近24小时.*收到消息.*已回复.*模型调用.*Token 用量/)
  assert.match(stats.textContent, /处理视频.*2.*点赞.*1.*分享.*0/)
  assert.match(stats.textContent, /日志文件上限（MB）.*默认 500 MB.*打开运行记录日志文件/)
  assert.match(stats.textContent, /自动刷流.*处理视频.*2.*点赞.*1.*分享.*0.*清空刷流记忆/)
  assert.doesNotMatch(stats.textContent, /已在原会话确认回复/)
  assert.doesNotMatch(stats.textContent, /退出|我同意|清空全部记忆/)
  assert.doesNotMatch((await tab('账号登录')).textContent, /确认清除并退出/)
  assert.deepEqual(
    ops.filter((o) => o.op).map((o) => o.op),
    ['catalog', 'statistics'],
  )
  assert.deepEqual(checks, [firstTags])
})

test('advanced browser settings work before login and keep unrelated edits separate', async (t) => {
  const { click, tab, ops, select, button } = await renderSettings(t)
  assert.equal(button('高级设置').getAttribute('aria-expanded'), 'false')
  await click('高级设置')
  assert.deepEqual(
    [...document.querySelectorAll('select option')].map((el) => el.textContent),
    ['自动检测', 'Microsoft Edge', 'Google Chrome', '自定义浏览器路径'],
  )
  await select('专用浏览器', 'custom')
  assert.ok(button('保存浏览器设置').disabled)
  assert.ok(button('打开浏览器登录').disabled)
  const path = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
  await act(async () => {
    const input = document.querySelector('.browser-fields input')
    Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set.call(input, path)
    input.dispatchEvent(new window.Event('input', { bubbles: true }))
  })
  await tab('运行配置')
  await select('工作区', 'w')
  await tab('账号登录')
  assert.equal(document.querySelector('.browser-fields input').value, path)
  await click('保存浏览器设置')
  assert.deepEqual(ops.at(-1), {
    op: 'setBrowser',
    previous: { mode: 'auto' },
    browser: { mode: 'custom', path },
  })
  assert.equal(button('打开浏览器登录').disabled, false)
  assert.equal(button('保存浏览器设置'), undefined)
  await select('专用浏览器', 'edge')
  assert.equal(document.querySelector('.browser-fields input'), null)
  await click('放弃更改')
  assert.equal(document.querySelector('.browser-fields input').value, path)
  await tab('运行配置')
  assert.equal(document.querySelector('select').value, 'w')
  await click('保存设置')
  assert.equal(ops.at(-1).op, 'configure')
  assert.doesNotMatch(JSON.stringify(ops.at(-1)), /chrome.exe|browser/)
})

test('saving the next browser leaves the current running session untouched', async (t) => {
  const { click, select, ops, button } = await renderSettings(t, { phase: 'running', account: '示例账号' })
  assert.match(button('高级设置').textContent, /当前使用 Microsoft Edge/)
  await click('高级设置')
  await select('专用浏览器', 'chrome')
  await click('保存浏览器设置')
  assert.match(document.body.textContent, /本次漫游和人工接管继续使用 Microsoft Edge/)
  assert.match(button('高级设置').textContent, /下次启动生效/)
  assert.deepEqual(
    ops.filter((o) => o.op && o.op !== 'catalog'),
    [{ op: 'setBrowser', previous: { mode: 'auto' }, browser: { mode: 'chrome' } }],
  )
  await click('停止抖音漫游')
  assert.match(button('高级设置').textContent, /专用浏览器 · Google Chrome/)
  assert.doesNotMatch(document.body.textContent, /下次启动生效/)
})

test('friend picker searches locally, distinguishes namesakes, and only submits new IDs', async (t) => {
  const items = [
    { id: 'friend-first1', name: '小满' },
    { id: 'friend-more22', name: '小满' },
    { id: 'friend-other3', name: '阿澈' },
  ]
  const { tab, ops, click, button } = await renderSettings(t, {
    account: '当前账号',
    phase: 'ready',
    friends: [{ ...items[0], enabled: true, until: 0 }],
    mutuals: () => Response.json({ items, partial: true }),
  })
  const panel = await tab('指定会话')
  assert.equal(
    ops.some((x) => x.op === 'mutuals'),
    false,
  )
  await click('选择互关好友')
  const choices = () => [...panel.querySelectorAll('.choices input')]
  assert.match(panel.textContent, /只读到了部分.*刷新/)
  assert.doesNotMatch(panel.textContent, /主页链接|验证并添加/)
  assert.equal(choices().length, 3)
  assert.equal(choices()[0].disabled, true)
  assert.equal(button('添加所选好友').disabled, true)
  const search = async (value) =>
    act(async () => {
      const input = panel.querySelector('[aria-label="搜索互关好友"]')
      Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set.call(input, value)
      input.dispatchEvent(new window.Event('input', { bubbles: true }))
    })
  await search('MORE22')
  assert.equal(choices().length, 1)
  await act(async () => choices()[0].click())
  await search('没有这个名字')
  assert.match(panel.textContent, /没有匹配的好友/)
  await search('阿澈')
  await act(async () => choices()[0].click())
  assert.match(panel.textContent, /已选 2 人/)
  await click('添加所选好友')
  assert.deepEqual(
    ops.filter((x) => x.op && x.op !== 'catalog'),
    [
      { op: 'mutuals', revision: 0 },
      { op: 'addFriends', ids: ['friend-more22', 'friend-other3'], revision: 0 },
    ],
  )
  assert.match(panel.textContent, /好友.*first1.*more22.*other3/)
  assert.match(panel.textContent, /自动回复.*允许分享/)
  for (const row of panel.querySelectorAll('.row')) {
    assert.deepEqual(
      [...row.querySelectorAll('button')].map((btn) => btn.textContent),
      ['清空记忆', '移除'],
    )
  }
  assert.equal(choices().length, 0)
  assert.doesNotMatch(panel.textContent, /阿澈/)
  await click('选择互关好友')
  await tab('统计')
  await tab('指定会话')
  assert.equal(choices().length, 0)
  assert.doesNotMatch(panel.textContent, /阿澈/)
})

test('adding the first friend needs only the global switch to start replies', async (t) => {
  const { tab, click, ops } = await renderSettings(t, {
    account: '当前账号',
    phase: 'ready',
    settings: { ...defaults, workspace: 'w', provider: 'p', model: 'm' },
    mutuals: () => Response.json({ items: [{ id: 'friend-a', name: '好友甲' }], partial: false }),
  })
  const panel = await tab('指定会话')
  await click('选择互关好友')
  await act(async () => panel.querySelector('.choices input').click())
  await click('添加所选好友')
  assert.match(panel.textContent, /允许.*自动回复/)
  const reply = await tab('自动回复')
  const toggle = reply.querySelector('[role=switch]')
  assert.equal(toggle.getAttribute('aria-checked'), 'false')
  assert.equal(reply.querySelector('input[type=checkbox]'), null)
  assert.equal(toggle.disabled, false)
  await click('自动回复')
  assert.equal(toggle.getAttribute('aria-checked'), 'true')
  assert.deepEqual(
    ops.filter((op) => ['friend', 'start'].includes(op.op)),
    [{ op: 'start' }],
  )
})

test('previously stopped friends remain stopped without a per-friend start button', async (t) => {
  const { tab, button } = await renderSettings(t, {
    account: '当前账号',
    phase: 'ready',
    friends: [{ id: 'friend-a', name: '好友甲', enabled: false, until: 0 }],
  })
  const panel = await tab('指定会话')
  assert.match(panel.textContent, /自动回复已关闭/)
  assert.doesNotMatch(panel.textContent, /启用|启动|暂停/)
  assert.equal(button('提前恢复'), undefined)
  assert.ok(button('移除'))
})

test('removal keeps memory, and both clear actions require confirmation even with an empty list', async (t) => {
  const { click, button, ops, tab } = await renderSettings(t, {
    account: '已登录',
    phase: 'ready',
    friends: [{ id: 'friend-a', name: '好友甲', enabled: true, until: 0 }],
  })
  const panel = await tab('指定会话')
  assert.match(panel.textContent, /移除会话会保留本机记忆/)
  assert.equal(button('暂停'), undefined)
  const changes = () => ops.filter((op) => ['friend', 'forgetAll'].includes(op.op))
  await click('清空记忆')
  assert.match(panel.querySelector('[role=alert]').textContent, /好友甲.*无法撤销.*不影响抖音聊天记录/)
  assert.equal(document.activeElement, button('取消'))
  await click('取消')
  assert.deepEqual(changes(), [])
  await click('清空记忆')
  await click('确认清空')
  assert.deepEqual(changes(), [{ op: 'friend', id: 'friend-a', action: 'forget', revision: 0 }])
  await click('移除')
  assert.deepEqual(changes().at(-1), { op: 'friend', id: 'friend-a', action: 'remove' })
  assert.equal(button('移除'), undefined)
  await click('清空全部记忆')
  assert.match(panel.querySelector('[role=alert]').textContent, /当前账号.*包括已移除的好友/)
  assert.equal(changes().length, 2)
  await click('确认清空')
  assert.deepEqual(changes().at(-1), { op: 'forgetAll', revision: 0 })
})

test('closed picker ignores late results and supports retry and refresh without a link input', async (t) => {
  const slow = Promise.withResolvers()
  const responses = [
    slow.promise,
    Response.json({ error: '读取失败' }, { status: 400 }),
    Response.json({ items: [], partial: false }),
    Response.json({ items: [{ id: 'peer-new', name: '新好友' }], partial: false }),
  ]
  const { tab, click } = await renderSettings(t, {
    phase: 'ready',
    account: '账号',
    mutuals: () => responses.shift(),
  })
  const panel = await tab('指定会话')
  await click('选择互关好友')
  assert.match(panel.textContent, /正在从抖音读取/)
  await click('收起')
  await click('选择互关好友')
  assert.match(panel.textContent, /读取失败/)
  assert.doesNotMatch(panel.textContent, /主页链接|验证并添加/)
  await click('重试')
  await act(async () =>
    slow.resolve(Response.json({ items: [{ id: 'old-123', name: '过期好友' }], partial: false })),
  )
  assert.match(panel.textContent, /没有可确认的互关好友/)
  assert.doesNotMatch(panel.textContent, /过期好友|主页链接|验证并添加/)
  assert.equal(panel.querySelector('input'), null)
  await click('刷新')
  assert.match(panel.textContent, /新好友/)
  assert.doesNotMatch(panel.textContent, /主页链接|验证并添加/)
})

test('append mutual friends while replying, but not during takeover or after disconnect', async (t) => {
  const items = [
    { id: 'friend-a', name: '原好友' },
    { id: 'friend-b', name: '新好友' },
  ]
  const { tab, click, button, ops } = await renderSettings(t, {
    phase: 'running',
    account: '账号',
    friends: [{ ...items[0], enabled: true, until: 0 }],
    mutuals: () => Response.json({ items, partial: false }),
  })
  const panel = await tab('指定会话')
  assert.doesNotMatch(panel.textContent, /请先关闭自动回复/)
  await click('选择互关好友')
  const [existing, next] = panel.querySelectorAll('.choices input')
  assert(existing.checked && existing.disabled)
  await act(async () => next.click())
  await click('添加所选好友')
  assert.match(panel.textContent, /好友.*原好友.*核验后昵称/)
  assert.deepEqual(
    ops.filter((o) => o.op && o.op !== 'catalog'),
    [
      { op: 'mutuals', revision: 0 },
      { op: 'addFriends', ids: ['friend-b'], revision: 0 },
    ],
  )
  const reply = await tab('自动回复')
  assert.equal(reply.querySelector('[role=switch]').getAttribute('aria-checked'), 'true')
  await tab('账号登录')
  await click('人工接管')
  await tab('指定会话')
  assert(!button('选择互关好友'))
  await tab('账号登录')
  await click('停止抖音漫游')
  await tab('指定会话')
  assert(!button('选择互关好友'))
})

test('left, right, Home and End activate the focused tab and wrap within the navigation', async (t) => {
  await renderSettings(t)
  const tabs = [...document.querySelectorAll('[role=tab]')]
  tabs[0].focus()
  for (const [key, index] of [
    ['ArrowLeft', 5],
    ['ArrowRight', 0],
    ['ArrowRight', 1],
    ['End', 5],
    ['Home', 0],
  ]) {
    await act(async () => {
      document.activeElement.dispatchEvent(new window.KeyboardEvent('keydown', { key, bubbles: true }))
    })
    assert.equal(document.activeElement, tabs[index])
    assert.equal(document.querySelector('[role=tab][aria-selected=true]'), tabs[index])
    assert.deepEqual(
      tabs.filter((el) => el.tabIndex === 0),
      [tabs[index]],
    )
    assert.equal(
      document.querySelector('[role=tabpanel]:not([hidden])').getAttribute('aria-labelledby'),
      tabs[index].id,
    )
  }
})

test('switching tabs preserves both sets of edits until one explicit save or discard', async (t) => {
  const { tab, click, select, ops } = await renderSettings(t, { account: '账号', phase: 'ready' })
  await tab('运行配置')
  await select('工作区', 'w')
  await select('提供方 / 模型', '0')
  await tab('自动回复')
  const merge = () =>
    [...document.querySelectorAll('label')]
      .find((el) => el.textContent.includes('合并连发'))
      .querySelector('input')
  const editMerge = (value) =>
    act(async () => {
      const field = merge()
      Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set.call(field, value)
      field.dispatchEvent(new window.Event('input', { bubbles: true }))
    })
  await editMerge('8')
  const markers = () => [...document.querySelectorAll('[role=tab][title]')].map((el) => el.textContent)
  assert.deepEqual(markers(), ['运行配置', '自动回复'])
  await tab('账号登录')
  assert.doesNotMatch(document.querySelector('[role=tabpanel]:not([hidden])').textContent, /保存设置/)
  assert.equal((await tab('运行配置')).querySelector('select').value, 'w')
  await tab('自动回复')
  assert.equal(merge().value, '8')
  await click('保存设置')
  assert.deepEqual(
    ops.filter((op) => op.op === 'configure'),
    [
      {
        op: 'configure',
        revision: 0,
        settings: { ...defaults, workspace: 'w', model: 'm', provider: 'p', merge: 8 },
      },
    ],
  )
  assert.deepEqual(markers(), [])
  await editMerge('6')
  await tab('运行配置')
  await select('账号角色', 'assistant')
  await click('放弃更改')
  assert.deepEqual(markers(), [])
  await tab('自动回复')
  assert.equal(merge().value, '8')
  assert.equal(ops.filter((op) => op.op === 'configure').length, 1)
})

test('guidance goes to missing prerequisites without logging in, sending or changing settings', async (t) => {
  const { tab, click, ops } = await renderSettings(t)
  const reply = await tab('自动回复')
  assert(reply.querySelector('[role=switch]').disabled)
  assert.doesNotMatch(reply.textContent, /我同意/)
  await click('前往账号登录')
  assert.equal(document.querySelector('[role=tab][aria-selected=true]').textContent, '账号登录')
  assert.equal(
    ops.some((op) => ['start', 'manual', 'connect', 'configure'].includes(op.op)),
    false,
  )
})

test('logout replaces an existing error in the top notice and runs only on explicit confirmation', async (t) => {
  const { click, button, ops } = await renderSettings(t, {
    phase: 'ready',
    account: '原账号',
    stop: () => Response.json({ error: '操作暂不可用' }, { status: 400 }),
    logout: () => Response.json({ error: '退出失败，请重试' }, { status: 400 }),
  })
  const notices = () => document.querySelectorAll('.notice')
  await click('停止抖音漫游')
  assert.match(notices()[0].textContent, /操作暂不可用/)
  await click('退出 / 换号')
  assert.equal(notices().length, 1)
  const notice = notices()[0]
  assert.equal(notice.nextElementSibling, button('退出 / 换号').closest('.box'))
  assert.doesNotMatch(notice.textContent, /操作暂不可用/)
  assert.match(notice.textContent, /清除本机登录.*无法撤销/)
  assert.match(notice.textContent, /保留本机聊天记忆/)
  assert.ok(notice.contains(button('确认清除并退出')))
  assert.equal(document.activeElement, button('取消'))
  await click('取消')
  assert.equal(notices().length, 0)
  assert.equal(
    ops.some((op) => op.op === 'logout'),
    false,
  )
  await click('退出 / 换号')
  await click('确认清除并退出')
  assert.deepEqual(
    ops.filter((op) => op.op === 'logout'),
    [{ op: 'logout' }],
  )
  assert.equal(notices().length, 1)
  assert.match(notices()[0].textContent, /退出失败，请重试/)
  assert.equal(button('确认清除并退出'), undefined)
})

for (const phase of ['stopped', 'error', 'login', 'verify']) {
  test(`settings offer just one browser entry for login or verification from ${phase}`, async (t) => {
    const { button, click, ops } = await renderSettings(t, {
      phase,
      account: ['login', 'verify'].includes(phase) ? '原账号' : '',
    })
    const label = phase === 'verify' ? '打开浏览器验证' : '打开浏览器登录'
    assert.ok(button(label).classList.contains('main'))
    assert.equal(document.querySelector('img'), null)
    for (const name of ['刷新登录', '扫码登录', '人工接管', '开始抖音漫游'])
      assert.equal(button(name), undefined)
    await click(label)
    assert.deepEqual(ops.at(-1), { op: 'manual' })
    assert.match(document.body.textContent, /窗口登录中/)
    assert.match(document.body.textContent, /接管期间，AI 回复已暂停/)
    assert.match(document.body.textContent, /关闭专用窗口后自动恢复后台连接/)
    assert.match(document.body.textContent, /AI 回复保持暂停/)
    assert.equal(button(label), undefined)
    assert.equal(button('人工接管'), undefined)
    assert.equal(button('恢复后台'), undefined)
    assert.ok(button('停止抖音漫游'))
  })
}

for (const phase of ['stopped', 'ready', 'running', 'unconfirmed', 'error']) {
  test(`account controls put takeover last and mark stop and logout as dangerous when ${phase}`, async (t) => {
    const { button } = await renderSettings(t, { account: '原账号', phase })
    const controls = document.querySelector('[role=group][aria-label="抖音漫游总控"]')
    assert.equal(controls.lastElementChild, button('人工接管'))
    assert.ok(button('退出 / 换号').classList.contains('danger'))
    assert.equal(button('人工接管').classList.contains('danger'), false)
    if (phase === 'stopped') {
      assert.equal(controls.firstElementChild, button('开始抖音漫游'))
      assert.equal(button('开始抖音漫游').classList.contains('danger'), false)
    } else {
      assert.ok(button('停止抖音漫游').classList.contains('danger'))
      if (phase === 'ready' || phase === 'running')
        assert.equal(controls.firstElementChild, button('停止抖音漫游'))
    }
  })
}

test('saving settings during takeover preserves the chosen reply switch', async (t) => {
  const { button, click, select, tab } = await renderSettings(t, { account: '原账号', phase: 'running' })
  const hint = document.getElementById(button('人工接管').getAttribute('aria-describedby'))
  assert.equal(button('人工接管').hasAttribute('title'), false)
  assert.match(hint.textContent, /接管会暂停 AI 回复并取消待发内容/)
  assert.match(hint.textContent, /关窗后自动恢复。接管期间的对话只用作上下文/)
  await click('人工接管')
  const notice = document.querySelector('.takeover[role=status]')
  assert.match(notice.textContent, /接管期间，AI 回复已暂停/)
  assert.match(notice.textContent, /关闭专用窗口后自动恢复后台连接/)
  assert.match(notice.textContent, /「停止抖音漫游」会保留登录，不再自动恢复后台/)
  assert.match(notice.textContent, /恢复自动回复/)
  assert.match(notice.textContent, /只用作上下文，不补发/)
  assert.equal(document.querySelector('[role=switch]'), null)
  assert.ok(button('恢复后台'))
  await tab('运行配置')
  await select('账号角色', 'assistant')
  assert.match(document.body.textContent, /保存后保留自动回复开关/)
  await click('保存设置')
  assert.match((await tab('账号登录')).textContent, /恢复自动回复/)
})

test('a saved account can reconnect silently or open a persistent manual window', async (t) => {
  const { button, click, ops } = await renderSettings(t, { account: '原账号' })
  assert.equal(button('连接后台'), undefined)
  for (const name of ['开始抖音漫游', '人工接管']) {
    assert.equal(button(name).textContent, name)
    assert.ok(button(name).closest('[role=group][aria-label="抖音漫游总控"]'))
    assert.equal(button(name).hasAttribute('title'), false)
  }
  assert.equal(button('打开浏览器登录'), undefined)
  await click('人工接管')
  assert.deepEqual(ops.at(-1), { op: 'manual' })
  await click('恢复后台')
  assert.deepEqual(ops.at(-1), { op: 'connect' })
})

test('closing the dedicated browser stops the connection without logging out', async (t) => {
  const { button, click, ops } = await renderSettings(t, { account: '原账号', phase: 'running' })
  assert.equal(button('停止抖音漫游').textContent, '停止抖音漫游')
  assert.equal(button('停止抖音漫游').hasAttribute('title'), false)
  await click('停止抖音漫游')
  assert.deepEqual(ops.at(-1), { op: 'stop' })
  assert.equal(button('停止抖音漫游'), undefined)
  assert.ok(button('开始抖音漫游'))
  assert.match(document.body.textContent, /原账号/)
  await click('开始抖音漫游')
  assert.deepEqual(ops.at(-1), { op: 'connect' })
})

test('a saved reply switch can be turned off while roaming stays stopped', async (t) => {
  const { click, tab, ops } = await renderSettings(t, { account: '原账号', phase: 'running' })
  assert.match(document.body.textContent, /重启 DSH 后自动开始漫游/)
  await click('停止抖音漫游')
  assert.match(document.body.textContent, /再次开始漫游时.*恢复自动回复.*重启 DSH 后保持停止/)
  const reply = await tab('自动回复')
  const toggle = reply.querySelector('[role=switch]')
  assert.equal(toggle.getAttribute('aria-checked'), 'true')
  assert.match(reply.textContent, /当前不会回复/)
  assert.doesNotMatch(reply.textContent, /下次启动 DSH 时恢复/)
  await click('自动回复')
  assert.equal(toggle.getAttribute('aria-checked'), 'false')
  assert.equal(ops.at(-1).op, 'pause')
  assert.match((await tab('账号登录')).textContent, /开始抖音漫游.*重启 DSH 后保持停止/)
})

test('rechecking a saved session hides stale login controls and allows stopping', async (t) => {
  const { button } = await renderSettings(t, { phase: 'restoring' })
  assert.match(document.body.textContent, /核对账号中/)
  assert.equal(document.querySelector('img.qr'), null)
  for (const label of ['打开浏览器登录', '恢复后台', '人工接管', '立即暂停'])
    assert.equal(button(label), undefined)
  assert.ok(button('停止抖音漫游'))
})

test('an unresolved profile offers another check without suggesting a new login', async (t) => {
  const { button, click, ops } = await renderSettings(t, {
    phase: 'unconfirmed',
  })
  assert.match(document.body.textContent, /账号待核对/)
  assert.equal(document.querySelector('img.qr'), null)
  assert.equal(button('打开浏览器登录'), undefined)
  assert.equal(button('刷新登录'), undefined)
  assert.equal(button('开始运行'), undefined)
  assert.ok(button('人工接管'))
  await click('重新核对账号')
  assert.deepEqual(ops.at(-1), { op: 'connect' })
})

test('settings remain usable with an unavailable update repository', async (t) => {
  const { select, ops, click, checks, tab } = await renderSettings(t)
  assert.deepEqual(checks, [firstTags])
  assert.match(document.body.textContent, /GitHub 404/)
  assert(document.body.textContent.includes('打开浏览器登录'))
  await tab('运行配置')
  await select('工作区', 'w')
  await select('提供方 / 模型', '0')
  await select('思考强度', 'lite')
  await click('保存设置')
  assert.deepEqual(ops.at(-1), {
    op: 'configure',
    revision: 0,
    settings: { ...defaults, workspace: 'w', model: 'm', provider: 'p', effort: 'lite' },
  })
  assert.equal(
    ops.some((o) => ['connect', 'manual', 'start', 'draft'].includes(o.op)),
    false,
  )
  assert(document.body.textContent.includes('设置已保存'))
})

const typeField = (label, text) =>
  act(async () => {
    const field = document.querySelector(`[aria-label="${label}"]`)
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field), 'value').set.call(field, text)
    field.dispatchEvent(new window.Event('input', { bubbles: true }))
  })
const personaField = () => document.querySelector('[aria-label="性格"]')

test('AI writer uses unsaved model options before login, previews and allows editing before explicit save', async (t) => {
  const { select, click, button, ops, tab } = await renderSettings(t, {
    writePersona: () => Response.json({ persona: '你喜欢接梗。' }),
  })
  await tab('运行配置')
  await click('AI 帮我写')
  await typeField('性格要求', '  慢热，爱接梗  ')
  assert.ok(button('生成性格').disabled)
  assert.match(document.querySelector('.writer').textContent, /请先选择工作区和模型/)
  await select('工作区', 'w')
  assert.ok(button('生成性格').disabled)
  await select('提供方 / 模型', '0')
  await select('思考强度', 'lite')
  await typeField('性格', '')
  assert.ok(document.querySelector('.writer input').disabled)
  await typeField('模拟消息', '周末去哪玩？')
  assert.ok(button('试聊').disabled)
  await click('生成性格')
  assert.deepEqual(ops.at(-1), {
    op: 'writePersona',
    workspace: 'w',
    provider: 'p',
    model: 'm',
    effort: 'lite',
    requirements: '慢热，爱接梗',
  })
  assert.equal(personaField().value, '')
  assert.ok(button('保存设置').disabled)
  await tab('自动回复')
  await tab('运行配置')
  assert.equal(document.querySelector('.writer textarea').value.trim(), '慢热，爱接梗')
  assert.equal(document.querySelector('[aria-label="性格预览"]').textContent, '你喜欢接梗。')
  await click('采用这版')
  assert.equal(personaField().value, '你喜欢接梗。')
  assert.equal(button('保存设置').disabled, false)
  assert.equal(document.querySelector('.writer'), null)
  await click('试聊')
  assert.equal(ops.at(-1).settings.persona, '你喜欢接梗。')
  assert.equal(document.querySelector('.bubble').textContent, '试聊结果')
  await typeField('性格', '你喜欢接梗，偶尔讲冷笑话。')
  assert.equal(document.querySelector('.bubble'), null)
  assert.ok(!ops.some((op) => op.op === 'configure'))
  await click('保存设置')
  assert.deepEqual(ops.at(-1), {
    op: 'configure',
    revision: 0,
    settings: {
      ...defaults,
      workspace: 'w',
      provider: 'p',
      model: 'm',
      effort: 'lite',
      persona: '你喜欢接梗，偶尔讲冷笑话。',
    },
  })
})

test('reference text is opt-in and retrying or discarding a preview keeps the original intact', async (t) => {
  let attempt = 0
  const { click, button, ops, tab } = await renderSettings(t, {
    settings: { ...defaults, workspace: 'w', model: 'm', provider: 'p' },
    writePersona: () =>
      ++attempt === 2
        ? Response.json({ error: '模型未正常完成' }, { status: 400 })
        : Response.json({ persona: '示例性格' + attempt }),
  })
  await tab('运行配置')
  await click('AI 帮我写')
  await typeField('性格要求', '   ')
  assert.ok(button('生成性格').disabled)
  await typeField('性格要求', '再简短一点')
  await act(async () => document.querySelector('.writer input').click())
  await click('生成性格')
  assert.equal(ops.at(-1).current, defaults.persona)
  assert.ok(button('保存设置').disabled)
  await click('重新生成')
  assert.match(document.querySelector('.writer [role=alert]').textContent, /模型未正常完成/)
  assert.equal(document.querySelector('.writer .bubble').textContent, '示例性格1')
  await click('重新生成')
  assert.equal(document.querySelector('.writer .bubble').textContent, '示例性格3')
  assert.equal(document.querySelector('.writer [role=alert]'), null)
  await click('放弃编写')
  assert.equal(personaField().value, defaults.persona)
  assert.ok(button('保存设置').disabled)
  assert.ok(!ops.some((op) => op.op === 'configure'))
})

test('editing a brief or switching models invalidates a stale preview without overwriting manual edits', async (t) => {
  const pending = Promise.withResolvers()
  const { click, button, select, tab } = await renderSettings(t, {
    settings: { ...defaults, workspace: 'w', model: 'm', provider: 'p' },
    writePersona: () => pending.promise.then(() => Response.json({ persona: '旧要求的结果' })),
  })
  await tab('运行配置')
  await typeField('性格', '自己修改的内容')
  await click('AI 帮我写')
  await typeField('性格要求', '外向些')
  await click('生成性格')
  assert.ok(button('生成中').disabled)
  await typeField('性格要求', '安静些')
  await act(async () => pending.resolve())
  assert.equal(button('采用这版'), undefined)
  assert.equal(personaField().value, '自己修改的内容')
  await click('生成性格')
  assert.ok(button('采用这版'))
  await select('提供方 / 模型', '-1')
  assert.equal(button('采用这版'), undefined)
  assert.equal(document.querySelector('.writer textarea').value, '安静些')
  await click('放弃更改')
  assert.equal(document.querySelector('.writer'), null)
  assert.equal(personaField().value, defaults.persona)
})

test('only the dedicated account shows its chat name, independent of writing or resetting personality', async (t) => {
  const { tab, click, ops, select, button } = await renderSettings(t, {
    settings: { ...defaults, workspace: 'w', provider: 'p', model: 'm' },
    writePersona: () => Response.json({ persona: '你喜欢冷幽默。' }),
  })
  const field = () => document.querySelector('[aria-label="AI 的名字"]')
  await tab('运行配置')
  assert.equal(field().value, '小漫')
  assert.doesNotMatch(personaField().value, /小漫|你叫/)
  await typeField('AI 的名字', '小北')
  await typeField('模拟消息', '你是谁？')
  await click('试聊')
  assert.equal(ops.at(-1).settings.aiName, '小北')
  assert.ok(document.querySelector('.bubble'))
  await typeField('AI 的名字', '阿梨')
  assert.equal(document.querySelector('.bubble'), null)
  await click('AI 帮我写')
  await typeField('性格要求', '说话有点冷幽默')
  await act(async () => document.querySelector('.writer input').click())
  await click('生成性格')
  assert.doesNotMatch(JSON.stringify(ops.at(-1)), /阿梨|小漫|aiName/)
  await click('采用这版')
  assert.equal(field().value, '阿梨')
  assert.equal(personaField().value, '你喜欢冷幽默。')
  await click('恢复默认')
  assert.equal(field().value, '阿梨')
  assert.equal(personaField().value, defaults.persona)
  await select('账号角色', 'assistant')
  assert.equal(field(), null)
  assert.doesNotMatch(document.body.textContent, /AI 的名字|阿梨|小漫/)
  await click('保存设置')
  await select('账号角色', 'owner')
  assert.equal(field().value, '阿梨')
  await typeField('AI 的名字', '')
  assert.equal(button('试聊').disabled, false)
  await click('保存设置')
  assert.equal(ops.at(-1).settings.aiName, '')
  assert.equal(field().value, '')
})

test('role selection controls the assistant label, persists the choice, and can be discarded', async (t) => {
  const { select, click, ops, tab } = await renderSettings(t)
  await tab('运行配置')
  const marker = () =>
    [...document.querySelectorAll('label')].find((l) => l.textContent.includes('首次回复每位好友'))
  assert.equal(marker(), undefined)
  assert.match(document.body.textContent, /回复不加助手前缀/)
  await select('账号角色', 'assistant')
  assert.match(document.body.textContent, /会说明自己是你的 AI 助手/)
  assert.match(document.body.textContent, /保留原有的对话记忆/)
  assert(marker().querySelector('input').checked)
  await act(async () => marker().querySelector('input').click())
  await click('保存设置')
  assert.equal(ops.at(-1).settings.role, 'assistant')
  assert.equal(ops.at(-1).settings.markFirstReply, false)
  await select('账号角色', 'owner')
  assert.equal(marker(), undefined)
  await click('放弃更改')
  assert.equal(marker().querySelector('input').checked, false)
})

test('one automatic reply switch starts directly and can pause even with unsaved changes', async (t) => {
  const { click, select, ops, tab } = await renderSettings(t, {
    phase: 'ready',
    account: '已登录',
    settings: { ...defaults, workspace: 'w', model: 'm', provider: 'p' },
    friends: [{ id: 'friend-a', enabled: true, name: '好友', until: 0 }],
  })
  await tab('自动回复')
  const toggle = () => document.querySelector('button[role=switch]')
  assert.equal(document.querySelectorAll('[role=switch]').length, 1)
  assert.equal(toggle().getAttribute('aria-checked'), 'false')
  assert.equal(toggle().disabled, false)
  assert.doesNotMatch(document.body.textContent, /草稿|回复方式|待确认回复/)
  assert.match(document.body.textContent, /暂停期间的对话/)
  await click('自动回复')
  assert.equal(ops.at(-1).op, 'start')
  assert.equal(toggle().getAttribute('aria-checked'), 'true')
  await tab('运行配置')
  await select('账号角色', 'assistant')
  await tab('自动回复')
  await click('自动回复')
  assert.equal(ops.at(-1).op, 'pause')
  assert.equal(toggle().getAttribute('aria-checked'), 'false')
  assert.equal(toggle().disabled, true)
})

const head = 'a'.repeat(40)
const previous = 'b'.repeat(40)
const pinned = 'github:tayvey/dsh-douyin-roam#' + head
const firstTags = '/tags?per_page=100&page=1'
const manifest = '/contents/package.json?ref=' + head
const nextVersion = Number(pkg.version.split('.')[0]) + 1 + '.10.0'
const tag = (name, sha = head) => ({ name, commit: { sha } })

function githubFixture(version = nextVersion, tags = [tag('v' + version)]) {
  return (path, options) => {
    if (path === firstTags) return Response.json(tags)
    if (path === '/git/ref/heads/main') return Response.json({ object: { type: 'commit', sha: head } })
    if (path === manifest) {
      assert.equal(options.headers.Accept, 'application/vnd.github.raw+json')
      return Response.json({ ...pkg, version })
    }
    assert.fail('Unexpected GitHub request ' + path)
  }
}

function pluginManager(source = 'git+https://github.com/tayvey/dsh-douyin-roam.git#' + previous) {
  const calls = []
  const bundle = { name: pkg.name, version: pkg.version, source, update: 'git' }
  return {
    calls,
    bundle,
    async listBundles(options) {
      assert.deepEqual(structuredClone(options), { names: [pkg.name] })
      return { ok: true, value: [bundle] }
    },
    async updateBundle(...args) {
      calls.push(structuredClone(args))
      return { ok: true, value: { step: 'install', result: { application: 'restart-required' } } }
    },
  }
}

test('opening and rechecking follow main only when no eligible tags exist, caching each checked commit', async (t) => {
  let github = githubFixture(pkg.version, [tag('v1.2.3-alpha.01'), tag('nightly')])
  const { checks, root, open, click } = await renderSettings(t, { github: (...args) => github(...args) })
  assert.match(document.body.textContent, /已是最新版本 · main/)
  assert.ok(document.body.textContent.includes('v' + pkg.version))
  assert.deepEqual(checks, [firstTags, '/git/ref/heads/main', manifest])
  await click('检查更新')
  assert.deepEqual(checks.slice(3), [firstTags, '/git/ref/heads/main'])
  github = githubFixture(pkg.version)
  await act(() => root.render(null))
  await open()
  assert.deepEqual(checks.slice(5), [firstTags])
  assert.ok(
    document.body.textContent.includes('已是最新版本 · ' + (pkg.version.includes('-') ? '预发布版' : '正式版')),
  )
  assert.doesNotMatch(document.body.textContent, /更新至|复制安装地址/)
})

test('previews follow newer test builds across versions and can upgrade to the matching stable version', async (t) => {
  const installed = '0.1.0-alpha.1'
  const base = '0.2.0'
  const preview = base + '-rc.10'
  const tags = [tag('v' + base + '-rc.9', previous), tag('v' + preview), tag('v0.2.0-beta.99'), tag('v0.1.0')]
  let fixture = githubFixture(preview, tags)
  const manager = pluginManager()
  manager.bundle.version = installed
  const { click, checks } = await renderSettings(t, {
    installed,
    manager,
    github: (...args) => fixture(...args),
  })
  assert.ok(document.body.textContent.includes('v' + preview + ' · 预发布版'))
  assert.deepEqual(checks, [firstTags, manifest])
  await click('更新至')
  assert.deepEqual(manager.calls, [[pkg.name, preview, { spec: pinned }]])
  const stable = githubFixture(base, [...tags, tag('v' + base, previous)])
  fixture = (path, opts) => stable(path.replace(previous, head), opts)
  await click('检查更新')
  assert.ok(document.body.textContent.includes('v' + base + ' · 正式版'))
  await click('更新至')
  assert.deepEqual(manager.calls.at(-1), [
    pkg.name,
    base,
    { spec: 'github:tayvey/dsh-douyin-roam#' + previous },
  ])
})

test('stable installations never offer previews even when main points to one', async (t) => {
  const github = githubFixture('0.2.0-beta.1')
  const { button } = await renderSettings(t, { installed: '0.1.0', github })
  assert.match(document.body.textContent, /暂无可用的正式版/)
  assert.equal(button('更新至'), undefined)
  assert.equal(button('复制安装地址'), undefined)
})

test('a stale running client can advance a pinned older installation to a newer release', async (t) => {
  const manager = pluginManager()
  manager.bundle.version = '0.1.0-alpha.34'
  const latest = '0.1.0-alpha.35'
  const { click, checks } = await renderSettings(t, {
    installed: '0.1.0-alpha.33',
    manager,
    github: githubFixture(latest, [tag('v' + latest)]),
  })

  assert.match(document.body.textContent, /更新至 v0\.1\.0-alpha\.35/)
  assert.deepEqual(checks, [firstTags, manifest])
  await click('更新至')
  assert.deepEqual(manager.calls, [[pkg.name, latest, { spec: pinned }]])
  assert.match(document.body.textContent, /已安装 v0\.1\.0-alpha\.35.*重启 DSH/)
})

test('selects the highest numeric tag across pages and installs its exact commit once on click', async (t) => {
  const manager = pluginManager()
  manager.bundle.version = '0.1.0'
  const tags = [tag(nextVersion.replace('.10.', '.9.'), previous), ...Array(99).fill(tag('v99.0.0-beta.1'))]
  const fixture = githubFixture(nextVersion, tags)
  const secondTags = '/tags?per_page=100&page=2'
  const { checks } = await renderSettings(t, {
    installed: manager.bundle.version,
    manager,
    github: (path, options) =>
      path === secondTags ? Response.json([tag(nextVersion), tag('0.0.1')]) : fixture(path, options),
  })
  assert.deepEqual(checks, [firstTags, secondTags, manifest])
  assert.deepEqual(manager.calls, [])
  const update = [...document.querySelectorAll('button')].find(
    (b) => b.textContent === '更新至 v' + nextVersion,
  )
  await act(async () => {
    update.click()
    update.click()
  })
  assert.deepEqual(manager.calls, [[pkg.name, nextVersion, { spec: pinned }]])
  assert.match(document.body.textContent, /重启 DSH/)
})

test('notes are loaded on demand, fall back to tag messages and never change the update target', async (t) => {
  const manager = pluginManager('github:tayvey/dsh-douyin-roam#' + previous)
  const oldTag = 'v' + pkg.version
  const fixture = githubFixture(nextVersion, [tag(oldTag, previous), tag(nextVersion), tag('nightly')])
  const body = '新增功能。\n<img src="https://example.com/">'
  const { checks, click } = await renderSettings(t, {
    manager,
    github: (path, options) => {
      if (path === '/releases/tags/' + nextVersion) return Response.json({ tag_name: nextVersion, body })
      if (path === '/releases/tags/' + oldTag) return new Response(null, { status: 404 })
      if (path === '/git/ref/tags/' + oldTag) return Response.json({ object: { type: 'tag', sha: head } })
      if (path === '/git/tags/' + head)
        return Response.json({
          tag: oldTag,
          object: { type: 'commit', sha: previous },
          message: pkg.name + ' ' + oldTag + '\n\n旧版说明',
        })
      return fixture(path, options)
    },
  })
  assert.deepEqual(checks, [firstTags, manifest])
  await click('查看更新内容')
  assert.ok(document.body.textContent.includes(body))
  assert.equal(document.querySelector('img'), null)
  const versions = document.querySelector('select[aria-label="更新内容版本"]')
  assert.deepEqual(
    [...versions.options].map((option) => option.value),
    [nextVersion, oldTag],
  )
  await act(async () => {
    versions.value = oldTag
    versions.dispatchEvent(new window.Event('change', { bubbles: true }))
  })
  assert.match(document.body.textContent, /旧版说明/)
  assert.ok(!document.body.textContent.includes(body))
  await click('更新至')
  assert.deepEqual(manager.calls, [[pkg.name, nextVersion, { spec: pinned }]])
})

test('the current version has retriable release notes and rechecking cancels stale requests', async (t) => {
  let limited = true
  let signal
  const pending = Promise.withResolvers()
  const fixture = githubFixture(pkg.version)
  const { click } = await renderSettings(t, {
    github: (path, options) => {
      if (path === '/releases/tags/v' + pkg.version) {
        if (limited) return new Response(null, { status: 429 })
        signal = options.signal
        return pending.promise
      }
      return fixture(path, options)
    },
  })
  await click('查看更新内容')
  assert.match(document.body.textContent, /限制了访问/)
  limited = false
  await click('重试')
  assert.match(document.body.textContent, /正在读取更新内容/)
  await click('检查更新')
  assert.equal(signal.aborted, true)
  await act(async () => pending.resolve(Response.json({ tag_name: 'v' + pkg.version, body: '过期说明' })))
  assert.doesNotMatch(document.body.textContent, /过期说明/)
})

test('archives, unpinned or unrelated origins and missing permissions offer manual instructions', async (t) => {
  const manager = pluginManager('file:C:/DSH-plugins/dsh-douyin-roam.tgz')
  manager.bundle.update = undefined
  const { click } = await renderSettings(t, { manager, github: githubFixture() })
  assert.match(document.body.textContent, /卸载旧版/)
  assert.equal(document.querySelector('code').textContent, pinned)
  await click('复制安装地址')
  assert.match(document.body.textContent, /手动复制/)
  let copied
  window.navigator.clipboard = {
    writeText: async (text) => {
      copied = text
    },
  }
  await click('手动复制')
  assert.equal(copied, pinned)
  manager.bundle.update = 'git'
  for (const source of [
    'github:tayvey/dsh-douyin-roam#main',
    'github:other/dsh-douyin-roam#' + previous,
    'github:tayvey/dsh-nudge#' + previous,
    'github:tayvey/dsh-douyin-roam#' + previous.slice(0, 7),
  ]) {
    manager.bundle.source = source
    await click('检查更新')
    assert.doesNotMatch(document.body.textContent, /更新至/)
    assert.equal(document.querySelector('code').textContent, pinned)
  }
  manager.listBundles = async () => ({ ok: false })
  await click('检查更新')
  assert.match(document.body.textContent, /管理权限/)
  assert.deepEqual(manager.calls, [])
})

test('tag failures, invalid metadata, downgrades and a pending restart cannot trigger installation', async (t) => {
  const manager = pluginManager()
  const good = githubFixture()
  let github = () => new Response(null, { status: 403 })
  const { checks, click } = await renderSettings(t, { manager, github: (...args) => github(...args) })
  assert.deepEqual(checks, [firstTags])
  assert.match(document.body.textContent, /限制了访问/)
  github = () => Response.json([tag(nextVersion, '123abc')])
  await click('检查更新')
  assert.match(document.body.textContent, /无法确认/)
  github = (path, options) =>
    path === manifest ? Response.json({ ...pkg, name: 'dsh-nudge' }) : good(path, options)
  await click('检查更新')
  assert.match(document.body.textContent, /信息不完整/)
  github = githubFixture('0.0.1', [tag(nextVersion)])
  await click('检查更新')
  assert.match(document.body.textContent, /版本不一致/)
  github = githubFixture('0.0.1')
  await click('检查更新')
  assert.match(document.body.textContent, /无需更新/)
  github = (path, options) =>
    path === firstTags
      ? Response.json([tag(nextVersion, previous)])
      : good(path.replace(previous, head), options)
  manager.bundle.version = nextVersion
  await click('检查更新')
  assert.match(document.body.textContent, /已安装版本不低于可用更新.*重启 DSH 后再检查/)
  assert.ok(!checks.includes('/git/ref/heads/main'))
  assert.deepEqual(manager.calls, [])
})

test('a failed installation reports the actual plugin manager recovery outcome', async (t) => {
  const manager = pluginManager('git+ssh://git@github.com/tayvey/dsh-douyin-roam.git#' + previous)
  const outcome = { step: 'install', result: { application: 'failed' }, restore: { application: 'applied' } }
  manager.updateBundle = async () => ({ ok: true, value: outcome })
  const { click } = await renderSettings(t, { manager, github: githubFixture() })
  await click('更新至')
  assert.match(document.body.textContent, /已恢复旧版/)
  outcome.restore.application = 'failed'
  await click('检查更新')
  await click('更新至')
  assert.match(document.body.textContent, /未能恢复旧版/)
  assert.equal(document.querySelector('code').textContent, pinned)
})

test('only an explicit update stops replies, and unsaved settings prevent installation', async (t) => {
  const manager = pluginManager()
  const { select, ops, click, button, tab } = await renderSettings(t, {
    manager,
    phase: 'running',
    github: githubFixture(),
  })
  await click('检查更新')
  assert(!ops.some((item) => item.op === 'stop' || item.op === 'prepareUpdate'))
  assert.match(document.body.textContent, /保留本机登录/)
  await tab('运行配置')
  await select('工作区', 'w')
  assert(button('更新至').disabled)
  assert.match(document.body.textContent, /先保存设置/)
  await click('放弃更改')
  await click('更新至')
  assert.deepEqual(
    ops.filter((item) => item.op === 'stop' || item.op === 'prepareUpdate'),
    [{ op: 'prepareUpdate' }],
  )
  assert(!ops.some((item) => item.op === 'logout'))
  assert.deepEqual(manager.calls, [[pkg.name, nextVersion, { spec: pinned }]])
})

test('a failed or superseded stop cannot install an update', async (t) => {
  const manager = pluginManager()
  let tries = 0
  const { click } = await renderSettings(t, {
    manager,
    phase: 'ready',
    github: githubFixture(),
    stop(state) {
      tries++
      return tries === 1 ? Response.json({ error: '未能停止浏览器' }, { status: 400 }) : Response.json(state)
    },
  })
  await click('更新至')
  assert.match(document.body.textContent, /已取消更新.*「停止抖音漫游」/)
  await click('更新至')
  assert.equal(tries, 2)
  assert.deepEqual(manager.calls, [])
})

test('unloading while waiting for stop cancels installation', async (t) => {
  const manager = pluginManager()
  const pending = Promise.withResolvers()
  const { click, dispose, button, ops } = await renderSettings(t, {
    manager,
    phase: 'running',
    github: githubFixture(),
    stop: () => pending.promise,
  })
  await click('更新至')
  assert.equal(ops.at(-1).op, 'prepareUpdate')
  assert(button('检查更新').disabled)
  dispose()
  await act(async () =>
    pending.resolve(Response.json({ ...initial(), phase: 'stopped', logs: [], uncertain: [] })),
  )
  assert.deepEqual(manager.calls, [])
})

test('a pending update check does not block settings and is aborted on plugin disposal', async (t) => {
  let signal
  const { click, dispose, checks, button, tab } = await renderSettings(t, {
    github: (_, options) => {
      signal = options.signal
      return new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason)))
    },
  })
  assert(button('检查更新').disabled)
  await tab('运行配置')
  await click('刷新列表')
  assert.deepEqual(checks, [firstTags])
  await act(async () => dispose())
  assert.equal(signal.aborted, true)
})

test('reply and memory disclosures stay visible as small print before and after starting', async (t) => {
  const { tab, click } = await renderSettings(t, {
    phase: 'ready',
    account: '已登录',
    settings: { ...defaults, workspace: 'w', model: 'm', provider: 'p' },
    friends: [{ id: 'friend-a', enabled: true, name: '好友', until: 0 }],
  })
  const panel = await tab('自动回复')
  for (const running of [false, true]) {
    if (running) await click('自动回复')
    const toggle = panel.querySelector('[role=switch]')
    assert.equal(toggle.getAttribute('aria-checked'), String(running))
    assert.equal(panel.querySelector('input[type=checkbox]'), null)
    assert.doesNotMatch(panel.textContent, /我同意|使用聊天记忆|每次引用|最近 12 条/)
    const details = toggle
      .getAttribute('aria-describedby')
      .split(' ')
      .map((id) => document.getElementById(id))
    assert.ok(details.every((el) => el.tagName === 'SMALL'))
    const text = details.map((el) => el.textContent).join('')
    assert.match(text, /直接发送回复.*聊天记忆相互独立.*暂停期间的对话.*所选模型提供方/)
    assert.match(text, /DSH.*摘要模型提供方.*压缩.*明文保存在本机.*手动清空/)
  }
})

test('the saved switch stays on and can be turned off while waiting for a model or new friend', async (t) => {
  const note = '自动回复已开启，正在等待添加可回复的好友。'
  const { tab, ops } = await renderSettings(t, { phase: 'ready', autoReply: true, account: '原账号', note })
  assert.equal(document.querySelector('header .tag').textContent, '自动回复待恢复')
  const reply = await tab('自动回复')
  const button = reply.querySelector('[role=switch]')
  assert.equal(button.getAttribute('aria-checked'), 'true')
  assert.equal(button.disabled, false)
  assert.ok(reply.textContent.includes(note))
  await act(async () => button.click())
  assert.equal(ops.at(-1).op, 'pause')
  assert.equal(button.getAttribute('aria-checked'), 'false')
})

test('only selected groups are submitted, with a shared switch, separate controls and no private IDs', async (t) => {
  const groupList = [
    { id: 'group:7654321', name: '同名群', members: 4 },
    { id: 'group:8765432', name: '同名群', members: 7 },
  ]
  const { tab, ops, click } = await renderSettings(t, {
    phase: 'ready',
    account: '当前账号',
    groupList,
    settings: { ...defaults, workspace: 'w', model: 'm', provider: 'p' },
  })
  const panel = await tab('指定会话')
  assert.equal(
    ops.some((data) => data.op === 'groups'),
    false,
  )
  assert.equal(panel.querySelector('[role=switch]'), null)
  await click('选择群聊')
  assert.match(panel.textContent, /4 人.*654321.*7 人.*765432/)
  await act(async () => panel.querySelectorAll('.choices input')[1].click())
  await click('添加所选群聊')
  assert.deepEqual(
    ops.find((data) => data.op === 'addGroups'),
    { op: 'addGroups', revision: 0, ids: [groupList[1].id] },
  )
  assert.doesNotMatch(panel.textContent, /654321/)
  const sharePermission = panel.querySelector('[aria-label="允许向同名群分享作品"]')
  assert.equal(sharePermission.checked, false)
  await act(async () => sharePermission.click())
  assert.equal(sharePermission.checked, true)
  assert.deepEqual(ops.find((data) => data.op === 'contactPermission'), {
    op: 'contactPermission',
    id: groupList[1].id,
    permission: 'share',
    enabled: true,
    revision: 0,
  })
  const toggle = (await tab('自动回复')).querySelector('[role=switch]')
  assert.equal(toggle.disabled, false)
  await act(async () => toggle.click())
  assert.equal(toggle.getAttribute('aria-checked'), 'true')
  await tab('指定会话')
  const replyPermission = panel.querySelector('[aria-label="允许对同名群自动回复"]')
  assert.equal(replyPermission.checked, true)
  await act(async () => replyPermission.click())
  assert.equal(replyPermission.checked, false)
  assert.deepEqual(ops.filter((data) => data.op === 'contactPermission').map(({ op: _op, ...data }) => data), [
    { id: groupList[1].id, permission: 'share', enabled: true, revision: 0 },
    { id: groupList[1].id, permission: 'reply', enabled: false, revision: 0 },
  ])
  await click('清空记忆')
  await click('确认清空')
  await click('移除')
  assert.deepEqual(
    ops.filter((o) => o.op === 'group'),
    ['forget', 'remove'].map((action) => ({ op: 'group', action, id: groupList[1].id, revision: 0 })),
  )
  assert.equal(
    ops.some((o) => ['mutuals', 'friend', 'pause'].includes(o.op)),
    false,
  )
})
