// Use DSH's Windows Node and pnpm (or local pnpm on Linux) in a disposable profile.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createRequire, registerHooks } from 'node:module'
import { tmpdir } from 'node:os'
import { mkdtemp, rm, writeFile, copyFile } from 'node:fs/promises'
import { dirname, join, resolve, basename } from 'node:path'
import { pathToFileURL } from 'node:url'
import pkg from '../package.json' with { type: 'json' }
const windows = process.platform === 'win32'
const pnpm = resolve(dirname(process.execPath), '../../pnpm/bin/pnpm.mjs')
const dir = await mkdtemp(join(tmpdir(), 'roam-pack-'))
const file = resolve(import.meta.dirname, '../artifacts', `${pkg.name}-${pkg.version}.tgz`)
try {
  await writeFile(join(dir, 'package.json'), '{"name":"smoke","private":true}')
  await writeFile(
    join(dir, 'pnpm-workspace.yaml'),
    'packages:\n  - .\nnodeLinker: hoisted\nautoInstallPeers: false\n',
  )
  if (process.argv.includes('--local-copy')) await copyFile(file, join(dir, basename(file)))
  const spec = process.argv.includes('--local-copy') ? join(dir, basename(file)) : file
  const args = ['add', '--offline', '--ignore-scripts', '--store-dir', join(dir, 'store'), spec]
  execFileSync(windows ? process.execPath : 'pnpm', windows ? [pnpm, ...args] : args, {
    cwd: dir,
    stdio: 'inherit',
    timeout: 90000,
  })

  const entry = createRequire(join(dir, 'package.json')).resolve(pkg.name)
  const fromPlugin = createRequire(entry)
  for (const name of Object.keys(pkg.dependencies)) fromPlugin.resolve(name)
  for (const name of Object.keys(pkg.peerDependencies))
    assert.throws(() => fromPlugin.resolve(name), { code: 'MODULE_NOT_FOUND' }, name)

  // Model the host resolver with the development SDK, only for declared peers.
  const hooks = registerHooks({
    resolve(name, context, next) {
      return next(
        name,
        Object.hasOwn(pkg.peerDependencies, name) ? { ...context, parentURL: import.meta.url } : context,
      )
    },
  })
  try {
    const plugin = await import(pathToFileURL(entry).href)
    assert.equal(plugin.name, pkg.name)
    assert.equal(typeof plugin.apply, 'function')
    console.log(plugin.name, 'loaded with host peers')
  } finally {
    hooks.deregister()
  }
} finally {
  await rm(dir, { recursive: true, force: true, maxRetries: 4 })
}
