import { accessSync, constants, realpathSync, statSync } from 'node:fs'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { basename, isAbsolute, join } from 'node:path'
import { chromium } from 'playwright-core'
import { browserNames, type BrowserChoice, type BrowserKind } from './shared.js'
import { Notice } from './state.js'

type Executable = { kind: BrowserKind; path: string }

function browserKind(path: string): BrowserKind | undefined {
  const name = basename(path).toLowerCase()
  if (process.platform === 'win32' && !name.endsWith('.exe')) return
  if (/^(msedge(?:\.exe)?|microsoft edge|microsoft-edge(?:-stable)?)$/.test(name)) return 'edge'
  if (/^(chrome(?:\.exe)?|google chrome(?: for testing)?|google-chrome(?:-stable)?)$/.test(name))
    return 'chrome'
  if (/^chromium(?:\.exe|-browser)?$/.test(name)) return 'chromium'
}

// The form accepts a local browser executable only, never a command or launch arguments.
function executable(path: string): Executable | undefined {
  if (!isAbsolute(path) || /[\0\r\n"]/.test(path)) return
  if (process.platform === 'win32' && !/^[a-z]:[\\/]/i.test(path)) return
  const kind = browserKind(path)
  if (!kind) return
  try {
    if (!statSync(path).isFile() || browserKind(realpathSync(path)) !== kind) return
    accessSync(path, constants.X_OK)
    return { kind, path }
  } catch {
    return
  }
}

export function cleanBrowserChoice(choice: BrowserChoice): BrowserChoice {
  if (choice.mode !== 'custom') return choice
  // Windows "Copy as path" includes enclosing quotes.
  const path = choice.path.trim().replace(/^"([^"]+)"$/, '$1')
  if (!isAbsolute(path)) throw new Notice('请输入浏览器可执行文件的完整路径。')
  return { mode: 'custom', path }
}

export function resolveBrowser(choice: BrowserChoice = { mode: 'auto' }): Executable {
  if (choice.mode === 'custom') {
    const file = executable(choice.path)
    if (!file) throw new Notice('路径无效或无法执行。请选择本机 Edge、Chrome 或 Chromium 的可执行文件。')
    return file
  }
  const candidates = [
    ...[process.env['ProgramFiles(x86)'], process.env.ProgramFiles, process.env.LOCALAPPDATA]
      .filter((p): p is string => Boolean(p))
      .flatMap((p) => [
        join(p, 'Microsoft/Edge/Application/msedge.exe'),
        join(p, 'Google/Chrome/Application/chrome.exe'),
      ]),
    '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/usr/bin/microsoft-edge',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    '/usr/bin/microsoft-edge-stable',
    '/usr/bin/google-chrome-stable',
  ]
  if (choice.mode === 'auto') {
    if (process.env.DSH_ROAM_BROWSER) candidates.unshift(process.env.DSH_ROAM_BROWSER.trim())
    candidates.push(chromium.executablePath())
  }
  for (const path of candidates) {
    if (choice.mode !== 'auto' && browserKind(path) !== choice.mode) continue
    const file = executable(path)
    if (file) return file
  }
  const name = choice.mode === 'auto' ? 'Edge、Chrome 或 Chromium' : browserNames[choice.mode]
  throw new Notice('未找到 ' + name + '。请在「账号登录 → 高级设置」中选择浏览器或填写自定义路径。')
}

// Keep the original directory intact for the first browser. Other browser families
// get separate profiles under the same account root, erased together on logout.
export async function profilePath(root: string, kind: BrowserKind) {
  await mkdir(root, { recursive: true, mode: 0o700 })
  const marker = join(root, '.dsh-roam-browser')
  let primary: string
  try {
    primary = await readFile(marker, 'utf8')
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e
    primary = kind
    // Before browser selection existed, all logins used automatic detection.
    if (statSync(join(root, 'Local State'), { throwIfNoEntry: false })) {
      try {
        primary = resolveBrowser().kind
      } catch {
        primary = 'legacy'
      }
    }
    await writeFile(marker, primary, { flag: 'wx', mode: 0o600 })
  }
  if (primary === kind) return root
  const path = join(root, 'RoamProfiles', kind)
  await mkdir(path, { recursive: true, mode: 0o700 })
  return path
}
