import { command, finish, runNext, tick, add } from "./tasks.js";
import { saveApp } from "./apps.js";
import { dashboard, hash } from "./dashboard.js";
import { send } from "./telegram.js";
import { logger } from "./log.js";

const same = async (a, b) => Boolean(a && b) && (await hash(a)) === (await hash(b));

async function telegram(request, env, ctx) {
  // only Telegram knows this header value; we gave it to them when registering the webhook
  if (!(await same(request.headers.get("x-telegram-bot-api-secret-token"), env.TELEGRAM_WEBHOOK_SECRET)))
    return new Response("no", { status: 401 });
  const u = await request.json();
  const m = u.message;
  if (!m?.text || m.chat?.type !== "private") return new Response("ok");
  if (!env.TELEGRAM_CHAT_ID) {
    await send({ ...env, TELEGRAM_CHAT_ID: m.chat.id }, `Your chat id is ${m.chat.id}. Run: npx wrangler secret put TELEGRAM_CHAT_ID`);
    return new Response("ok");
  }
  if (String(m.chat.id) !== env.TELEGRAM_CHAT_ID.trim()) return new Response("ok");
  const first = await env.DB.prepare("INSERT OR IGNORE INTO state VALUES(?,?) RETURNING 1 AS ok").bind(`update:${u.update_id}`, String(Date.now())).first();
  if (!first) return new Response("ok"); // Telegram repeats a message it thinks was lost
  ctx.waitUntil((async () => {
    await send(env, await command(env, m.text));
    await runNext(env);
  })());
  return new Response("ok");
}

/** The GitHub workflow reports here. */
async function callback(request, env) {
  if (!(await same(request.headers.get("authorization"), env.CALLBACK_SECRET && `Bearer ${env.CALLBACK_SECRET}`)))
    return new Response("no", { status: 401 });
  const { task_id, ok, url } = await request.json();
  const t = await env.DB.prepare("SELECT * FROM tasks WHERE id=? AND status='building'").bind(Number(task_id)).first();
  if (!t) return new Response("unknown task", { status: 404 });
  const link = /^https:\/\/[^\s"<>]+$/.test(url || "") ? url : "";
  const log = logger(env, t.id, t.kind);
  log.source("GitHub Actions", link, Boolean(ok), ok ? `${t.kind} finished` : `${t.kind} failed`);
  await log.flush();
  if (!ok) {
    await finish(env, t.id, "failed", `${t.kind} failed ${link}`);
    await send(env, `Task ${t.id} ${t.kind} failed. ${link}`);
  } else if (t.kind === "build") {
    const repo = link.match(/^https:\/\/github\.com\/([\w.-]+\/[\w.-]+)$/)?.[1]; // its own repository, so work can carry on
    const { idea, brief } = JSON.parse(t.input);
    if (repo) await saveApp(env, { repo, idea, brief });
    const text = `Built and tests passed. Code: ${link}\nLook at it, then reply "yes ${t.id}" to deploy or "no ${t.id}".`;
    await finish(env, t.id, "awaiting_approval", text, { ...JSON.parse(t.input), next: { kind: "deploy", input: { build_id: t.id } } });
    await send(env, text);
  } else {
    await finish(env, t.id, "done", `Live: ${link}`);
    await send(env, `Task ${t.id} is live: ${link}`);
  }
  return new Response("ok");
}

/** The Gmail script posts your messages here and collects the replies. */
async function mail(request, env, ctx) {
  if (!(await same(request.headers.get("authorization"), env.EMAIL_SECRET && `Bearer ${env.EMAIL_SECRET.trim()}`)))
    return new Response("no", { status: 401 });
  const { messages = [], sent = [] } = await request.json();
  if (sent.length)
    await env.DB.prepare("DELETE FROM outbox WHERE id IN (SELECT value FROM json_each(?))").bind(JSON.stringify(sent)).run();
  let handled = 0;
  for (const m of messages.slice(0, 10)) {
    const first = await env.DB.prepare("INSERT OR IGNORE INTO state VALUES(?,?) RETURNING 1 AS ok")
      .bind(`update:mail:${m.id}`, String(Date.now())).first();
    if (!first) continue; // the script offers the same mail again for a day
    await send(env, await command(env, String(m.text || "")));
    handled++;
  }
  if (handled) ctx.waitUntil(runNext(env));
  const { results } = sent.length ? { results: [] }
    : await env.DB.prepare("SELECT id,text FROM outbox ORDER BY id LIMIT 10").all();
  return Response.json({ outbox: results.map((r) => ({
    id: r.id, subject: `Workforce: ${r.text.split("\n")[0].slice(0, 60)}`,
    text: `Workforce says:\n\n${r.text}\n\n-- \nTo answer, start your reply with: hey workforce`,
  })) });
}

export default {
  async fetch(request, env, ctx) {
    const { pathname } = new URL(request.url);
    if (request.method === "POST" && pathname === "/telegram") return telegram(request, env, ctx);
    if (request.method === "POST" && pathname === "/mail") return mail(request, env, ctx);
    if (request.method === "POST" && pathname === "/callback") return callback(request, env);
    return dashboard(request, env, async (text) => {
      const reply = await command(env, text);
      // a free-form message is answered before the page comes back
      const id = Number(reply.match(/^Reading that now \(task (\d+)\)/)?.[1]);
      if (id && (await runNext(env)) === id)
        return (await env.DB.prepare("SELECT result FROM tasks WHERE id=?").bind(id).first())?.result || reply;
      ctx.waitUntil(runNext(env));
      return reply;
    });
  },
  async scheduled(event, env, ctx) {
    ctx.waitUntil(tick(env));
  },
};
