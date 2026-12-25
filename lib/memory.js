import { closeSync, mkdirSync, openSync } from "node:fs";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { estimateTokens, sensitive } from "./model.js";
import { mediaLabels } from "./media.js";
import { dataRoot, digest, Notice } from "./state.js";
class ChatMemory {
  constructor(file) {
    this.file = file;
  }
  file;
  db;
  static local(profile) {
    return new ChatMemory(join(dataRoot(), "memory", profile + ".sqlite"));
  }
  access(work) {
    try {
      if (!this.db) {
        if (this.file !== ":memory:") {
          mkdirSync(dirname(this.file), { recursive: true, mode: 448 });
          closeSync(openSync(this.file, "a", 384));
        }
        const db = new DatabaseSync(this.file);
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
          `);
          this.db = db;
        } catch (e) {
          db.close();
          throw e;
        }
      }
      return work(this.db);
    } catch {
      throw new Notice("\u65E0\u6CD5\u8BFB\u5199\u672C\u673A\u804A\u5929\u8BB0\u5FC6\uFF0C\u8BF7\u68C0\u67E5\u78C1\u76D8\u7A7A\u95F4\u548C\u6570\u636E\u76EE\u5F55\u6743\u9650\u3002");
    }
  }
  start(account, id, firstKey, includeLater = false) {
    return this.access((db) => {
      const row = includeLater ? db.prepare(
        `
        SELECT m.seq + 1 AS seq, s.through_seq, s.body FROM messages m
        LEFT JOIN summaries s ON s.owner = m.owner AND s.peer = m.peer
        WHERE m.owner = ? AND m.peer = ? ORDER BY m.seq DESC LIMIT 1
      `
      ).get(account, digest(id)) : db.prepare(
        `
        SELECT m.seq, s.through_seq, s.body FROM messages m
        LEFT JOIN summaries s ON s.owner = m.owner AND s.peer = m.peer AND s.through_seq < m.seq
        WHERE m.owner = ? AND m.peer = ? AND m.message = ?
      `
      ).get(account, digest(id), firstKey);
      if (!row) throw new Error("Missing incoming message");
      const summary = typeof row.body === "string" && !sensitive(row.body) ? row.body : void 0;
      return { before: Number(row.seq), through: summary ? Number(row.through_seq) : 0, summary };
    });
  }
  // Read at most one model input at a time, even after a long absence or a switch to a smaller model.
  range(account, id, after, before, budget) {
    return this.access((db) => {
      const lines = [];
      let tokens = 0;
      const rows = db.prepare(
        `
        SELECT seq, who, body FROM messages
        WHERE owner = ? AND peer = ? AND seq > ? AND seq < ? ORDER BY seq
      `
      ).iterate(account, digest(id), after, before);
      for (const { seq, who, body } of rows) {
        if (who !== "\u597D\u53CB" && who !== "\u6211" && who !== "\u5237\u6D41" && who !== "\u672C\u8D26\u53F7\u624B\u52A8\u53D1\u9001" && !(typeof who === "string" && who.startsWith("\u7FA4\u53CB")))
          continue;
        if (typeof body !== "string" || sensitive(body)) continue;
        const line = { who, text: body };
        const cost = estimateTokens(JSON.stringify(line)) + 1;
        if (tokens + cost > budget) return { lines, tokens, more: true };
        lines.push({ seq: Number(seq), line, cost });
        tokens += cost;
      }
      return { lines, tokens, more: false };
    });
  }
  context(account, id, budget) {
    return this.access((db) => {
      const summary = db.prepare("SELECT through_seq, body FROM summaries WHERE owner = ? AND peer = ?").get(account, digest(id));
      const through = summary && typeof summary.body === "string" && !sensitive(summary.body) ? Number(summary.through_seq) : 0;
      const chunk = this.range(account, id, through, Number.MAX_SAFE_INTEGER, budget);
      return {
        summary: through ? summary?.body : void 0,
        through,
        ...chunk
      };
    });
  }
  saveSummary(account, id, through, summary) {
    this.access((db) => {
      db.prepare(
        `
        INSERT INTO summaries(owner, peer, through_seq, body) VALUES (?, ?, ?, ?)
        ON CONFLICT(owner, peer) DO UPDATE SET through_seq = excluded.through_seq, body = excluded.body
        WHERE excluded.through_seq > summaries.through_seq
      `
      ).run(account, digest(id), through, summary);
    });
  }
  append(account, id, lines) {
    if (!lines.length) return;
    this.access((db) => {
      const peer = digest(id);
      const insert = db.prepare(
        "INSERT INTO messages(owner, peer, message, who, body) VALUES (?, ?, ?, ?, ?) ON CONFLICT(message) DO NOTHING"
      );
      db.exec("BEGIN");
      try {
        for (const line of lines) insert.run(account, peer, line.key, line.who, line.text);
        db.exec("COMMIT");
      } catch (e) {
        db.exec("ROLLBACK");
        throw e;
      }
    });
  }
  // A delayed transcription may fill only its original, unsummarized placeholder.
  // Never append a new line after a clear or rewrite a prior transcription on retry.
  transcribe(account, id, key, text) {
    if (!text || text.length > 1500 || sensitive(text)) return;
    this.fillMedia(account, id, key, "\u3010\u8BED\u97F3\u3011", "\u3010\u8BED\u97F3\u8F6C\u6587\u5B57\uFF0C\u53EF\u80FD\u6709\u8BEF\u3011" + text);
  }
  describeVisual(account, id, key, { kind, label, sources, summary }) {
    const description = summary && summary.length <= 100 && !sensitive(summary) ? summary : "";
    this.fillMedia(
      account,
      id,
      key,
      "\u3010" + mediaLabels[kind] + "\u3011",
      "\u3010" + label + "\uFF0C\u5F53\u65F6\u6A21\u578B\u8F93\u5165\u4E3A" + sources + (description ? "\uFF0C\u6458\u8981\u53EF\u80FD\u6709\u8BEF" : "") + "\u3011" + description
    );
  }
  fillMedia(account, id, key, placeholder, content) {
    this.access((db) => {
      db.prepare(
        `
        UPDATE messages SET body = ?
        WHERE owner = ? AND peer = ? AND message = ? AND (who = '\u597D\u53CB' OR who LIKE '\u7FA4\u53CB%') AND body = ?
          AND NOT EXISTS (
            SELECT 1 FROM summaries s WHERE s.owner = messages.owner AND s.peer = messages.peer
              AND s.through_seq >= messages.seq
          )
      `
      ).run(content, account, digest(id), key, placeholder);
    });
  }
  clear(account, id) {
    this.access((db) => {
      const where = id ? "owner = ? AND peer = ?" : "owner = ?";
      const params = id ? [account, digest(id)] : [account];
      db.exec("BEGIN");
      try {
        db.prepare("DELETE FROM summaries WHERE " + where).run(...params);
        db.prepare("DELETE FROM messages WHERE " + where).run(...params);
        db.exec("COMMIT");
      } catch (e) {
        db.exec("ROLLBACK");
        throw e;
      }
    });
  }
  close() {
    this.db?.close();
    this.db = void 0;
  }
}
export {
  ChatMemory
};
