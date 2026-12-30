// What is running, what is next, where each worker looked, and every step it took.
import { sourceNames } from "./sources.js";
import { withEvents } from "./log.js";
import { today } from "./llm.js";
import { esc, linked, anchor } from "./html.js";

const WORKERS = [
  { name: "💼 Job hunter", kinds: ["jobs"], looks: (env) => sourceNames(env).join(", ") },
  { name: "🎯 Client finder", kinds: ["leads"], looks: (env) => "OpenStreetMap (Nominatim, Overpass), each business's website, Google News, " +
    `${env.PAGESPEED_KEY ? "Google PageSpeed, " : ""}Hacker News and Jobicy for hot leads` },
  { name: "🔎 Researcher", kinds: ["research"], looks: () => "Hacker News and GitHub search" },
  { name: "🛠 Builder", kinds: ["build", "deploy"], looks: () => "GitHub Actions" },
  { name: "💬 Assistant", kinds: ["route"], looks: () => "your messages" },
];
const nameOf = (kind) => WORKERS.find((w) => w.kinds.includes(kind))?.name || kind;

const clock = (ts) => new Date(ts).toISOString().slice(11, 16);
export function ago(ts, now) {
  const min = Math.round((now - ts) / 60000);
  if (min < 1) return "just now";
  if (min < 60) return `${min} min ago`;
  return min < 2880 ? `${Math.round(min / 60)} h ago` : `${Math.round(min / 1440)} days ago`;
}
const wait = (min) => (min < 60 ? `about ${min} min` : `about ${Math.round(min / 60)} h`);

/** What a task was asked to do, in a few words. */
export function about(t) {
  let i = {};
  try {
    i = JSON.parse(t.input);
  } catch {
    return "";
  }
  const text = t.kind === "jobs" ? `${i.source}${i.filter ? `, only "${i.filter}"` : ""}`
    : t.kind === "leads" ? (i.category ? `${i.category} in ${i.city}` : i.focus === "hot" ? "hot leads" : `${i.focus || "any"} businesses`)
      : String(i.idea || i.text || (i.build_id ? `app from task ${i.build_id}` : ""));
  return text.length > 80 ? `${text.slice(0, 80)}…` : text;
}

/** Queued tasks in the order they will run. The timer starts one a minute. */
export function upcoming(tasks, now) {
  const waiting = tasks.filter((t) => t.status === "queued" || (t.status === "running" && t.lease_until < now))
    .sort((a, b) => a.priority - b.priority || a.id - b.id);
  let slot = 0;
  return [...waiting.filter((t) => t.run_after <= now).map((t) => ({ ...t, minutes: ++slot })),
    ...waiting.filter((t) => t.run_after > now).sort((a, b) => a.run_after - b.run_after)
      .map((t) => ({ ...t, minutes: Math.ceil((t.run_after - now) / 60000), held: true }))];
}

const MARK = { source: (e) => (e.ok ? "✓" : "✗"), ai: () => "🤖", found: () => "★", note: (e) => (e.ok ? "•" : "⚠") };
const line = (e) => {
  const name = anchor(e.url, e.type === "ai" ? `AI: ${e.name}` : e.name);
  const mark = MARK[e.type] ? `<span class="${e.ok ? "ok" : "bad"}">${MARK[e.type](e)}</span> ` : "";
  return `<li class="${esc(e.type)}"><time>${clock(e.ts)}</time>${mark}${name}${e.text ? ` — ${linked(e.text)}` : ""}</li>`;
};

export async function statusView(env, paused, now = Date.now()) {
  const q = async (sql, ...a) => (await env.DB.prepare(sql).bind(...a).all()).results;
  const cols = "id,kind,status,input,priority,run_after,lease_until,created,updated";
  const recent = await q(`SELECT ${cols},substr(result,1,6000) AS result FROM tasks ORDER BY id DESC LIMIT 25`);
  const active = await q(`SELECT ${cols} FROM tasks WHERE status IN ('queued','running','building') ORDER BY priority,id LIMIT 60`);
  const ids = JSON.stringify([...new Set([...recent, ...active].map((t) => t.id))]);
  const events = (await withEvents(env, () => q("SELECT * FROM events WHERE task IN (SELECT value FROM json_each(?)) ORDER BY id DESC LIMIT 400", ids))).reverse();
  const places = await q("SELECT worker,name,COUNT(*) AS times,SUM(1-ok) AS failed,MAX(ts) AS ts,url,text FROM events " +
    "WHERE type='source' AND ts>? GROUP BY worker,name ORDER BY ts DESC LIMIT 40", now - 86400000);
  const daily = (await q("SELECT value FROM state WHERE key='daily'"))[0]?.value;

  const of = {};
  for (const e of events) (of[e.task] ||= []).push(e);
  const step = (t) => of[t.id]?.findLast((e) => e.type === "step");
  const running = active.filter((t) => t.status === "building" || (t.status === "running" && t.lease_until >= now));
  const next = upcoming(active, now);
  const when = (t) => (paused ? "when you resume" : `${t.held ? "in" : "starts in"} ${wait(t.minutes)}`);

  const hour = Number(env.DAILY_HOUR_UTC ?? 4);
  const automatic = paused ? "Automatic searches are paused."
    : daily === today() ? `Next automatic search: tomorrow ${hour}:00 UTC.`
      : new Date(now).getUTCHours() >= hour ? "Today's automatic search starts within a minute."
        : `Next automatic search: today ${hour}:00 UTC.`;

  const workers = `<h2>Your team right now</h2><p class="dim">${automatic} Times are UTC.</p><div class="grid">${WORKERS.map((w) => {
    const mine = (t) => w.kinds.includes(t.kind);
    const now_ = running.filter(mine), queued = next.filter(mine), approval = recent.filter((t) => mine(t) && t.status === "awaiting_approval");
    const last = recent.find((t) => mine(t) && ["done", "failed", "rejected", "awaiting_approval"].includes(t.status));
    const state = now_.map((t) => `<p><span class="pill running">● Working</span> <b>#${t.id}</b> ${esc(about(t))}<br>` +
      `${esc(t.status === "building" ? "Waiting for GitHub to report back" : step(t)?.name || "Starting")}` +
      `<br><span class="dim">since ${clock(t.updated)}, ${ago(t.updated, now)}</span></p>`).join("") ||
      (queued.length ? `<p><span class="pill queued">Queued</span> ${queued.length} waiting, next ${when(queued[0])}</p>`
        : approval.length ? `<p><span class="pill awaiting_approval">Needs your OK</span> #${approval[0].id}</p>`
          : '<p><span class="pill">Idle</span></p>');
    return `<div class="card worker${now_.length ? " busy" : ""}"><h3>${w.name}</h3>${state}` +
      `${last ? `<p class="dim">Last: #${last.id} ${esc(about(last))} — <span class="${esc(last.status)}">${esc(last.status.replace("_", " "))}</span>, ${ago(last.updated, now)}</p>` : ""}` +
      `<p class="dim">Looks at: ${esc(w.looks(env))}</p></div>`;
  }).join("")}</div>`;

  const queue = `<h2>Up next</h2><div class="card">${next.length ? `<ol>${next.slice(0, 12).map((t) =>
    `<li><b>${nameOf(t.kind)}</b> #${t.id} ${esc(about(t))} <span class="dim">— ${when(t)}</span></li>`).join("")}</ol>` +
    (next.length > 12 ? `<p class="dim">and ${next.length - 12} more</p>` : "") : "Nothing is waiting."}</div>`;

  const table = places.length ? `<table><tr><th>Worker<th>Where<th>Times<th>Failed<th>Last<th>Latest result</tr>${places.map((p) =>
    `<tr><td data-h="Worker">${nameOf(p.worker)}<td data-h="Where">${anchor(p.url, p.name)}<td data-h="Times">${p.times}` +
    `<td data-h="Failed"><span class="${p.failed ? "bad" : "ok"}">${p.failed}</span><td data-h="Last">${ago(p.ts, now)}<td data-h="Latest result">${linked(p.text)}</tr>`).join("")}</table>`
    : "Nothing looked up in the last 24 hours.";

  const latest = recent.filter((t) => of[t.id]).slice(0, 2);
  const activity = (buttons) => recent.map((t) => {
    const log = of[t.id] || [];
    const open = latest.includes(t) || t.status === "running" || t.status === "awaiting_approval";
    return `<div class="card"><details${open ? " open" : ""}><summary>#${t.id} <b>${nameOf(t.kind)}</b> ${esc(about(t))} ` +
      `<span class="pill ${esc(t.status)}">${esc(t.status.replace("_", " "))}</span> <span class="dim">${ago(t.updated, now)}</span></summary>` +
      `${log.length ? `<ol class="log">${log.map(line).join("")}</ol>` : ""}<pre>${linked(t.result || (log.length ? "" : "Not started yet."))}</pre></details>${buttons(t)}</div>`;
  }).join("") || '<div class="card">Nothing yet. Press Run all.</div>';

  return {
    workers, queue, activity,
    places: `<h2>Where they looked, last 24 hours</h2><div class="card">${table}</div>`,
    busy: running.length > 0 || (!paused && next.some((t) => !t.held)),
  };
}
