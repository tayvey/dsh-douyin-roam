import { createReadStream, createWriteStream } from 'node:fs'
import { appendFile, chmod, mkdir, open, rename, stat } from 'node:fs/promises'
import { spawn } from 'node:child_process'
import { dirname, join } from 'node:path'
import { pipeline } from 'node:stream/promises'
import { randomUUID } from 'node:crypto'
import { createInterface } from 'node:readline'
import { dataRoot, Notice } from './state.js'

export type RunLogLevel = 'debug' | 'info' | 'warn' | 'error'
export type RunLogCategory = 'state' | 'browser' | 'message' | 'model' | 'send' | 'feed' | 'storage' | 'runtime'
export type RunLogEntry = {
  at: number
  level: RunLogLevel
  category: RunLogCategory
  message: string
  details?: Record<string, string | number | boolean>
}
export type RecoveredStatsBucket = {
  at: number
  received: number
  sent: number
  calls: number
  tokens: number
}

const mib = 1024 * 1024
const statsBucketMs = 5 * 60 * 1000
const statsWindowMs = 7 * 24 * 60 * 60 * 1000

function launch(command: string, args: string[]) {
  return new Promise<void>((resolve, reject) => {
    const child = spawn(command, args, { detached: true, stdio: 'ignore' })
    child.once('error', reject)
    child.once('spawn', () => {
      child.unref()
      resolve()
    })
  })
}

async function openWithDefault(file: string) {
  const commands: [string, string[]][] =
    process.platform === 'win32'
      ? [['explorer.exe', [file]]]
      : process.platform === 'darwin'
        ? [['open', [file]]]
        : process.platform === 'linux' && (process.env.WSL_DISTRO_NAME || process.env.WSL_INTEROP)
          ? [
              ['wslview', [file]],
              ['xdg-open', [file]],
              ['gio', ['open', file]],
            ]
          : [
              ['xdg-open', [file]],
              ['gio', ['open', file]],
            ]
  let last: unknown
  for (const [command, args] of commands) {
    try {
      await launch(command!, args!)
      return
    } catch (error) {
      last = error
    }
  }
  const reason = last instanceof Error ? last.message : '系统没有可用的文件查看器'
  throw new Notice('无法打开日志文件。' + reason)
}

export class RunLogStore {
  readonly file = join(dataRoot(), 'logs', 'run.log')
  private maxBytes: number
  private bytes = 0
  private ready = false
  private pending: Promise<void> = Promise.resolve()

  constructor(
    maxMb = 500,
    private onError: (error: unknown) => void = () => {},
  ) {
    this.maxBytes = Math.max(1, Math.floor(maxMb)) * mib
  }

  private enqueue(work: () => Promise<void>) {
    const next = this.pending.then(work).catch((error) => {
      this.onError(error)
      throw error
    })
    this.pending = next.catch(() => {})
    return next
  }

  private async initialize() {
    if (!this.ready) {
      await mkdir(dirname(this.file), { recursive: true, mode: 0o700 })
      const handle = await open(this.file, 'a', 0o600)
      await handle.close()
      await chmod(this.file, 0o600)
      this.bytes = (await stat(this.file)).size
      this.ready = true
    }
    if (this.bytes > this.maxBytes) await this.prune()
  }

  append(entry: RunLogEntry) {
    const line = JSON.stringify(entry) + '\n'
    void this.enqueue(async () => {
      await this.initialize()
      await appendFile(this.file, line, { encoding: 'utf8', mode: 0o600 })
      this.bytes += Buffer.byteLength(line)
      if (this.bytes > this.maxBytes) await this.prune()
    }).catch(() => {})
  }

  async setMaxMb(maxMb: number) {
    this.maxBytes = Math.max(1, Math.floor(maxMb)) * mib
    await this.enqueue(async () => {
      await this.initialize()
      await this.prune()
    })
  }

  private async prune() {
    if (this.bytes <= this.maxBytes) return
    const keepBytes = Math.floor(this.maxBytes * 0.8)
    const target = Math.max(0, this.bytes - keepBytes)
    const handle = await open(this.file, 'r')
    let offset = target
    try {
      const buffer = Buffer.allocUnsafe(64 * 1024)
      while (offset < this.bytes) {
        const { bytesRead } = await handle.read(buffer, 0, buffer.length, offset)
        if (!bytesRead) break
        const newline = buffer.subarray(0, bytesRead).indexOf(0x0a)
        if (newline >= 0) {
          offset += newline + 1
          break
        }
        offset += bytesRead
      }
    } finally {
      await handle.close()
    }
    if (offset >= this.bytes) {
      const handle = await open(this.file, 'w', 0o600)
      await handle.close()
      this.bytes = 0
      return
    }
    const temporary = this.file + '.' + randomUUID() + '.tmp'
    await pipeline(
      createReadStream(this.file, { start: offset }),
      createWriteStream(temporary, { flags: 'w', mode: 0o600 }),
    )
    await rename(temporary, this.file)
    this.bytes = (await stat(this.file)).size
  }

  async flush() {
    await this.pending
  }

  async recoverStats(now = Date.now()): Promise<RecoveredStatsBucket[]> {
    await this.enqueue(() => this.initialize())
    await this.flush()
    const from = now - statsWindowMs
    const buckets = new Map<number, RecoveredStatsBucket>()
    const input = createReadStream(this.file, { encoding: 'utf8' })
    const lines = createInterface({ input, crlfDelay: Infinity })
    for await (const line of lines) {
      let entry: RunLogEntry
      try {
        entry = JSON.parse(line) as RunLogEntry
      } catch {
        continue
      }
      if (!Number.isFinite(entry.at) || entry.at < from || entry.at > now) continue
      let metric: keyof Omit<RecoveredStatsBucket, 'at'> | undefined
      let count = 1
      if (entry.category === 'message' && entry.message === '收到一条新消息，已计入统计。') metric = 'received'
      else if (entry.category === 'send' && entry.message === '已在原会话确认回复。') metric = 'sent'
      else if (entry.category === 'model' && entry.message === '模型用量已计入统计。') {
        if (entry.details?.metric === 'calls' || entry.details?.metric === 'tokens') {
          metric = entry.details.metric
          count = typeof entry.details.count === 'number' ? entry.details.count : 0
        }
      }
      if (!metric || !Number.isFinite(count) || count <= 0) continue
      const at = Math.floor(entry.at / statsBucketMs) * statsBucketMs
      let bucket = buckets.get(at)
      if (!bucket) {
        bucket = { at, received: 0, sent: 0, calls: 0, tokens: 0 }
        buckets.set(at, bucket)
      }
      bucket[metric] += count
    }
    return [...buckets.values()].sort((a, b) => a.at - b.at)
  }

  async open() {
    await this.enqueue(() => this.initialize())
    await this.flush()
    await openWithDefault(this.file)
    return { path: this.file, bytes: this.bytes, maxBytes: this.maxBytes }
  }
}
