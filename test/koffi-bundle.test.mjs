import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'

const root = new URL('../vendor/koffi/', import.meta.url)

test('Koffi Windows x64 runtime is bundled without an install script', async () => {
  const manifest = JSON.parse(await readFile(new URL('package.json', root), 'utf8'))
  const binary = await readFile(new URL('build/koffi/win32_x64/koffi.node', root))

  assert.equal(manifest.name, 'koffi')
  assert.equal(manifest.version, '3.1.1')
  assert.equal(manifest.scripts, undefined)
  assert.equal(binary.subarray(0, 2).toString('ascii'), 'MZ')
  assert.ok(binary.length > 100_000)
})
