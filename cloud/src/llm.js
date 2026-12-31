// Free providers, strongest model first; the next one takes over at a daily cap or an error. Each is used only if its
// key is set. Budgets are our own daily caps, overridable with <NAME>_BUDGET; models with <NAME>_MODEL.
// Only Workers AI keeps the text inside Cloudflare: the others receive the profile and what is being scored.
export const PROVIDERS = [
  { name: "openrouter", key: "OPENROUTER_API_KEY", url: "https://openrouter.ai/api/v1", model: "z-ai/glm-5.3:free", budget: 60000, reasoning: true },
  { name: "gemini", key: "GEMINI_API_KEY", url: "https://generativelanguage.googleapis.com/v1beta/openai", model: "gemini-flash-latest", budget: 200000, reasoning: true },
  { name: "groq", key: "GROQ_API_KEY", url: "https://api.groq.com/openai/v1", model: "openai/gpt-oss-120b", budget: 150000, reasoning: true },
  { name: "cerebras", key: "CEREBRAS_API_KEY", url: "https://api.cerebras.ai/v1", model: "gpt-oss-120b", budget: 100000, reasoning: true },
  { name: "sambanova", key: "SAMBANOVA_API_KEY", url: "https://api.sambanova.ai/v1", model: "Meta-Llama-3.3-70B-Instruct", budget: 100000 },
  { name: "nvidia", key: "NVIDIA_API_KEY", url: "https://integrate.api.nvidia.com/v1", model: "meta/llama-3.3-70b-instruct", budget: 100000 },
  { name: "mistral", key: "MISTRAL_API_KEY", url: "https://api.mistral.ai/v1", model: "mistral-small-latest", budget: 100000 },
  { name: "cohere", key: "COHERE_API_KEY", url: "https://api.cohere.ai/compatibility/v1", model: "command-a-03-2025", budget: 20000 },
  { name: "workers", model: "@cf/meta/llama-3.3-70b-instruct-fp8-fast", budget: 30000 },
];

import { secretsOnly, redact } from "./guard.js";

export class NoBudget extends Error {}

export const today = () => new Date().toISOString().slice(0, 10);
const setting = (env, p, what) => env[`${p.name.toUpperCase()}_${what}`];
export const available = (env) => PROVIDERS.filter((p) => (p.key ? env[p.key] : env.AI));

// Who goes first for each kind of work; everyone else follows in the order above.
export const BEST_FOR = {
  jobs: ["groq", "gemini"], // many listings: fast, with the biggest allowances
  leads: ["gemini", "openrouter"], // writing to people
  route: ["groq", "gemini"], // short replies, quickly
  research: ["openrouter", "gemini"], // harder thinking
  scout: ["openrouter", "gemini"],
  build: ["openrouter", "gemini"], // writing code
};
export function chainFor(env, kind) {
  const first = BEST_FOR[kind] || [];
  const rank = (p) => (first.indexOf(p.name) + 1) || first.length + 1;
  return available(env).sort((a, b) => rank(a) - rank(b)); // ties keep the strongest-first order
}

export async function call(env, p, messages, maxTokens = 1500) {
  const model = setting(env, p, "MODEL") || p.model;
  if (!p.key) {
    const r = await env.AI.run(model, { messages, max_tokens: maxTokens });
    const out = r.response ?? r.choices?.[0]?.message?.content;
    return { text: typeof out === "string" ? out : JSON.stringify(out ?? ""), tokens: r.usage?.total_tokens };
  }
  const res = await fetch(`${p.url}/chat/completions`, {
    method: "POST",
    headers: { authorization: `Bearer ${env[p.key].trim()}`, "content-type": "application/json" },
    // thinking models spend part of the allowance before they answer
    body: JSON.stringify({ model, messages, max_tokens: maxTokens + (p.reasoning ? 2000 : 0) }),
    signal: AbortSignal.timeout(90000),
  });
  if (!res.ok) {
    const e = new Error(`HTTP ${res.status}`);
    e.status = res.status;
    throw e;
  }
  const body = await res.json();
  return { text: body.choices?.[0]?.message?.content || "", tokens: body.usage?.total_tokens };
}

export function parseJson(text) {
  const a = text.indexOf("{"), b = text.lastIndexOf("}");
  if (a < 0 || b <= a) throw new SyntaxError("no JSON in reply");
  return JSON.parse(text.slice(a, b + 1));
}

const seconds = (from) => `${((Date.now() - from) / 1000).toFixed(1)} s`;

/** `share` is how much of each daily budget this kind of work may use, so low priority work cannot starve replies. */
/** One line per call, in the database and in Cloudflare's logs. Never the prompt or the reply. */
async function record(env, row) {
  console.log(JSON.stringify({ event: "ai_call", ...row }));
  await env.DB.prepare("INSERT INTO calls VALUES(?,?,?,?,?,?,?)")
    .bind(Date.now(), row.kind, row.provider, row.ms, row.tokens, row.ok ? 1 : 0, row.error || null).run();
}

export async function chat(env, { system, user, share = 1, json = false, maxTokens = 1500, kind = "", log, code = false }) {
  const messages = [{ role: "system", content: system }, { role: "user", content: (code ? secretsOnly : redact)(user) }];
  const now = Date.now(), day = today(), tried = [];
  const rows = async (sql, ...args) => (await env.DB.prepare(sql).bind(...args).all()).results;
  const cool = Object.fromEntries((await rows("SELECT provider,until FROM cooldowns")).map((r) => [r.provider, r.until]));
  const used = Object.fromEntries((await rows("SELECT provider,tokens,calls FROM usage WHERE day=?", day)).map((r) => [r.provider, r]));
  const calls = Object.values(used).filter((r) => r.provider !== "tavily").reduce((n, r) => n + r.calls, 0);
  if (calls >= (Number(env.MAX_AI_CALLS_PER_DAY) || 500)) throw new NoBudget("daily limit on AI calls reached");
  for (const p of chainFor(env, kind)) {
    if (cool[p.name] > now || (used[p.name]?.tokens || 0) >= (Number(setting(env, p, "BUDGET")) || p.budget) * share) continue;
    const started = Date.now();
    let tokens = 0;
    try {
      const r = await call(env, p, messages, maxTokens);
      tokens = r.tokens || Math.ceil((system.length + user.length + r.text.length) / 4);
      await env.DB.prepare("INSERT INTO usage(day,provider,tokens,calls) VALUES(?,?,?,1) " +
        "ON CONFLICT(day,provider) DO UPDATE SET tokens=tokens+excluded.tokens, calls=calls+1").bind(day, p.name, tokens).run();
      if (!r.text.trim()) throw new Error("empty reply");
      const out = json ? parseJson(r.text) : r.text.trim();
      await record(env, { kind, provider: p.name, ms: Date.now() - started, tokens, ok: true });
      log?.ai(p.name, true, `${setting(env, p, "MODEL") || p.model} answered in ${seconds(started)}, ${tokens} tokens`);
      return out;
    } catch (e) {
      const error = String(e.message).slice(0, 200);
      tried.push(`${p.name}: ${error}`);
      await record(env, { kind, provider: p.name, ms: Date.now() - started, tokens, ok: false, error });
      log?.ai(p.name, false, `failed after ${seconds(started)}: ${error}`);
      if (e instanceof SyntaxError) continue; // a bad answer, not a broken provider
      await env.DB.prepare("INSERT OR REPLACE INTO cooldowns VALUES(?,?)")
        .bind(p.name, now + (e.status === 429 ? 3600000 : 300000)).run();
    }
  }
  throw new NoBudget(tried.join("; ") || "daily budgets used up, or all providers are cooling down");
}

/** Which keys really work. */
export async function check(env) {
  const lines = await Promise.all(available(env).map(async (p) => {
    try {
      await call(env, p, [{ role: "user", content: "Say ok" }], 20);
      return `OK      ${p.name}`;
    } catch (e) {
      return `FAILED  ${p.name}: ${e.message}`;
    }
  }));
  return lines.join("\n") || "No providers. Add at least one key.";
}
