// Login: ask the bot for "dashboard". Only your chat gets the one-time link.
import { healthData } from "./health.js";

const headers = {
  "content-type": "text/html; charset=utf-8",
  "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",
  "referrer-policy": "no-referrer",
  "cache-control": "no-store",
  "x-content-type-options": "nosniff",
};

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

const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const page = (body, status = 200) => new Response(
  `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Workforce</title>
<style>body{font:15px system-ui;max-width:60rem;margin:2rem auto;padding:0 1rem}table{border-collapse:collapse;width:100%}
td,th{border-bottom:1px solid #ddd;padding:.4rem;text-align:left;vertical-align:top;white-space:pre-wrap;word-break:break-word}</style>${body}`,
  { status, headers });

const table = (title, rows) => `<h2>${title}</h2>` + (rows.length
  ? `<table><tr>${Object.keys(rows[0]).map((k) => `<th>${esc(k)}`).join("")}</tr>${rows.map((r) =>
    `<tr>${Object.values(r).map((v) => `<td>${esc(v)}`).join("")}</tr>`).join("")}</table>`
  : "<p>Nothing yet.</p>");

export async function dashboard(request, env, run) {
  const url = new URL(request.url);
  if (url.pathname === "/login" && request.method === "GET")
    return page(`<form method="post"><input type="hidden" name="t" value="${esc(url.searchParams.get("t"))}"><button>Log in</button></form>`);
  if (url.pathname === "/login" && request.method === "POST") {
    const t = String((await request.formData()).get("t") || "");
    const ok = await env.DB.prepare("DELETE FROM logins WHERE hash=? AND kind='link' AND expires>? RETURNING 1 AS ok")
      .bind(await hash(t), Date.now()).first();
    if (!ok) return page("<p>That link has expired or was used. Send “dashboard” to your bot again.</p>", 403);
    const session = await issue(env, "session", 43200000);
    return new Response(null, { status: 303, headers: {
      location: "/", "set-cookie": `s=${session}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=43200` } });
  }
  const s = (request.headers.get("cookie") || "").match(/(?:^|; )s=([0-9a-f]{64})/)?.[1];
  const ok = s && await env.DB.prepare("SELECT 1 AS ok FROM logins WHERE hash=? AND kind='session' AND expires>?")
    .bind(await hash(s), Date.now()).first();
  if (!ok) return page("<p>Private. Send “dashboard” to your bot for a login link.</p>", 401);
  // apps you build share your workers.dev site, so a form must also prove it came from this page
  const csrf = await hash(`form:${s}`);
  let answer = "";
  if (url.pathname === "/" && request.method === "POST") {
    const form = await request.formData();
    if (form.get("c") !== csrf) return page("<p>Reload the page and try again.</p>", 403);
    answer = await run(String(form.get("text") || ""));
  }
  const q = async (sql) => (await env.DB.prepare(sql).all()).results;
  const h = await healthData(env);
  return page("<h1>Workforce</h1>" + (h.paused ? "<p><b>Paused.</b></p>" : "") +
    `<form method="post" action="/"><input type="hidden" name="c" value="${csrf}">
<textarea name="text" rows="3" style="width:100%" placeholder="Try: help, run all, jobs ai, leads dentists in Dubai, yes 3"></textarea>
<button>Send</button> <a href="/">Refresh results</a></form>` +
    (answer ? `<p style="white-space:pre-wrap">${esc(answer)}</p>` : "") +
    table("AI providers, last 24 hours", h.providers) + table("Recent errors", h.errors) +
    table("Tasks", await q("SELECT id,kind,status,substr(result,1,3000) AS result FROM tasks ORDER BY id DESC LIMIT 30")) +
    table("Clients", await q("SELECT id,grade,score,name,city,contact,problem,service,contacted IS NOT NULL AS contacted FROM leads ORDER BY id DESC LIMIT 60")) +
    table("Jobs", await q("SELECT score,title,company,location,salary,why,url FROM jobs WHERE score>=60 ORDER BY created DESC,score DESC LIMIT 60")) +
    table("Tokens", await q("SELECT day,provider,tokens,calls FROM usage ORDER BY day DESC,provider LIMIT 30")));
}
