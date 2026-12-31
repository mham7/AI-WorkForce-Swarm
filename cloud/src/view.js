// What is running, what is next, where each worker looked, and every step it took.
import { sourceNames } from "./sources.js";
import { withEvents } from "./log.js";
import { today } from "./llm.js";
import { esc, linked, anchor } from "./html.js";

// one agent per kind of work. `icon` is a 24x24 line drawing.
const WORKERS = [
  { id: "hunter", name: "Job hunter", role: "Finds jobs and gigs", kinds: ["jobs"], cmd: "jobs", run: "Hunt now",
    icon: "M10 3a7 7 0 1 0 0 14a7 7 0 1 0 0-14M15 15l6 6M10 7v6M7 10h6", looks: (env) => sourceNames(env).join(", ") },
  { id: "closer", name: "Client finder", role: "Finds who needs your help", kinds: ["leads"], cmd: "leads", run: "Find clients",
    icon: "M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18M12 8a4 4 0 1 0 0 8a4 4 0 1 0 0-8M12 12h.01",
    looks: (env) => "OpenStreetMap (Nominatim, Overpass), each business's website, Google News, " +
      `${env.PAGESPEED_KEY ? "Google PageSpeed, " : ""}Hacker News and Jobicy for hot leads` },
  { id: "analyst", name: "Researcher", role: "Finds what sells, then has it built", kinds: ["research", "scout"], cmd: "scout", run: "Research and build",
    icon: "M9 3h6M10 3v6l-5 9a2 2 0 0 0 2 3h10a2 2 0 0 0 2-3l-5-9V3M7 15h10", looks: () => "Hacker News, Y Combinator, TrustMRR and GitHub" },
  { id: "builder", name: "Builder", role: "Writes your apps", kinds: ["build", "deploy"],
    icon: "M8 8l-4 4l4 4M16 8l4 4l-4 4M13 6l-2 12", looks: () => "GitHub Actions" },
  { id: "desk", name: "Assistant", role: "Reads your messages", kinds: ["route"],
    icon: "M4 5h16v11H9l-5 4zM8 9h8M8 12h5", looks: () => "your messages" },
];
const nameOf = (kind) => WORKERS.find((w) => w.kinds.includes(kind))?.name || kind;
const idOf = (kind) => WORKERS.find((w) => w.kinds.includes(kind))?.id || "desk";
const glyph = (path) => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${path}"/></svg>`;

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

/** The agents as a stack of hardware units. A working one turns light and its lamps blink. */
function rack(states) {
  const W = 190, D = 96, H = 34, cos = 0.866, x = 172;
  const at = (dx, dy) => `${(x + dx).toFixed(1)},${dy.toFixed(1)}`;
  const units = WORKERS.map((w, i) => {
    const y = 160 + i * (H + 11), l = [-W * cos, -W * 0.5], r = [D * cos, -D * 0.5];
    return `<g class="unit ${states[i]}"><polygon class="top" points="${at(0, y)} ${at(l[0], y + l[1])} ${at(l[0] + r[0], y + l[1] + r[1])} ${at(r[0], y + r[1])}"/>` +
      `<polygon class="front" points="${at(0, y)} ${at(l[0], y + l[1])} ${at(l[0], y + l[1] + H)} ${at(0, y + H)}"/>` +
      `<polygon class="side" points="${at(0, y)} ${at(r[0], y + r[1])} ${at(r[0], y + r[1] + H)} ${at(0, y + H)}"/>` +
      `<g transform="matrix(${cos},0.5,0,1,${(x + l[0]).toFixed(1)},${(y + l[1]).toFixed(1)})"><text x="14" y="22">${w.name}</text>` +
      `<rect class="lamp" x="${W - 40}" y="11" width="7" height="12"/><rect class="lamp" x="${W - 28}" y="11" width="7" height="12"/><rect class="lamp" x="${W - 16}" y="11" width="7" height="12"/></g></g>`;
  });
  // drawn from the bottom up, so each unit sits on the one below
  return `<svg class="rack" viewBox="0 0 270 ${160 + WORKERS.length * (H + 11) + 10}" role="img" aria-label="${states.filter((s) => s === "busy").length} agents working">` +
    `<circle class="orbit" cx="135" cy="180" r="128"/><path class="arc" d="M135 308a128 128 0 0 0 128-128"/>${units.reverse().join("")}</svg>`;
}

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

  const [{ n: scanned }] = await q("SELECT COALESCE(SUM(CAST(text AS INTEGER)),0) AS n FROM events WHERE type='source' AND worker='jobs' AND ts>?", now - 86400000);

  const states = WORKERS.map((w) => (running.some((t) => w.kinds.includes(t.kind)) ? "busy"
    : next.some((t) => w.kinds.includes(t.kind)) ? "wait" : "idle"));
  const workers = (command) => `<div class="head"><h2>Agents</h2><p class="dim">${automatic} Times are UTC.</p></div><div class="grid">${WORKERS.map((w) => {
    const mine = (t) => w.kinds.includes(t.kind);
    const now_ = running.filter(mine), queued = next.filter(mine), approval = recent.filter((t) => mine(t) && t.status === "awaiting_approval");
    const last = recent.find((t) => mine(t) && ["done", "failed", "rejected", "stopped", "awaiting_approval"].includes(t.status));
    const [mode, badge] = now_.length ? ["busy", "Working"] : queued.length ? ["wait", "Queued"] : approval.length ? ["ask", "Needs your OK"] : ["idle", "Standing by"];
    const task = now_.map((t) => `<b>${esc(t.status === "building" ? "Waiting for GitHub to report back" : step(t)?.name || "Starting")}</b>` +
      `<span>#${t.id} ${esc(about(t))}, since ${clock(t.updated)}</span>`).join("") ||
      (queued.length ? `<b>${queued.length} task${queued.length > 1 ? "s" : ""} in line</b><span>Next ${when(queued[0])}</span>`
        : approval.length ? `<b>Waiting for your decision</b><span>Task #${approval[0].id}, under Activity</span>`
          : last ? `<b>Last run ${esc(last.status.replace("_", " "))}</b><span>#${last.id} ${esc(about(last))}, ${ago(last.updated, now)}</span>`
            : "<b>Nothing run yet</b><span>Ready for a task</span>");
    const tail = events.filter((e) => w.kinds.includes(e.worker)).slice(-3)
      .map((e) => `<li><time>${clock(e.ts)}</time> ${esc(e.name)}${e.text ? `: ${esc(e.text.slice(0, 70))}` : ""}</li>`).join("");
    const looked = places.filter((p) => w.kinds.includes(p.worker)).reduce((n, p) => n + p.times, 0);
    return `<article class="agent ${w.id} ${mode}"><header><i>${glyph(w.icon)}</i><div><h3>${w.name}</h3><span>${w.role}</span></div><em>${badge}</em></header>` +
      `<p class="now">${task}</p><ul class="term">${tail || "<li>no activity yet</li>"}</ul>` +
      `<footer><details><summary>${looked} lookups today</summary><p>${esc(w.looks(env))}</p></details>${w.cmd ? command(w.cmd, w.run) : ""}</footer></article>`;
  }).join("")}</div>`;

  const feed = `<div class="console"><h2>Live console</h2><ol>${events.slice(-40).reverse().map((e) =>
    `<li class="${idOf(e.worker)}${e.ok ? "" : " err"}"><time>${clock(e.ts)}</time><b>${nameOf(e.worker)}</b><span>${anchor(e.url, e.name)}${e.text ? ` ${linked(e.text)}` : ""}</span></li>`).join("") ||
    "<li><span>Waiting for the first task.</span></li>"}</ol></div>`;

  const stoppable = [...running, ...next];
  const queue = (command) => `<h2>Running and waiting</h2><div class="card">${stoppable.length ? `<ol>${stoppable.slice(0, 12).map((t) =>
    `<li><b>${nameOf(t.kind)}</b> #${t.id} ${esc(about(t))} <span class="dim">${running.includes(t) ? "running now" : when(t)}</span>${command(`stop ${t.id}`, "Stop")}</li>`).join("")}</ol>` +
    (stoppable.length > 12 ? `<p class="dim">and ${stoppable.length - 12} more</p>` : "") : "Nothing is waiting."}</div>`;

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
    workers, queue, activity, feed, scanned,
    rack: rack(states), working: running.length, queued: next.length,
    places: `<h2>Where they looked, last 24 hours</h2><div class="card">${table}</div>`,
    busy: running.length > 0 || (!paused && next.some((t) => !t.held)),
  };
}
