import { command, finish, runNext, tick, add } from "./tasks.js";
import { dashboard, hash } from "./dashboard.js";
import { send } from "./telegram.js";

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
  if (!ok) {
    await finish(env, t.id, "failed", `${t.kind} failed ${link}`);
    await send(env, `Task ${t.id} ${t.kind} failed. ${link}`);
  } else if (t.kind === "build") {
    const text = `Built and tests passed. Code: ${link}\nLook at it, then reply "yes ${t.id}" to deploy or "no ${t.id}".`;
    await finish(env, t.id, "awaiting_approval", text, { ...JSON.parse(t.input), next: { kind: "deploy", input: { build_id: t.id } } });
    await send(env, text);
  } else {
    await finish(env, t.id, "done", `Live: ${link}`);
    await send(env, `Task ${t.id} is live: ${link}`);
  }
  return new Response("ok");
}

export default {
  async fetch(request, env, ctx) {
    const { pathname } = new URL(request.url);
    if (request.method === "POST" && pathname === "/telegram") return telegram(request, env, ctx);
    if (request.method === "POST" && pathname === "/callback") return callback(request, env);
    return dashboard(request, env);
  },
  async scheduled(event, env, ctx) {
    ctx.waitUntil(tick(env));
  },
};
