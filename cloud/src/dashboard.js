// The control page. Log in with DASHBOARD_PASSWORD (or a one-time link, if email or Telegram is set up).
import { healthData } from "./health.js";
import { statusView } from "./view.js";
import { esc, linked } from "./html.js";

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

const CSS = `:root{--bg:#0b0f19;--card:#141a29;--line:#243049;--text:#e6ebf5;--dim:#8b96ad;--a:#7c5cff;--b:#19d3c5}
*{box-sizing:border-box}body{font:15px/1.5 system-ui,sans-serif;margin:0;padding:1.2rem;background:radial-gradient(900px 500px at 10% -10%,#1d1546,transparent),var(--bg);color:var(--text);min-height:100vh}
main{max-width:66rem;margin:0 auto}h1{margin:0;font-size:1.7rem;background:linear-gradient(90deg,var(--a),var(--b));-webkit-background-clip:text;background-clip:text;color:transparent}
h2{font-size:.8rem;letter-spacing:.12em;text-transform:uppercase;color:var(--dim);margin:1.8rem 0 .6rem}
.card{background:var(--card);border:1px solid var(--line);border-radius:14px;padding:1rem;margin-bottom:.7rem;overflow-x:auto}
textarea,input{width:100%;background:#0d1220;color:var(--text);border:1px solid var(--line);border-radius:10px;padding:.7rem;font:inherit}
textarea:focus,input:focus{outline:2px solid var(--a)}
button{font:inherit;cursor:pointer;border:1px solid var(--line);background:#1b2338;color:var(--text);border-radius:999px;padding:.45rem .95rem;margin:.5rem .3rem 0 0}
button:hover{border-color:var(--b)}button.go{background:linear-gradient(90deg,var(--a),var(--b));border:0;color:#07101a;font-weight:700}
.say{white-space:pre-wrap;word-break:break-word;border-left:3px solid var(--b)}
.pill{display:inline-block;font-size:.75rem;border-radius:999px;padding:.1rem .55rem;border:1px solid var(--line);color:var(--dim)}
.done{color:#4ade80}.failed{color:#fb7185}.queued,.running,.building{color:#fbbf24}.awaiting_approval{color:#c4b5fd}
pre{white-space:pre-wrap;word-break:break-word;font:inherit;margin:.6rem 0 0}summary{cursor:pointer}a{color:var(--b);word-break:break-all}
table{border-collapse:collapse;width:100%}td,th{border-bottom:1px solid var(--line);padding:.45rem;text-align:left;vertical-align:top;word-break:break-word}th{color:var(--dim);font-weight:500;white-space:nowrap}
.grid{display:grid;gap:.7rem;grid-template-columns:repeat(auto-fit,minmax(15rem,1fr))}.grid .card{margin:0}
.worker.busy{border-color:var(--b);box-shadow:0 0 0 1px var(--b)}.worker h3{margin:0 0 .3rem;font-size:1.05rem}.worker p{margin:.35rem 0}
.dim{color:var(--dim);font-size:.85rem}.ok{color:#4ade80}.bad{color:#fb7185}
ol.log{list-style:none;margin:.6rem 0 0;padding:0;border-left:2px solid var(--line)}ol.log li{padding:.25rem 0 .25rem .7rem;word-break:break-word}
li.step{font-weight:600}li.source,li.ai,li.found,li.note{font-size:.9rem}li time{color:var(--dim);font-size:.75rem;margin-right:.4rem}
@media(max-width:640px){body{padding:.7rem}table,tbody,tr,td{display:block;width:100%}tr:first-child{display:none}tr{border-bottom:1px solid var(--line);padding:.5rem 0}
td{border:0;padding:.1rem 0}td::before{content:attr(data-h) ": ";color:var(--dim);font-size:.8rem}}`;

const page = (body, status = 200, refresh = false) => new Response(
  `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
${refresh ? '<meta http-equiv="refresh" content="20;url=/">' : ""}<title>Workforce</title><style>${CSS}</style><main>${body}</main>`,
  { status, headers });

const loginPage = (note = "", status = 401) => page(`<h1>Workforce</h1><div class="card" style="max-width:24rem">
<form method="post" action="/login"><label>Password<input type="password" name="password" autocomplete="current-password" required autofocus></label>
<button class="go">Log in</button></form><p>${note}</p></div>`, status);

const table = (title, rows) => `<h2>${title}</h2><div class="card">` + (rows.length
  ? `<table><tr>${Object.keys(rows[0]).map((k) => `<th>${esc(k)}`).join("")}</tr>${rows.map((r) =>
    `<tr>${Object.entries(r).map(([k, v]) => `<td data-h="${esc(k)}">${linked(v)}`).join("")}</tr>`).join("")}</table>`
  : "Nothing yet.") + "</div>";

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

  return page(`<h1>⚡ Workforce</h1><p class="pill">${h.paused ? "⏸ Paused" : busy ? "● Working… this page refreshes itself" : "● Ready"}</p> <a href="/">Refresh</a>
<div class="card"><form method="post" action="/">${hidden}
<textarea name="text" rows="3" placeholder="Tell them what to do. e.g. leads dentists in Dubai · jobs ai · build an invoice reminder app"></textarea>
<button class="go">Send ➤</button></form>
<form method="post" action="/">${hidden}${button("run all", "🚀 Run all")}${button("jobs", "💼 Find jobs")}${button("leads", "🎯 Find clients")}${button("leads hot", "🔥 Hot leads")}${button("drafts", "✉️ Drafts")}${button("check", "🔑 Check keys")}${button("health", "🩺 Health")}${button(h.paused ? "resume" : "pause", h.paused ? "▶ Resume" : "⏸ Pause")}</form></div>
${answer ? `<div class="card say"><span class="pill">you: ${esc(said)}</span><br>${linked(answer)}</div>` : ""}
${view.workers}${view.queue}${view.places}
<h2>Activity, step by step</h2>${view.activity((t) => t.status === "awaiting_approval"
    ? `<form method="post" action="/">${hidden}${button(`yes ${t.id}`, "✅ Approve", "go")}${button(`no ${t.id}`, "✖ Reject")}</form>` : "")}
${table("Clients", await q("SELECT id,grade,score,name,city,contact,service,contacted IS NOT NULL AS contacted FROM leads ORDER BY id DESC LIMIT 50"))}
${table("Jobs", await q("SELECT score,title,company,location,salary,url FROM jobs WHERE score>=60 ORDER BY created DESC,score DESC LIMIT 50"))}
${table("AI providers, last 24 hours", h.providers)}${table("Recent errors", h.errors)}`, 200, busy && !said);
}
