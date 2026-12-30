// What each worker did, step by step, for the control page. Never keys, prompts or contact details.
import { redact } from "./guard.js";

// Also in schema.sql. Created here too, so nobody has to paste SQL after an update.
const TABLE = [
  "CREATE TABLE IF NOT EXISTS events(id INTEGER PRIMARY KEY AUTOINCREMENT, ts INTEGER NOT NULL, task INTEGER NOT NULL, " +
    "worker TEXT NOT NULL, type TEXT NOT NULL, name TEXT NOT NULL, text TEXT NOT NULL, url TEXT NOT NULL, ok INTEGER NOT NULL)",
  "CREATE INDEX IF NOT EXISTS events_task ON events(task)",
  "CREATE INDEX IF NOT EXISTS events_ts ON events(ts)",
];

/** Runs `fn`, creating the events table first if it is not there yet. */
export async function withEvents(env, fn) {
  try {
    return await fn();
  } catch (e) {
    if (!/no such table: events/i.test(e.message)) throw e;
    for (const sql of TABLE) await env.DB.prepare(sql).run();
    return fn();
  }
}

const clean = (s, max) => redact(s).slice(0, max);
const link = (u) => String(u || "").replace(/([?&]key=)[^&]*/gi, "$1hidden").slice(0, 600);

/** Lines are collected and written together, to stay inside the free plan's query limit. */
export function logger(env, task, worker) {
  let rows = [];
  const add = (type, name, text = "", url = "", ok = true) => {
    rows.push({ ts: Date.now(), task, worker, type, name: clean(name, 160), text: clean(text, 300), url: link(url), ok: ok ? 1 : 0 });
  };
  const flush = async () => {
    if (!rows.length) return;
    const batch = JSON.stringify(rows);
    rows = [];
    const cols = ["ts", "task", "worker", "type", "name", "text", "url", "ok"];
    try {
      await withEvents(env, () => env.DB.prepare(`INSERT INTO events(${cols}) SELECT ${cols.map((c) => `value->>'${c}'`)} FROM json_each(?)`)
        .bind(batch).run());
    } catch (e) {
      console.log(JSON.stringify({ event: "log_failed", error: e.message })); // the work matters more than its diary
    }
  };
  return {
    /** Written at once, so the page can show where a running task is. */
    step: async (text) => { add("step", text); await flush(); },
    source: (name, url, ok, text) => add("source", name, text, url, ok),
    ai: (name, ok, text) => add("ai", name, text, "", ok),
    found: (name, text, url) => add("found", name, text, url),
    note: (name, ok = true) => add("note", name, "", "", ok),
    order: (said, reply) => add("order", said, reply),
    flush,
  };
}
