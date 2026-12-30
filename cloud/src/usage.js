// Limits left, which models do the work, and every AI call.
import { PROVIDERS, today } from "./llm.js";
import { esc } from "./html.js";

const num = (n) => Math.round(n).toLocaleString("en-US");
const when = (ts) => new Date(ts).toISOString().slice(5, 16).replace("T", " ");

/** A limit as a bar: how much is used and what is left. */
function meter(label, used, max, note = "") {
  const pct = Math.min(100, Math.round((used / max) * 100));
  return `<div class="meter${pct >= 90 ? " full" : ""}"><p><b>${esc(label)}</b><span>${num(Math.max(0, max - used))} left of ${num(max)}</span></p>` +
    `<i><i style="width:${pct}%"></i></i>${note ? `<small>${esc(note)}</small>` : ""}</div>`;
}

const table = (heads, rows) => (rows.length
  ? `<table><tr>${heads.map((h) => `<th>${h}`).join("")}</tr>${rows.map((r) => `<tr>${r.map((v, i) => `<td data-h="${heads[i]}">${esc(v)}`).join("")}</tr>`).join("")}</table>`
  : '<p class="empty">No AI calls yet.</p>');

export async function usageView(env, now = Date.now()) {
  const q = async (sql, ...a) => (await env.DB.prepare(sql).bind(...a).all()).results;
  const usage = await q("SELECT day,provider,tokens,calls FROM usage WHERE day>=?", new Date(now - 29 * 86400000).toISOString().slice(0, 10));
  const log = await q("SELECT ts,kind,provider,ms,tokens,ok,error FROM calls ORDER BY ts DESC LIMIT 40");
  const cooling = Object.fromEntries((await q("SELECT provider,until FROM cooldowns WHERE until>?", now)).map((r) => [r.provider, r.until]));
  const builds = (await q("SELECT COUNT(*) AS n FROM tasks WHERE kind='build' AND status IN ('building','done','awaiting_approval','failed') AND updated>=?", Date.parse(today())))[0].n;

  const setting = (p, what) => env[`${p.name.toUpperCase()}_${what}`];
  const model = (name) => {
    const p = PROVIDERS.find((x) => x.name === name);
    return p ? setting(p, "MODEL") || p.model : name;
  };
  const on = PROVIDERS.filter((p) => (p.key ? env[p.key] : env.AI));
  const todays = Object.fromEntries(usage.filter((r) => r.day === today() && r.provider !== "tavily").map((r) => [r.provider, r]));

  const total = {};
  for (const r of usage.filter((u) => u.provider !== "tavily")) {
    const t = (total[r.provider] ||= { tokens: 0, calls: 0 });
    t.tokens += r.tokens;
    t.calls += r.calls;
  }
  const ranked = Object.entries(total).sort((a, b) => b[1].tokens - a[1].tokens);
  const all = ranked.reduce((n, [, t]) => n + t.tokens, 0);

  const meters = on.map((p) => meter(p.name, todays[p.name]?.tokens || 0, Number(setting(p, "BUDGET")) || p.budget,
    `${model(p.name)}, tokens today${cooling[p.name] ? `. Resting until ${when(cooling[p.name])} after an error` : ""}`)).join("") +
    meter("AI calls today", Object.values(todays).reduce((n, r) => n + r.calls, 0), Number(env.MAX_AI_CALLS_PER_DAY) || 500) +
    meter("App builds today", builds, Number(env.MAX_BUILDS_PER_DAY) || 3) +
    (env.TAVILY_API_KEY ? meter("Web searches, last 30 days", usage.filter((r) => r.provider === "tavily").reduce((n, r) => n + r.calls, 0), 1000) : "");
  const locked = PROVIDERS.filter((p) => p.key && !env[p.key]);

  return `<section id="usage"><h2>Limits and usage</h2>
<div class="card"><p>${ranked.length ? `Most used model: <b>${esc(model(ranked[0][0]))}</b> (${esc(ranked[0][0])}), ${Math.round((ranked[0][1].tokens / (all || 1)) * 100)}% of ${num(all)} tokens in the last 30 days.` : "No model has been used yet."}</p>
<div class="meters">${meters}</div>
<p class="dim">These are this app's own daily caps, which reset at 00:00 UTC. A provider can stop you earlier on its own limits.${locked.length ? ` Add a free key to get more: ${locked.map((p) => `${p.key} (+${num(p.budget)} a day)`).join(", ")}.` : ""}</p></div>
<div class="card"><h3>By model, last 30 days</h3>${table(["Model", "Provider", "Calls", "Tokens"], ranked.map(([name, t]) => [model(name), name, num(t.calls), num(t.tokens)]))}</div>
<div class="card"><h3>By day</h3>${table(["Day", "Provider", "Calls", "Tokens"], usage.filter((r) => r.provider !== "tavily").sort((a, b) => b.day.localeCompare(a.day)).slice(0, 21).map((r) => [r.day, r.provider, num(r.calls), num(r.tokens)]))}</div>
<div class="card"><details><summary>Every AI call (latest ${log.length})</summary>${table(["Time (UTC)", "Job", "Model", "Tokens", "Seconds", "Result"],
    log.map((c) => [when(c.ts), c.kind, model(c.provider), num(c.tokens), (c.ms / 1000).toFixed(1), c.ok ? "ok" : c.error || "failed"]))}</details></div></section>`;
}
