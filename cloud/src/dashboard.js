// The control page. Log in with DASHBOARD_PASSWORD (or a one-time link, if email or Telegram is set up).
import { healthData } from "./health.js";
import { statusView, ago } from "./view.js";
import { LOGO, NOVO } from "./brand.js";
import { logger, withEvents } from "./log.js";
import { usageView } from "./usage.js";
import { CATEGORIES, category } from "./filters.js";
import { esc, linked, anchor } from "./html.js";

const headers = {
  "content-type": "text/html; charset=utf-8",
  "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",
  "referrer-policy": "no-referrer",
  "cache-control": "no-store",
  "x-content-type-options": "nosniff",
};
const WEEK = 7 * 86400000;

export const hash = async (s) =>
  [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)))]
    .map((b) => b.toString(16).padStart(2, "0")).join("");

const random = () => [...crypto.getRandomValues(new Uint8Array(32))].map((b) => b.toString(16).padStart(2, "0")).join("");

async function issue(env, kind, ms) {
  const token = random();
  await env.DB.prepare("INSERT INTO logins VALUES(?,?,?)").bind(await hash(token), kind, Date.now() + ms).run();
  return token;
}

export async function loginLink(env) {
  if (!env.PUBLIC_URL) return "Set PUBLIC_URL first (see README).";
  return `One-time link, valid 5 minutes:\n${env.PUBLIC_URL.replace(/\/$/, "")}/login?t=${await issue(env, "link", 300000)}`;
}

import { CSS } from "./style.js";

const page = (body, status = 200, refresh = false) => new Response(
  `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
${refresh ? '<meta http-equiv="refresh" content="30">' : ""}<title>Hammad's AI Workforce</title><style>${CSS}</style>${body}`,
  { status, headers });

const loginPage = (note = "", status = 401) => page(`<main class="gate"><h1>Hammad's AI Workforce</h1><div class="card">
<form method="post" action="/login"><label>Password<input type="password" name="password" autocomplete="current-password" required autofocus></label>
<button class="go">Log in</button></form><p>${note}</p></div></main>`, status);

const table = (title, rows) => `<h2>${title}</h2><div class="card">` + (rows.length
  ? `<table><tr>${Object.keys(rows[0]).map((k) => `<th>${esc(k)}`).join("")}</tr>${rows.map((r) =>
    `<tr>${Object.entries(r).map(([k, v]) => `<td data-h="${esc(k)}">${linked(v)}`).join("")}</tr>`).join("")}</table>`
  : "Nothing yet.") + "</div>";

const DAY = 86400000;
const PROJECT = "%(client project)%";
const date = (ts) => (ts ? new Date(ts).toISOString().slice(0, 10) : "");

/** Jobs and client projects, best first, with category filters that need no script. */
const listing = (id, rows, empty) => {
  if (!rows.length) return `<p class="empty">${empty}</p>`;
  const tagged = rows.map((r) => ({ ...r, k: category(r.title) }));
  const kinds = [["all", "All"], ...CATEGORIES, ["other", "Other"]];
  const chips = kinds.map(([k, label]) => {
    const n = k === "all" ? tagged.length : tagged.filter((r) => r.k === k).length;
    return n ? `<input type="radio" class="f f-${k}" name="${id}" id="${id}-${k}"${k === "all" ? " checked" : ""}><label for="${id}-${k}">${label} <b>${n}</b></label>` : "";
  }).join("");
  return `<div class="filtered">${chips}<ul class="list">${tagged.map((r) =>
    `<li class="k-${r.k}"><span class="score${r.score === null ? " new" : r.score >= 60 ? " good" : ""}">${r.score ?? "New"}</span><div><b>${anchor(r.url, r.title)}</b>` +
    `<span>${esc([r.company.replace(" (client project)", ""), r.location, r.salary || "pay not stated", date(r.posted)].filter(Boolean).join(" | "))}</span>` +
    `${r.why ? `<span>${esc(r.why)}</span>` : ""}${r.message && r.score >= 60 ? `<details><summary>Draft message</summary><p>${linked(r.message)}</p></details>` : ""}</div></li>`).join("")}</ul></div>`;
};

async function startSession(env) {
  const session = await issue(env, "session", WEEK);
  return new Response(null, { status: 303, headers: {
    location: "/", "set-cookie": `s=${session}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${WEEK / 1000}` } });
}

async function login(request, env) {
  const form = await request.formData();
  const link = form.get("t");
  if (link) {
    const ok = await env.DB.prepare("DELETE FROM logins WHERE hash=? AND kind='link' AND expires>? RETURNING 1 AS ok")
      .bind(await hash(String(link)), Date.now()).first();
    return ok ? startSession(env) : loginPage("That link has expired or was already used.", 403);
  }
  if (!env.DASHBOARD_PASSWORD) return loginPage("Add a secret called DASHBOARD_PASSWORD to the Worker first.", 403);
  // 10 wrong tries per address per hour
  const key = `fail:${request.headers.get("cf-connecting-ip") || "?"}:${Math.floor(Date.now() / 3600000)}`;
  const fails = await env.DB.prepare("SELECT value FROM state WHERE key=?").bind(key).first();
  if (Number(fails?.value) >= 10) return loginPage("Too many wrong tries. Wait an hour.", 429);
  if ((await hash(String(form.get("password") || "").trim())) !== (await hash(env.DASHBOARD_PASSWORD.trim()))) {
    await env.DB.prepare("INSERT INTO state VALUES(?,'1') ON CONFLICT(key) DO UPDATE SET value=value+1").bind(key).run();
    return loginPage("Wrong password.", 403);
  }
  return startSession(env);
}

export async function dashboard(request, env, run) {
  const url = new URL(request.url);
  if (url.pathname === "/login" && request.method === "POST") return login(request, env);
  if (url.pathname === "/login" && url.searchParams.get("t"))
    return page(`<form method="post"><input type="hidden" name="t" value="${esc(url.searchParams.get("t"))}"><button class="go">Log in</button></form>`);
  const s = (request.headers.get("cookie") || "").match(/(?:^|; )s=([0-9a-f]{64})/)?.[1];
  const ok = s && await env.DB.prepare("SELECT 1 AS ok FROM logins WHERE hash=? AND kind='session' AND expires>?")
    .bind(await hash(s), Date.now()).first();
  if (!ok) return loginPage();

  // apps you build share your workers.dev site, so a form must also prove it came from this page
  const csrf = await hash(`form:${s}`);
  let answer = "", said = "";
  if (url.pathname === "/" && request.method === "POST") {
    const form = await request.formData();
    if (form.get("c") !== csrf) return page("<p>Reload the page and try again.</p>", 403);
    said = String(form.get("cmd") || form.get("text") || "").trim();
    if (said) {
      answer = await run(said);
      const log = logger(env, 0, "novo");
      log.order(said, answer);
      await log.flush();
    }
  }
  const q = async (sql) => (await env.DB.prepare(sql).all()).results;
  const h = await healthData(env);
  const view = await statusView(env, h.paused);
  const { busy } = view;
  const hidden = `<input type="hidden" name="c" value="${csrf}">`;
  const button = (cmd, label, cls = "") => `<button name="cmd" value="${esc(cmd)}" class="${cls}">${label}</button>`;

  const orders = await withEvents(env, () => q("SELECT ts,name,text FROM events WHERE type='order' ORDER BY id DESC LIMIT 8"));
  const orderLog = `<details class="orders"${said ? " open" : ""}><summary>Order log (${orders.length})</summary>` + (orders.length
    ? `<ol>${orders.map((o) => `<li><time>${ago(o.ts, Date.now())}</time><b>${esc(o.name)}</b><span>${esc(o.text)}</span></li>`).join("")}</ol>`
    : `<p class="empty">Orders you give Novo are kept here for a week.</p>`) + "</details>";

  const rows = (project) => env.DB.prepare("SELECT url,title,company,location,salary,posted,score,why,message FROM jobs " +
    `WHERE company ${project ? "" : "NOT "}LIKE ? AND posted>? AND (score IS NULL OR score>0) ORDER BY COALESCE(score,55) DESC, posted DESC LIMIT 200`)
    .bind(PROJECT, Date.now() - 14 * DAY).all().then((r) => r.results);
  const jobs = await rows(false), projects = await rows(true);
  const n = await env.DB.prepare("SELECT (SELECT COUNT(*) FROM jobs WHERE posted>? AND company NOT LIKE ?) AS jobs, " +
    "(SELECT COUNT(*) FROM jobs WHERE posted>? AND company LIKE ?) AS projects, (SELECT COUNT(*) FROM leads) AS leads, " +
    "(SELECT COUNT(*) FROM leads WHERE contacted IS NOT NULL) AS contacted").bind(Date.now() - 14 * DAY, PROJECT, Date.now() - 14 * DAY, PROJECT).first();
  const usage = await usageView(env);
  const counts = await env.DB.prepare("SELECT COUNT(score) AS scored, COALESCE(SUM(score>=60),0) AS strong FROM jobs WHERE posted>?")
    .bind(Date.now() - 14 * DAY).first();
  const stage = (href, value, label) => `<a href="#${href}"><b>${value}</b><span>${label}</span></a>`;
  const state = h.paused ? "Paused" : busy ? "Agents working" : "Agents standing by";
  const form = (cmd, label) => `<form method="post" action="/">${hidden}${button(cmd, label)}</form>`;
  const nav = [["top", "Novo"], ["agents", "Agents"], ["jobs", "Jobs"], ["projects", "Projects"], ["clients", "Clients"], ["usage", "Usage"], ["activity", "Activity"], ["system", "System"]];

  return page(`<aside><div class="brand">${LOGO}<span>Hammad's AI Workforce</span></div><p class="state ${h.paused ? "off" : busy ? "busy" : "on"}">${state}</p>
<nav>${nav.map(([id, label]) => `<a href="#${id}">${label}</a>`).join("")}</nav></aside>
<main id="top">
<div class="hero"><div><p class="eyebrow">AI workforce control</p><h1>Your agents,<br>on the job<i>.</i></h1>
<section class="command"><div class="who">${NOVO}<div><h3>Novo</h3><span>Runs your agents and takes your orders</span></div></div>
<div class="bubble">${answer ? `<span class="dim">You asked: ${esc(said)}</span><br>${linked(answer)}`
    : h.paused ? "Everything is paused. Say resume when you want us back."
    : `${view.working} working now, ${view.queued} in line. I have ${n.jobs} jobs, ${n.projects} client projects and ${n.leads} ${n.leads === 1 ? "lead" : "leads"} ready. What next?`}</div>
<form method="post" action="/">${hidden}<label for="order">Tell Novo what to do</label>
<textarea id="order" name="text" rows="2" placeholder="find .net, leads dentists in Dubai, build an invoice app, continue add login, stop"></textarea>
<button class="go">Send to Novo</button></form>${orderLog}</section></div>${view.rack}</div>
<form class="quick" method="post" action="/">${hidden}${button("run all", "Run everything", "go")}${button("stop", "Stop all")}${button("jobs", "Find jobs and projects")}${button("scout", "Research and build")}${button("leads hot", "Hot leads")}${button("leads security", "Security clients")}${button("leads crm", "CRM clients")}${button("drafts", "Show drafts")}${button("check", "Check keys")}${button("health", "Health")}${button(h.paused ? "resume" : "pause", h.paused ? "Resume" : "Pause")}<a href="/">Refresh</a></form>
<div class="pipeline">${stage("activity", view.scanned, "scanned today")}${stage("jobs", n.jobs, "jobs listed")}${stage("jobs", counts.scored, "scored by AI")}${stage("jobs", counts.strong, "strong matches")}${stage("projects", n.projects, "client projects")}${stage("clients", n.leads, "leads")}${stage("clients", n.contacted, "contacted")}</div>
${usage.top}
<section id="agents">${view.workers(form)}</section>
<div class="split">${view.feed}<div>${view.queue(form)}</div></div>
<section id="jobs"><h2>Jobs</h2><div class="card">${listing("jf", jobs, "No jobs yet. Press Find jobs and projects; they appear within a few minutes.")}</div></section>
<section id="projects"><h2>Client projects to pitch</h2><div class="card">${listing("pf", projects, "No projects yet. Press Find jobs and projects.")}</div></section>
<section id="clients">${table("Clients", await q("SELECT id,grade,score,name,city,contact,service,contacted IS NOT NULL AS contacted FROM leads WHERE grade<>'SKIP' ORDER BY id DESC LIMIT 50"))}</section>
${usage.section}
<section id="activity"><h2>Activity, step by step</h2>${view.activity((t) => t.status === "awaiting_approval"
    ? `<form method="post" action="/">${hidden}${button(`yes ${t.id}`, "Approve", "go")}${button(`no ${t.id}`, "Reject")}</form>` : "")}</section>
<section id="system">${view.places}
${table("AI providers, last 24 hours", h.providers)}${table("Recent errors", h.errors)}</section></main>`, 200, busy && !said);
}
