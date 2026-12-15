import { build } from 'esbuild'
import { readFile, readdir } from 'node:fs/promises'
const { name, version } = JSON.parse(await readFile('package.json', 'utf8'))
await build({
  entryPoints: (await readdir('src')).filter((f) => f.endsWith('.ts')).map((f) => 'src/' + f),
  outdir: 'lib',
  platform: 'node',
  target: 'node24',
  format: 'esm',
})
await build({
  entryPoints: ['src/client.tsx'],
  outfile: 'lib/client.js',
  bundle: true,
  format: 'cjs',
  platform: 'browser',
  external: ['react'],
  target: 'es2022',
  define: { __VERSION__: JSON.stringify(version) },
  banner: {
    js:
      'window.__ModuleLoader__.load({ id: ' +
      JSON.stringify(name) +
      ', factory: (require) => { var module = { exports: {} }; var exports = module.exports;',
  },
  footer: { js: 'return module.exports; } });' },
})
