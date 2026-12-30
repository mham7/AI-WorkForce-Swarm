// The control page. Log in with DASHBOARD_PASSWORD (or a one-time link, if email or Telegram is set up).
import { healthData } from "./health.js";
import { statusView } from "./view.js";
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
${refresh ? '<meta http-equiv="refresh" content="20">' : ""}<title>Hammad's AI Workforce</title><style>${CSS}</style>${body}`,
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

/** Jobs and client projects, newest and best first. */
const listing = (rows, empty) => (rows.length ? `<ul class="list">${rows.map((r) =>
  `<li><span class="score${r.score === null ? " new" : r.score >= 60 ? " good" : ""}">${r.score ?? "New"}</span><div><b>${anchor(r.url, r.title)}</b>` +
  `<span>${esc([r.company.replace(" (client project)", ""), r.location, r.salary, date(r.posted)].filter(Boolean).join(" | "))}</span>` +
  `${r.why ? `<span>${esc(r.why)}</span>` : ""}${r.message && r.score >= 60 ? `<details><summary>Draft message</summary><p>${linked(r.message)}</p></details>` : ""}</div></li>`).join("")}</ul>`
  : `<p class="empty">${empty}</p>`);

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
    if (said) answer = await run(said);
  }
  const q = async (sql) => (await env.DB.prepare(sql).all()).results;
  const h = await healthData(env);
  const view = await statusView(env, h.paused);
  const { busy } = view;
  const hidden = `<input type="hidden" name="c" value="${csrf}">`;
  const button = (cmd, label, cls = "") => `<button name="cmd" value="${esc(cmd)}" class="${cls}">${label}</button>`;

  const rows = (project) => env.DB.prepare("SELECT url,title,company,location,salary,posted,score,why,message FROM jobs " +
    `WHERE company ${project ? "" : "NOT "}LIKE ? AND posted>? AND (score IS NULL OR score>=40) ORDER BY COALESCE(score,55) DESC, posted DESC LIMIT 60`)
    .bind(PROJECT, Date.now() - 14 * DAY).all().then((r) => r.results);
  const jobs = await rows(false), projects = await rows(true);
  const n = await env.DB.prepare("SELECT (SELECT COUNT(*) FROM jobs WHERE posted>? AND company NOT LIKE ?) AS jobs, " +
    "(SELECT COUNT(*) FROM jobs WHERE posted>? AND company LIKE ?) AS projects, (SELECT COUNT(*) FROM leads) AS leads, " +
    "(SELECT COUNT(*) FROM leads WHERE contacted IS NOT NULL) AS contacted").bind(Date.now() - 14 * DAY, PROJECT, Date.now() - 14 * DAY, PROJECT).first();
  const stat = (href, value, label) => `<a class="stat" href="#${href}"><b>${value}</b><span>${label}</span></a>`;
  const state = h.paused ? "Paused" : busy ? "Working now" : "Ready";

  return page(`<header><div class="brand">Hammad's AI Workforce<span class="state ${h.paused ? "off" : busy ? "busy" : "on"}">${state}</span></div>
<nav><a href="#top">Overview</a><a href="#team">Team</a><a href="#jobs">Jobs</a><a href="#projects">Projects</a><a href="#clients">Clients</a><a href="#activity">Activity</a></nav></header>
<main id="top">
<div class="stats">${stat("jobs", n.jobs, "jobs, last 14 days")}${stat("projects", n.projects, "client projects")}${stat("clients", n.leads, "leads found")}${stat("clients", n.contacted, "contacted")}</div>
<div class="card command"><form method="post" action="/">${hidden}
<textarea name="text" rows="2" placeholder="Tell your team what to do, e.g. leads dentists in Dubai, jobs ai, or build an invoice reminder app"></textarea>
<button class="go">Send</button></form>
<form method="post" action="/" class="actions">${hidden}${button("run all", "Run everything", "go")}${button("jobs", "Find jobs and projects")}${button("leads", "Find clients")}${button("leads hot", "Hot leads")}${button("leads security", "Security clients")}${button("leads crm", "CRM clients")}${button("drafts", "Show drafts")}${button("check", "Check keys")}${button("health", "Health")}${button(h.paused ? "resume" : "pause", h.paused ? "Resume" : "Pause")}<a href="/">Refresh</a></form></div>
${answer ? `<div class="card say"><span class="dim">You asked: ${esc(said)}</span><br>${linked(answer)}</div>` : ""}
<section id="team">${view.workers}${view.queue}</section>
<section id="jobs"><h2>Jobs</h2><div class="card">${listing(jobs, "No jobs yet. Press Find jobs and projects; they appear within a few minutes.")}</div></section>
<section id="projects"><h2>Client projects to pitch</h2><div class="card">${listing(projects, "No projects yet. Press Find jobs and projects.")}</div></section>
<section id="clients">${table("Clients", await q("SELECT id,grade,score,name,city,contact,service,contacted IS NOT NULL AS contacted FROM leads WHERE grade<>'SKIP' ORDER BY id DESC LIMIT 50"))}</section>
<section id="activity"><h2>Activity, step by step</h2>${view.activity((t) => t.status === "awaiting_approval"
    ? `<form method="post" action="/">${hidden}${button(`yes ${t.id}`, "Approve", "go")}${button(`no ${t.id}`, "Reject")}</form>` : "")}</section>
${view.places}
${table("AI providers, last 24 hours", h.providers)}${table("Recent errors", h.errors)}</main>`, 200, busy && !said);
}
