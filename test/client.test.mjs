import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { JSDOM } from 'jsdom'
import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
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
    note = '',
    qr,
    stop,
    drafts = [],
    installed = pkg.version,
  } = {},
) {
  const dom = new JSDOM('<main></main>', { url: 'https://test.invalid/dsh/', runScripts: 'outside-only' })
  const w = dom.window
  globalThis.window = w
  globalThis.document = w.document
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  const root = createRoot(w.document.querySelector('main'))
  const state = {
    phase,
    settings: defaults,
    note,
    qr,
    revision: 0,
    account: '',
    friends: [],
    drafts,
    logs: [],
    stats: initial().stats,
    uncertain: [],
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
        models: [{ id: 'm', name: 'Chat', provider: 'p', providerName: 'Provider' }],
      })
    if (data.op === 'efforts') return Response.json([{ id: 'lite', name: 'Lite' }])
    if (data.op === 'manual') state.phase = state.phase === 'verify' ? 'manualLogin' : 'manual'
    if (data.op === 'stop') {
      if (stop) return stop(state)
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
    [...w.document.querySelectorAll('button')].find((btn) => btn.textContent.includes(text))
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
  return { root, open, click, button, select, checks, ops, dispose }
}

test('login shows a fallback for additional verification before the QR is scanned', async (t) => {
  const { button, ops } = await renderSettings(t, { phase: 'login', qr: 'data:image/png;base64,AA==' })
  assert.ok(document.querySelector('img.qr'))
  assert.match(document.body.textContent, /短信或安全验证/)
  assert.ok(button('打开浏览器接管'))
  assert(!ops.some((op) => op.op === 'manual'))
})

test('verification replaces QR and refresh with an explicit manual handoff', async (t) => {
  const { button, click, ops } = await renderSettings(t, {
    phase: 'verify',
    note: '抖音需要短信验证。',
    qr: 'data:image/png;base64,AA==',
  })
  assert.match(document.querySelector('[role=alert]').textContent, /短信验证/)
  assert.equal(document.querySelector('img.qr'), null)
  assert.equal(button('刷新登录'), undefined)
  assert.equal(button('扫码登录'), undefined)
  assert.ok(button('打开浏览器验证').classList.contains('main'))
  await click('打开浏览器验证')
  assert.deepEqual(ops.at(-1), { op: 'manual' })
  assert.match(document.body.textContent, /窗口登录中/)
  assert.equal(button('扫码登录'), undefined)
  assert.equal(button('打开浏览器接管'), undefined)
  assert(!button('手动恢复后台').classList.contains('main'))
  assert.equal(document.querySelector('img.qr'), null)
  await click('恢复后台')
  assert.deepEqual(ops.at(-1), { op: 'connect' })
})

test('rechecking a saved session hides stale login controls and allows stopping', async (t) => {
  const { button } = await renderSettings(t, { phase: 'restoring', qr: 'data:image/png;base64,AA==' })
  assert.match(document.body.textContent, /核对账号中/)
  assert.equal(document.querySelector('img.qr'), null)
  for (const label of ['扫码登录', '恢复后台', '打开浏览器接管', '立即暂停'])
    assert.equal(button(label), undefined)
  assert.ok(button('停止'))
})

test('an unresolved profile offers another check without suggesting a new login', async (t) => {
  const { button, click, ops } = await renderSettings(t, {
    phase: 'unconfirmed',
    qr: 'data:image/png;base64,AA==',
  })
  assert.match(document.body.textContent, /账号待核对/)
  assert.equal(document.querySelector('img.qr'), null)
  assert.equal(button('扫码登录'), undefined)
  assert.equal(button('刷新登录'), undefined)
  assert.equal(button('开始运行'), undefined)
  assert.ok(button('打开浏览器接管'))
  await click('重新核对账号')
  assert.deepEqual(ops.at(-1), { op: 'connect' })
})

test('settings remain usable with an unavailable update repository', async (t) => {
  const { select, ops, click, checks } = await renderSettings(t)
  assert.deepEqual(checks, [firstTags])
  assert.match(document.body.textContent, /GitHub 404/)
  assert(document.body.textContent.includes('扫码登录'))
  await select('工作区', 'w')
  await select('提供方 / 模型', '0')
  await select('思考强度', 'lite')
  await select('回复方式', 'draft')
  await click('保存设置')
  assert.deepEqual(ops.at(-1), {
    op: 'configure',
    revision: 0,
    settings: { ...defaults, workspace: 'w', model: 'm', provider: 'p', effort: 'lite', mode: 'draft' },
  })
  assert.equal(
    ops.some((o) => ['connect', 'manual', 'start', 'draft'].includes(o.op)),
    false,
  )
  assert(document.body.textContent.includes('设置已保存'))
})

test('role selection controls the assistant label, persists the choice, and can be discarded', async (t) => {
  const { select, click, ops } = await renderSettings(t)
  const marker = () =>
    [...document.querySelectorAll('label')].find((l) => l.textContent.includes('首次回复每位好友'))
  assert.equal(marker(), undefined)
  assert.match(document.body.textContent, /回复不加助手前缀/)
  await select('账号角色', 'assistant')
  assert.match(document.body.textContent, /会说明自己是你的 AI 助手/)
  assert.match(document.body.textContent, /清空原角色的对话记忆/)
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

test('first assistant draft shows the final outgoing text before approval', async (t) => {
  const drafts = [
    {
      id: 'id',
      peer: 'p',
      input: '你好',
      prefix: '（AI 助手回复）',
      text: '早啊',
      expires: Date.now() + 60000,
    },
  ]
  const { click, ops } = await renderSettings(t, { phase: 'running', drafts })
  assert.equal(document.querySelector('[aria-label="发送预览"]').textContent, '（AI 助手回复）早啊')
  await click('确认发送给')
  assert.deepEqual(ops.at(-1), { op: 'draft', key: 'id', text: '早啊' })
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
  assert.match(document.body.textContent, /重启 DSH 后再检查/)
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
  const { select, ops, click, button } = await renderSettings(t, {
    manager,
    phase: 'running',
    github: githubFixture(),
  })
  await click('检查更新')
  assert(!ops.some((item) => item.op === 'stop'))
  assert.match(document.body.textContent, /保留本机登录/)
  await select('工作区', 'w')
  assert(button('更新至').disabled)
  assert.match(document.body.textContent, /先保存设置/)
  await click('放弃更改')
  await click('更新至')
  assert.deepEqual(
    ops.filter((item) => item.op === 'stop'),
    [{ op: 'stop' }],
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
  assert.match(document.body.textContent, /已取消更新/)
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
  assert.equal(ops.at(-1).op, 'stop')
  assert(button('检查更新').disabled)
  dispose()
  await act(async () =>
    pending.resolve(Response.json({ ...initial(), phase: 'stopped', logs: [], drafts: [], uncertain: [] })),
  )
  assert.deepEqual(manager.calls, [])
})

test('a pending update check does not block settings and is aborted on plugin disposal', async (t) => {
  let signal
  const { click, dispose, checks, button } = await renderSettings(t, {
    github: (_, options) => {
      signal = options.signal
      return new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason)))
    },
  })
  assert(button('检查更新').disabled)
  await click('刷新列表')
  assert.deepEqual(checks, [firstTags])
  await act(async () => dispose())
  assert.equal(signal.aborted, true)
})
