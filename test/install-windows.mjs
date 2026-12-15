// Use DSH's Windows Node and pnpm in a disposable profile. Never touch desktop settings.
import { execFileSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { mkdtemp, rm, writeFile, copyFile } from 'node:fs/promises'
import { dirname, join, resolve, basename } from 'node:path'
import pkg from '../package.json' with { type: 'json' }
const pnpm = resolve(dirname(process.execPath), '../../pnpm/bin/pnpm.mjs')
const dir = await mkdtemp(join(tmpdir(), 'roam-pack-'))
const file = resolve('artifacts', `${pkg.name}-${pkg.version}.tgz`)
try {
  await writeFile(join(dir, 'package.json'), '{"name":"smoke","private":true}')
  if (process.argv.includes('--local-copy')) await copyFile(file, join(dir, basename(file)))
  const spec = process.argv.includes('--local-copy') ? join(dir, basename(file)) : file
  execFileSync(
    process.execPath,
    [pnpm, 'add', '--offline', '--ignore-scripts', '--store-dir', join(dir, 'store'), spec],
    { cwd: dir, stdio: 'inherit', timeout: 90000 },
  )
  execFileSync(
    process.execPath,
    [
      '--input-type=module',
      '-e',
      `import * as p from 'dsh-douyin-roam'; if(p.name!=='dsh-douyin-roam'||!p.apply)throw Error('no plugin'); console.log(p.name,'loaded')`,
    ],
    { cwd: dir, stdio: 'inherit' },
  )
} finally {
  await rm(dir, { recursive: true, force: true, maxRetries: 4 })
}
