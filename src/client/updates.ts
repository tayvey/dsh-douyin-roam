/*!
 * Update code adapted from dsh-wsl-bridge.
 * MIT License
 *
 * Copyright (c) 2026 tayvey
 *
 * Permission is hereby granted, free of charge, to any person obtaining a copy
 * of this software and associated documentation files (the "Software"), to deal
 * in the Software without restriction, including without limitation the rights
 * to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
 * copies of the Software, and to permit persons to whom the Software is
 * furnished to do so, subject to the following conditions:
 *
 * The above copyright notice and this permission notice shall be included in all
 * copies or substantial portions of the Software.
 *
 * THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
 * IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
 * FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
 * AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
 * LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
 * OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
 * SOFTWARE.
 */
import { name as pluginId } from '../shared.js'

// Replaced by esbuild from the same package.json that DSH installs.
declare const __VERSION__: string
export const currentVersion = __VERSION__
const repository = 'tayvey/' + pluginId
const api = 'https://api.github.com/repos/' + repository
const commitPattern = /^[0-9a-f]{40}$/
const versionPattern = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-(alpha|beta|rc)\.(0|[1-9]\d*))?$/
const previews = currentVersion.includes('-')
const pinnedGitHub =
  /^(?:github:|git@github\.com:|(?:git\+)?(?:https?|ssh|git):\/\/(?:git@)?github\.com\/)([^/#]+\/[^/#]+?)(?:\.git)?#[0-9a-f]{40}$/i

export interface ReleaseTag {
  name: string
  version: string
  sha: string
}

export type ReleaseNotes = { text: string } | { error: string }

interface Release {
  version: string
  spec: string
  source: '正式版' | '预发布版' | 'main'
  tags: ReleaseTag[]
}

interface Bundle {
  name: string
  source?: string
  version?: string
  update?: 'registry' | 'git'
}

type Result<T> = { ok: true; value: T } | { ok: false }
interface Change {
  application: string
  failedAt?: string
}
export interface PluginManager {
  listBundles(options: { names: string[] }): Promise<Result<Bundle[]>>
  updateBundle(
    name: string,
    version: string,
    options: { spec: string },
  ): Promise<
    Result<{
      step: 'check' | 'remove' | 'install'
      result: Change
      restore?: Change
    }>
  >
}

export type UpdateState =
  | { phase: 'idle' | 'checking' | 'installing' | 'message'; message: string }
  | { phase: 'current' | 'available' | 'manual'; message: string; release: Release }

class CheckError extends Error {}

function parts(version: string) {
  const match = versionPattern.exec(version)
  if (!match) {
    throw new CheckError('暂时无法识别 GitHub 上的版本号。')
  }
  const [, major, minor, patch, stage = 'stable', sequence = '0'] = match
  const rank = ['alpha', 'beta', 'rc', 'stable'].indexOf(stage)
  const values = [Number(major), Number(minor), Number(patch), rank, Number(sequence)]
  if (!values.every(Number.isSafeInteger)) throw new CheckError('版本号无效。')
  return values
}

function compareVersions(version: string, installed: string) {
  const left = parts(version)
  const right = parts(installed)
  const first = left.findIndex((part, index) => part !== right[index])
  return first === -1 ? 0 : left[first]! - right[first]!
}

async function github(path: string, signal: AbortSignal, { raw = false, optional = false } = {}) {
  const response = await window.fetch(api + path, {
    signal,
    cache: 'no-store',
    credentials: 'omit',
    redirect: 'error',
    referrerPolicy: 'no-referrer',
    headers: { Accept: raw ? 'application/vnd.github.raw+json' : 'application/vnd.github+json' },
  })
  if (response.status === 404) {
    if (optional) return null
    if (path.startsWith('/tags?'))
      throw new CheckError('暂时无法访问更新仓库 ' + repository + '（GitHub 404）。')
    if (path === '/git/ref/heads/main') throw new CheckError('更新仓库暂无正式版或可用的 main 分支。')
  }
  if (response.status === 403 || response.status === 429) {
    throw new CheckError('GitHub 暂时限制了访问，请稍后再试。')
  }
  if (!response.ok) throw new CheckError('GitHub 返回 HTTP ' + response.status + '，请稍后重试。')
  return response.json()
}

// Only preview installations follow preview tags. The first stable upgrade
// automatically switches the next run to the stable channel.
async function releaseTags(signal: AbortSignal) {
  const versions = new Map<string, ReleaseTag>()
  for (let page = 1; ; page++) {
    const tags = await github('/tags?per_page=100&page=' + page, signal)
    if (!Array.isArray(tags)) throw new CheckError('无法读取 GitHub 版本标签。')
    for (const tag of tags) {
      if (typeof tag?.name !== 'string') throw new CheckError('无法识别 GitHub 版本标签。')
      const version = tag.name.replace(/^v/, '')
      if (!versionPattern.test(version) || versions.has(version) || (!previews && version.includes('-')))
        continue
      if (typeof tag.commit?.sha !== 'string' || !commitPattern.test(tag.commit.sha)) {
        throw new CheckError('无法确认 GitHub 上的版本提交。')
      }
      versions.set(version, { name: tag.name, version, sha: tag.commit?.sha })
    }
    if (tags.length < 100) break
  }
  return [...versions.values()].sort((a, b) => compareVersions(b.version, a.version))
}

async function readNotes(tag: ReleaseTag, signal: AbortSignal): Promise<string> {
  const release = await github('/releases/tags/' + tag.name, signal, { optional: true })
  if (release && release.tag_name !== tag.name) throw new CheckError('更新说明与所选版本不一致。')
  if (typeof release?.body === 'string' && release.body.trim()) return release.body.trim()

  // Older versions only have an annotated Git tag. The tag object and the
  // commit it describes have different SHAs.
  const ref = await github('/git/ref/tags/' + tag.name, signal)
  if (ref?.object?.type === 'commit') {
    if (ref.object.sha !== tag.sha) throw new CheckError('版本标签已变更，请重新检查更新。')
    return ''
  }
  if (ref?.object?.type !== 'tag' || !commitPattern.test(ref.object.sha)) {
    throw new CheckError('无法读取版本标签。')
  }
  const annotation = await github('/git/tags/' + ref.object.sha, signal)
  if (
    annotation?.tag !== tag.name ||
    annotation.object?.type !== 'commit' ||
    annotation.object.sha !== tag.sha
  ) {
    throw new CheckError('版本标签已变更，请重新检查更新。')
  }
  const text = typeof annotation.message === 'string' ? annotation.message.trim() : ''
  const [title, ...body] = text.split(/\r?\n/)
  return title === pluginId + ' ' + tag.name || title === tag.name ? body.join('\n').trim() : text
}

const reinstall =
  '当前安装方式不支持直接更新。请复制新版地址，保存设置并点击「停止抖音漫游」，在「插件」中卸载旧版后重新安装。'

export function createUpdates(manager: () => PluginManager | undefined) {
  let state: UpdateState = { phase: 'idle', message: '' }
  const listeners = new Set<() => void>()
  const lifetime = new AbortController()
  let cached: Pick<Release, 'spec' | 'version'> | undefined

  function publish(next: UpdateState) {
    if (lifetime.signal.aborted) return
    state = next
    for (const listener of listeners) listener()
  }

  function message(text: string) {
    publish({ phase: 'message', message: text })
  }

  // Only use main if GitHub positively reported no eligible tags. Network
  // failures must never switch users to an unreleased commit.
  async function latest(): Promise<Release> {
    const signal = AbortSignal.any([lifetime.signal, AbortSignal.timeout(10000)])
    const tags = await releaseTags(signal)
    const tag = tags[0]
    let sha = tag?.sha
    if (!tag) {
      const ref = await github('/git/ref/heads/main', signal)
      if (ref?.object?.type === 'commit') sha = ref.object.sha
    }
    if (typeof sha !== 'string' || !commitPattern.test(sha)) {
      throw new CheckError('无法确认 GitHub 上的最新提交。')
    }
    const spec = 'github:' + repository + '#' + sha
    const source = !tag ? 'main' : tag.version.includes('-') ? '预发布版' : '正式版'
    if (cached?.spec !== spec) {
      const pkg = await github('/contents/package.json?ref=' + sha, signal, { raw: true })
      if (
        pkg?.name !== pluginId ||
        typeof pkg.version !== 'string' ||
        typeof pkg.dsh?.bundle?.patch !== 'string' ||
        !pkg.dsh.bundle.patch.trim()
      ) {
        throw new CheckError('GitHub 上的插件信息不完整，请稍后重试。')
      }
      parts(pkg.version)
      cached = { spec, version: pkg.version }
    }
    if (tag && tag.version !== cached.version) throw new CheckError('版本标签与插件版本不一致，已停止更新。')
    if (!previews && cached.version.includes('-')) throw new CheckError('暂无可用的正式版。')
    return { ...cached, source, tags }
  }

  async function loadNotes(tag: ReleaseTag, cancelled: AbortSignal): Promise<ReleaseNotes> {
    const signal = AbortSignal.any([lifetime.signal, cancelled, AbortSignal.timeout(10000)])
    try {
      return { text: await readNotes(tag, signal) }
    } catch (error) {
      return { error: error instanceof CheckError ? error.message : '读取更新内容失败，请检查网络后重试。' }
    }
  }

  async function check() {
    if (state.phase === 'checking' || state.phase === 'installing' || lifetime.signal.aborted) return
    publish({ phase: 'checking', message: '正在检查更新…' })
    let release: Release
    try {
      release = await latest()
      if (compareVersions(release.version, currentVersion) <= 0) {
        return publish({
          phase: 'current',
          release,
          message:
            release.version === currentVersion
              ? '已是最新版本 · ' + release.source
              : '当前版本高于 ' + release.source + ' v' + release.version + '，无需更新。',
        })
      }
    } catch (error) {
      return message(
        error instanceof CheckError ? error.message : '检查更新失败，请检查网络和 GitHub 代理后重试。',
      )
    }
    try {
      if (lifetime.signal.aborted) return
      const service = manager()
      const result = await service?.listBundles({ names: [pluginId] })
      const bundle = result?.ok ? result.value.find((item) => item.name === pluginId) : undefined
      let newerThanInstalled = false
      if (bundle?.version) {
        try {
          newerThanInstalled = compareVersions(release.version, bundle.version) > 0
        } catch {
          // An unrecognized installed version cannot safely be replaced here.
        }
      }
      if (bundle?.version && bundle.version !== currentVersion && !newerThanInstalled) {
        return message('已安装版本不低于可用更新，请重启 DSH 后再检查。')
      }
      if (
        service &&
        bundle &&
        (bundle.version === currentVersion || newerThanInstalled) &&
        bundle.update === 'git' &&
        pinnedGitHub.exec(bundle.source ?? '')?.[1] === repository &&
        typeof service.updateBundle === 'function'
      ) {
        return publish({ phase: 'available', release, message: 'DSH 安装更新时可能会暂时关闭设置页。' })
      }
      if (bundle) return publish({ phase: 'manual', release, message: reinstall })
    } catch {
      // A client without plugin management can still show the verified spec.
    }
    publish({
      phase: 'manual',
      release,
      message: '当前无法使用插件管理器更新，请在有管理权限的 DSH 中用下方地址重新安装。',
    })
  }

  async function install(stopBrowser?: () => Promise<boolean>) {
    if (state.phase !== 'available' || lifetime.signal.aborted) return
    const { release } = state
    publish({ phase: 'installing', message: '正在安装 v' + release.version + '，请稍候…' })
    try {
      const service = manager()
      if (!service?.updateBundle) return publish({ phase: 'manual', release, message: reinstall })
      if (stopBrowser) {
        const stopped = await stopBrowser().catch(() => false)
        if (lifetime.signal.aborted) return
        if (!stopped)
          return publish({
            phase: 'available',
            release,
            message: '专用浏览器未关闭，已取消更新。请在「账号登录」中点击「停止抖音漫游」后重试。',
          })
      }
      // DSH checks origin and version again and owns removal and rollback.
      const answer = await service.updateBundle(pluginId, release.version, { spec: release.spec })
      if (!answer.ok) return message('未能确认更新结果，请在「插件」中查看安装状态。')
      const { step, result, restore } = answer.value
      if (step === 'install' && result.application === 'restart-required') {
        return message('已安装 v' + release.version + '，请完全退出并重启 DSH。')
      }
      if (step === 'install' && result.application === 'applied') {
        return message('已安装 v' + release.version + '。若版本号未刷新，请重启 DSH。')
      }
      if (restore?.application === 'applied' || restore?.application === 'restart-required') {
        return message('更新失败，DSH 已恢复旧版。请重启后再试。')
      }
      if (restore)
        return publish({
          phase: 'manual',
          release,
          message: '更新失败，DSH 未能恢复旧版。请在「插件」中检查安装状态，使用下方地址重新安装。',
        })
      if (result.failedAt === 'spec-host') return message('DSH 无法访问 GitHub，请检查 Git 代理后重试。')
      publish({
        phase: 'manual',
        release,
        message: '更新未完成，请先在「插件」中检查安装状态，必要时用下方地址重新安装。',
      })
    } catch {
      message('更新连接中断，请在「插件」中查看安装状态。')
    }
  }

  return {
    getSnapshot: () => state,
    subscribe(listener: () => void) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    check,
    install,
    loadNotes,
    dispose() {
      lifetime.abort()
      listeners.clear()
    },
  }
}

export type Updates = ReturnType<typeof createUpdates>
