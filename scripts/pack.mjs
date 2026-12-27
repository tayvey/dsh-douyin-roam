import { execFileSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'

// A Git checkout has no node_modules. Only the offline archive can declare bundled dependencies.
const manifest = JSON.parse(await readFile('package.json', 'utf8'))
const destination = resolve('artifacts')
const stage = await mkdtemp(join(tmpdir(), 'dsh-roam-pack-'))
try {
  await mkdir(destination, { recursive: true })
  await writeFile(
    join(stage, 'package.json'),
    JSON.stringify({ ...manifest, bundleDependencies: Object.keys(manifest.dependencies) }, null, 2),
  )
  for (const entry of ['lib', 'locale', 'cordis.patch.yml', 'README.md', 'LICENSE', 'vendor']) {
    await cp(entry, join(stage, entry), { recursive: true })
  }
  // Only stage the plugin's runtime dependencies. DSH supplies its own shared packages.
  const { packages } = JSON.parse(await readFile('package-lock.json', 'utf8'))
  for (const [path, meta] of Object.entries(packages)) {
    if (!path || meta.dev || meta.optional || path.includes('/node_modules/')) continue
    await cp(path, join(stage, path), { recursive: true, dereference: true })
  }
  execFileSync(
    process.execPath,
    [
      process.env.npm_execpath,
      'pack',
      '--pack-destination',
      destination,
      '--cache',
      join(tmpdir(), 'dsh-roam-npm-cache'),
      '--loglevel=error',
    ],
    { cwd: stage, stdio: 'inherit' },
  )
} finally {
  await rm(stage, { recursive: true, force: true })
}
