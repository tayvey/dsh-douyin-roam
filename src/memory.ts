import { closeSync, mkdirSync, openSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { estimateTokens, sensitive, type Line } from './model.js'
import { mediaLabels, type MediaRecord } from './media.js'
import { dataRoot, digest, Notice } from './state.js'

export type MemoryLine = Line & { key: string }

// Keep message bodies out of the DSH settings snapshot and its change events.
// Each profile has a database outside the disposable browser directories.
export class ChatMemory {
  private db?: DatabaseSync
  constructor(private file: string) {}
  static local(profile: string) {
    return new ChatMemory(join(dataRoot(), 'memory', profile + '.sqlite'))
  }
  private access<T>(work: (db: DatabaseSync) => T): T {
    try {
      if (!this.db) {
        if (this.file !== ':memory:') {
          mkdirSync(dirname(this.file), { recursive: true, mode: 0o700 })
          closeSync(openSync(this.file, 'a', 0o600))
        }
        const db = new DatabaseSync(this.file)
        try {
          db.exec(`
            PRAGMA secure_delete = ON;
            CREATE TABLE IF NOT EXISTS messages (
              seq INTEGER PRIMARY KEY, owner TEXT NOT NULL, peer TEXT NOT NULL,
              message TEXT UNIQUE NOT NULL, who TEXT NOT NULL, body TEXT NOT NULL
            ) STRICT;
            CREATE INDEX IF NOT EXISTS conversation ON messages(owner, peer, seq);
            CREATE TABLE IF NOT EXISTS summaries (
              owner TEXT NOT NULL, peer TEXT NOT NULL, through_seq INTEGER NOT NULL, body TEXT NOT NULL,
              PRIMARY KEY (owner, peer)
            ) STRICT;
          `)
          this.db = db
        } catch (e) {
          db.close()
          throw e
        }
      }
      return work(this.db)
    } catch {
      throw new Notice('无法读写本机聊天记忆，请检查磁盘空间和数据目录权限。')
    }
  }
  start(account: string, id: string, firstKey: string, includeLater = false) {
    return this.access((db) => {
      // A group can continue talking while an earlier message waits for a reply.
      // Include intervening turns and any replies to earlier mentions.
      const row = includeLater
        ? db
            .prepare(
              `
        SELECT m.seq + 1 AS seq, s.through_seq, s.body FROM messages m
        LEFT JOIN summaries s ON s.owner = m.owner AND s.peer = m.peer
        WHERE m.owner = ? AND m.peer = ? ORDER BY m.seq DESC LIMIT 1
      `,
            )
            .get(account, digest(id))
        : db
            .prepare(
              `
        SELECT m.seq, s.through_seq, s.body FROM messages m
        LEFT JOIN summaries s ON s.owner = m.owner AND s.peer = m.peer AND s.through_seq < m.seq
        WHERE m.owner = ? AND m.peer = ? AND m.message = ?
      `,
            )
            .get(account, digest(id), firstKey)
      if (!row) throw new Error('Missing incoming message')
      const summary = typeof row.body === 'string' && !sensitive(row.body) ? row.body : undefined
      return { before: Number(row.seq), through: summary ? Number(row.through_seq) : 0, summary }
    })
  }
  // Read at most one model input at a time, even after a long absence or a switch to a smaller model.
  range(account: string, id: string, after: number, before: number, budget: number) {
    return this.access((db) => {
      const lines: { seq: number; line: Line; cost: number }[] = []
      let tokens = 0
      const rows = db
        .prepare(
          `
        SELECT seq, who, body FROM messages
        WHERE owner = ? AND peer = ? AND seq > ? AND seq < ? ORDER BY seq
      `,
        )
        .iterate(account, digest(id), after, before)
      for (const { seq, who, body } of rows) {
        if (
          who !== '好友' &&
          who !== '我' &&
          who !== '刷流' &&
          who !== '本账号手动发送' &&
          !(typeof who === 'string' && who.startsWith('群友'))
        )
          continue
        if (typeof body !== 'string' || sensitive(body)) continue
        const line: Line = { who: who as Line['who'], text: body }
        const cost = estimateTokens(JSON.stringify(line)) + 1
        if (tokens + cost > budget) return { lines, tokens, more: true }
        lines.push({ seq: Number(seq), line, cost })
        tokens += cost
      }
      return { lines, tokens, more: false }
    })
  }
  context(account: string, id: string, budget: number) {
    return this.access((db) => {
      const summary = db
        .prepare('SELECT through_seq, body FROM summaries WHERE owner = ? AND peer = ?')
        .get(account, digest(id)) as { through_seq?: number; body?: string } | undefined
      const through = summary && typeof summary.body === 'string' && !sensitive(summary.body) ? Number(summary.through_seq) : 0
      const chunk = this.range(account, id, through, Number.MAX_SAFE_INTEGER, budget)
      return {
        summary: through ? summary?.body : undefined,
        through,
        ...chunk,
      }
    })
  }
  saveSummary(account: string, id: string, through: number, summary: string) {
    this.access((db) => {
      db.prepare(
        `
        INSERT INTO summaries(owner, peer, through_seq, body) VALUES (?, ?, ?, ?)
        ON CONFLICT(owner, peer) DO UPDATE SET through_seq = excluded.through_seq, body = excluded.body
        WHERE excluded.through_seq > summaries.through_seq
      `,
      ).run(account, digest(id), through, summary)
    })
  }
  append(account: string, id: string, lines: MemoryLine[]) {
    if (!lines.length) return
    this.access((db) => {
      const peer = digest(id)
      // The message key already includes both IDs. Re-reading after a crash is idempotent.
      const insert = db.prepare(
        'INSERT INTO messages(owner, peer, message, who, body) VALUES (?, ?, ?, ?, ?) ON CONFLICT(message) DO NOTHING',
      )
      db.exec('BEGIN')
      try {
        for (const line of lines) insert.run(account, peer, line.key, line.who, line.text)
        db.exec('COMMIT')
      } catch (e) {
        db.exec('ROLLBACK')
        throw e
      }
    })
  }
  // A delayed transcription may fill only its original, unsummarized placeholder.
  // Never append a new line after a clear or rewrite a prior transcription on retry.
  transcribe(account: string, id: string, key: string, text: string) {
    if (!text || text.length > 1500 || sensitive(text)) return
    this.fillMedia(account, id, key, '【语音】', '【语音转文字，可能有误】' + text)
  }
  describeVisual(account: string, id: string, key: string, { kind, label, sources, summary }: MediaRecord) {
    const description = summary && summary.length <= 100 && !sensitive(summary) ? summary : ''
    this.fillMedia(
      account,
      id,
      key,
      '【' + mediaLabels[kind] + '】',
      '【' + label + '，当时模型输入为' + sources + (description ? '，摘要可能有误' : '') + '】' + description,
    )
  }
  private fillMedia(account: string, id: string, key: string, placeholder: string, content: string) {
    this.access((db) => {
      db.prepare(
        `
        UPDATE messages SET body = ?
        WHERE owner = ? AND peer = ? AND message = ? AND (who = '好友' OR who LIKE '群友%') AND body = ?
          AND NOT EXISTS (
            SELECT 1 FROM summaries s WHERE s.owner = messages.owner AND s.peer = messages.peer
              AND s.through_seq >= messages.seq
          )
      `,
      ).run(content, account, digest(id), key, placeholder)
    })
  }
  clear(account: string, id?: string) {
    this.access((db) => {
      const where = id ? 'owner = ? AND peer = ?' : 'owner = ?'
      const params = id ? [account, digest(id)] : [account]
      db.exec('BEGIN')
      try {
        db.prepare('DELETE FROM summaries WHERE ' + where).run(...params)
        db.prepare('DELETE FROM messages WHERE ' + where).run(...params)
        db.exec('COMMIT')
      } catch (e) {
        db.exec('ROLLBACK')
        throw e
      }
    })
  }
  close() {
    this.db?.close()
    this.db = undefined
  }
}
