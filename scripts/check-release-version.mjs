import { readFile } from 'node:fs/promises'

const { version } = JSON.parse(await readFile('package.json', 'utf8'))
const client = await readFile('lib/client.js', 'utf8')
const expected = `var currentVersion = ${JSON.stringify(version)};`

if (!client.includes(expected)) {
  throw new Error(`Compiled client version does not match package.json ${version}`)
}

process.stdout.write(`Compiled client version matches ${version}.\n`)
