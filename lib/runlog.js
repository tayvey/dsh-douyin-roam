import { createReadStream, createWriteStream } from "node:fs";
import { appendFile, chmod, mkdir, open, rename, stat } from "node:fs/promises";
import { spawn } from "node:child_process";
import { dirname, join } from "node:path";
import { pipeline } from "node:stream/promises";
import { randomUUID } from "node:crypto";
import { createInterface } from "node:readline";
import { dataRoot, Notice } from "./state.js";
const mib = 1024 * 1024;
const statsBucketMs = 5 * 60 * 1e3;
const statsWindowMs = 7 * 24 * 60 * 60 * 1e3;
function launch(command, args) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { detached: true, stdio: "ignore" });
    child.once("error", reject);
    child.once("spawn", () => {
      child.unref();
      resolve();
    });
  });
}
async function openWithDefault(file) {
  const commands = process.platform === "win32" ? [["explorer.exe", [file]]] : process.platform === "darwin" ? [["open", [file]]] : process.platform === "linux" && (process.env.WSL_DISTRO_NAME || process.env.WSL_INTEROP) ? [
    ["wslview", [file]],
    ["xdg-open", [file]],
    ["gio", ["open", file]]
  ] : [
    ["xdg-open", [file]],
    ["gio", ["open", file]]
  ];
  let last;
  for (const [command, args] of commands) {
    try {
      await launch(command, args);
      return;
    } catch (error) {
      last = error;
    }
  }
  const reason = last instanceof Error ? last.message : "\u7CFB\u7EDF\u6CA1\u6709\u53EF\u7528\u7684\u6587\u4EF6\u67E5\u770B\u5668";
  throw new Notice("\u65E0\u6CD5\u6253\u5F00\u65E5\u5FD7\u6587\u4EF6\u3002" + reason);
}
class RunLogStore {
  constructor(maxMb = 500, onError = () => {
  }) {
    this.onError = onError;
    this.maxBytes = Math.max(1, Math.floor(maxMb)) * mib;
  }
  onError;
  file = join(dataRoot(), "logs", "run.log");
  maxBytes;
  bytes = 0;
  ready = false;
  pending = Promise.resolve();
  enqueue(work) {
    const next = this.pending.then(work).catch((error) => {
      this.onError(error);
      throw error;
    });
    this.pending = next.catch(() => {
    });
    return next;
  }
  async initialize() {
    if (!this.ready) {
      await mkdir(dirname(this.file), { recursive: true, mode: 448 });
      const handle = await open(this.file, "a", 384);
      await handle.close();
      await chmod(this.file, 384);
      this.bytes = (await stat(this.file)).size;
      this.ready = true;
    }
    if (this.bytes > this.maxBytes) await this.prune();
  }
  append(entry) {
    const line = JSON.stringify(entry) + "\n";
    void this.enqueue(async () => {
      await this.initialize();
      await appendFile(this.file, line, { encoding: "utf8", mode: 384 });
      this.bytes += Buffer.byteLength(line);
      if (this.bytes > this.maxBytes) await this.prune();
    }).catch(() => {
    });
  }
  async setMaxMb(maxMb) {
    this.maxBytes = Math.max(1, Math.floor(maxMb)) * mib;
    await this.enqueue(async () => {
      await this.initialize();
      await this.prune();
    });
  }
  async prune() {
    if (this.bytes <= this.maxBytes) return;
    const keepBytes = Math.floor(this.maxBytes * 0.8);
    const target = Math.max(0, this.bytes - keepBytes);
    const handle = await open(this.file, "r");
    let offset = target;
    try {
      const buffer = Buffer.allocUnsafe(64 * 1024);
      while (offset < this.bytes) {
        const { bytesRead } = await handle.read(buffer, 0, buffer.length, offset);
        if (!bytesRead) break;
        const newline = buffer.subarray(0, bytesRead).indexOf(10);
        if (newline >= 0) {
          offset += newline + 1;
          break;
        }
        offset += bytesRead;
      }
    } finally {
      await handle.close();
    }
    if (offset >= this.bytes) {
      const handle2 = await open(this.file, "w", 384);
      await handle2.close();
      this.bytes = 0;
      return;
    }
    const temporary = this.file + "." + randomUUID() + ".tmp";
    await pipeline(
      createReadStream(this.file, { start: offset }),
      createWriteStream(temporary, { flags: "w", mode: 384 })
    );
    await rename(temporary, this.file);
    this.bytes = (await stat(this.file)).size;
  }
  async flush() {
    await this.pending;
  }
  async recoverStats(now = Date.now()) {
    await this.enqueue(() => this.initialize());
    await this.flush();
    const from = now - statsWindowMs;
    const buckets = /* @__PURE__ */ new Map();
    const input = createReadStream(this.file, { encoding: "utf8" });
    const lines = createInterface({ input, crlfDelay: Infinity });
    for await (const line of lines) {
      let entry;
      try {
        entry = JSON.parse(line);
      } catch {
        continue;
      }
      if (!Number.isFinite(entry.at) || entry.at < from || entry.at > now) continue;
      let metric;
      let count = 1;
      if (entry.category === "message" && entry.message === "\u6536\u5230\u4E00\u6761\u65B0\u6D88\u606F\uFF0C\u5DF2\u8BA1\u5165\u7EDF\u8BA1\u3002") metric = "received";
      else if (entry.category === "send" && entry.message === "\u5DF2\u5728\u539F\u4F1A\u8BDD\u786E\u8BA4\u56DE\u590D\u3002") metric = "sent";
      else if (entry.category === "model" && entry.message === "\u6A21\u578B\u7528\u91CF\u5DF2\u8BA1\u5165\u7EDF\u8BA1\u3002") {
        if (entry.details?.metric === "calls" || entry.details?.metric === "tokens") {
          metric = entry.details.metric;
          count = typeof entry.details.count === "number" ? entry.details.count : 0;
        }
      }
      if (!metric || !Number.isFinite(count) || count <= 0) continue;
      const at = Math.floor(entry.at / statsBucketMs) * statsBucketMs;
      let bucket = buckets.get(at);
      if (!bucket) {
        bucket = { at, received: 0, sent: 0, calls: 0, tokens: 0 };
        buckets.set(at, bucket);
      }
      bucket[metric] += count;
    }
    return [...buckets.values()].sort((a, b) => a.at - b.at);
  }
  async open() {
    await this.enqueue(() => this.initialize());
    await this.flush();
    await openWithDefault(this.file);
    return { path: this.file, bytes: this.bytes, maxBytes: this.maxBytes };
  }
}
export {
  RunLogStore
};
