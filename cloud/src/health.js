// What is working and what is not, over the last 24 hours.
import { withEvents } from "./log.js";

export async function healthData(env) {
  const since = Date.now() - 86400000;
  const all = async (sql, ...a) => (await env.DB.prepare(sql).bind(...a).all()).results;
  return {
    providers: await all("SELECT provider, COUNT(*) AS calls, SUM(1-ok) AS failed, CAST(AVG(ms) AS INTEGER) AS avg_ms, " +
      "SUM(tokens) AS tokens FROM calls WHERE ts>? GROUP BY provider", since),
    tasks: await all("SELECT status, COUNT(*) AS n FROM tasks WHERE updated>? GROUP BY status", since),
    errors: await all("SELECT provider, kind, error FROM calls WHERE ok=0 AND ts>? ORDER BY ts DESC LIMIT 5", since),
    paused: Boolean((await env.DB.prepare("SELECT value FROM state WHERE key='paused'").first())?.value),
  };
}

export async function healthText(env) {
  const h = await healthData(env);
  const lines = (rows, f) => rows.map(f).join("\n") || "none";
  return `${h.paused ? "PAUSED\n\n" : ""}AI, last 24h:\n` +
    lines(h.providers, (p) => `${p.provider}: ${p.calls} calls, ${p.failed} failed, ${p.avg_ms} ms avg, ${p.tokens} tokens`) +
    `\n\nTasks:\n${lines(h.tasks, (t) => `${t.status}: ${t.n}`)}` +
    `\n\nRecent errors:\n${lines(h.errors, (e) => `${e.provider} (${e.kind}): ${e.error}`)}`;
}

/** Runs once a day so the free database stays small. */
export async function cleanup(env, now = Date.now()) {
  const day = 86400000;
  await env.DB.prepare("DELETE FROM state WHERE key LIKE 'fail:%'").run();
  await env.DB.prepare("DELETE FROM calls WHERE ts<?").bind(now - 14 * day).run();
  await withEvents(env, () => env.DB.prepare("DELETE FROM events WHERE ts<?").bind(now - 7 * day).run());
  await env.DB.prepare("DELETE FROM tasks WHERE updated<? AND status IN ('done','failed','rejected')").bind(now - 90 * day).run();
  await env.DB.prepare("DELETE FROM state WHERE key LIKE 'update:%' AND CAST(value AS INTEGER)<?").bind(now - 2 * day).run();
}
