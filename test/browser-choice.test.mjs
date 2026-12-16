import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { cleanBrowserChoice, profilePath, resolveBrowser } from '../lib/browser-choice.js'
import { initial, schema } from '../lib/state.js'
import { DouyinBrowser } from '../lib/browser.js'
import { existsSync } from 'node:fs'
import { randomUUID } from 'node:crypto'

async function fixture(t) {
  const root = await mkdtemp(join(tmpdir(), 'roam-browser-choice-'))
  const saved = { ...process.env }
  const vars = ['DSH_ROAM_BROWSER', 'ProgramFiles(x86)', 'ProgramFiles', 'LOCALAPPDATA']
  t.after(async () => {
    for (const key of vars) {
      if (saved[key] === undefined) delete process.env[key]
      else process.env[key] = saved[key]
    }
    await rm(root, { recursive: true, force: true })
  })
  for (const key of vars) delete process.env[key]
  process.env.ProgramFiles = join(root, 'Program Files')
  const file = async (path) => {
    await mkdir(dirname(path), { recursive: true })
    await writeFile(path, 'test fixture only', { mode: 0o700 })
    return path
  }
  const legacy = await file(join(root, 'old', 'chrome.exe'))
  process.env.DSH_ROAM_BROWSER = legacy
  const edge = await file(join(process.env.ProgramFiles, 'Microsoft/Edge/Application/msedge.exe'))
  const chrome = await file(join(process.env.ProgramFiles, 'Google/Chrome/Application/chrome.exe'))
  return { root, legacy, edge, chrome, file }
}

test('automatic selection respects legacy paths and explicit choices use the requested family', async (t) => {
  const { legacy, edge, chrome } = await fixture(t)
  assert.deepEqual(resolveBrowser(), { kind: 'chrome', path: legacy })
  assert.deepEqual(resolveBrowser({ mode: 'edge' }), { kind: 'edge', path: edge })
  assert.deepEqual(resolveBrowser({ mode: 'chrome' }), { kind: 'chrome', path: chrome })
  assert.deepEqual(resolveBrowser(cleanBrowserChoice({ mode: 'custom', path: '  "' + edge + '"  ' })), {
    kind: 'edge',
    path: edge,
  })
  process.env.DSH_ROAM_BROWSER = join(legacy, 'missing')
  assert.equal(resolveBrowser().path, edge)
  await rm(edge)
  assert.equal(resolveBrowser().path, chrome)
  assert.throws(() => resolveBrowser({ mode: 'custom', path: edge }), /路径无效/)
})

test('only existing absolute paths to browser executables are accepted', async (t) => {
  const { root, edge, file } = await fixture(t)
  const other = await file(join(root, 'unrelated.exe'))
  const folder = join(root, 'empty', 'msedge.exe')
  await mkdir(folder, { recursive: true })
  for (const path of [
    other,
    folder,
    'msedge.exe',
    edge + ' --argument',
    edge + '\n',
    'https://example.com/chrome.exe',
  ]) {
    assert.throws(() => resolveBrowser({ mode: 'custom', path }), /路径无效/)
  }
  assert.throws(() => cleanBrowserChoice({ mode: 'custom', path: 'chrome.exe' }), /完整路径/)
  if (process.platform !== 'win32') {
    const link = join(root, 'chrome')
    await symlink(other, link)
    assert.throws(() => resolveBrowser({ mode: 'custom', path: link }), /路径无效/)
    const invalid = join(root, 'msedge')
    await writeFile(invalid, 'fixture', { mode: 0o600 })
    assert.throws(() => resolveBrowser({ mode: 'custom', path: invalid }), /路径无效/)
  }
})

test('legacy state and existing login profiles remain usable and other browsers use isolated directories', async (t) => {
  const { root } = await fixture(t)
  const state = initial()
  delete state.browser
  assert.deepEqual(schema.parse(state).browser, { mode: 'auto' })
  const dir = randomUUID()
  const base = join(root, dir)
  await mkdir(base)
  await writeFile(join(base, 'Local State'), 'offline fixture')
  const edge = await profilePath(base, 'edge')
  assert.notEqual(edge, base)
  assert.equal(await profilePath(base, 'chrome'), base)
  delete process.env.DSH_ROAM_BROWSER
  assert.equal(await profilePath(base, 'edge'), edge)
  assert.equal(await profilePath(base, 'chrome'), base)
  assert.notEqual(await profilePath(base, 'chromium'), edge)
  assert.ok(existsSync(join(base, 'Local State')))
  await new DouyinBrowser(root).erase(dir)
  assert.equal(existsSync(base), false)
})
