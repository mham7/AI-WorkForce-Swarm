import { chat, check, available, NoBudget, today } from "./llm.js";
import { prompts } from "./prompts.js";
import * as sources from "./sources.js";
import { jobs } from "./jobs.js";
import { leads, drafts, contacted, followups, FOCUS } from "./leads.js";
import { send } from "./telegram.js";
import { email } from "./email.js";
import { checkRoute, untrusted } from "./guard.js";
import { healthText, cleanup } from "./health.js";
import { loginLink } from "./dashboard.js";
import { logger } from "./log.js";
import { buildApp } from "./apps.js";

// priority: lower runs first. share: how much of each daily token budget the work may use.
export const KINDS = {
  route: { priority: 0, share: 1 },
  leads: { priority: 1, share: 0.85 },
  jobs: { priority: 2, share: 0.7 },
  research: { priority: 3, share: 0.55 },
  scout: { priority: 3, share: 0.55 },
  build: { priority: 3, share: 0.55 },
  deploy: { priority: 3, share: 0.55 },
};

const HELP = `Tell me what you need in your own words, or:
jobs | jobs react | jobs ai | jobs freelance
leads | leads hot | leads security | leads crm | leads automation | leads websites | leads saas | leads uae
leads dentists in Dubai
drafts | contacted <number> | followups
build <your app idea>, then yes <number> / no <number>
scout (research what sells, then build it)
run all | status | history | tokens | health | check | dashboard
pause / resume`;

/** One task per job board, so each run stays small. */
export async function addJobs(env, filter = "") {
  // one statement for all of them: the free plan allows 50 queries per run
  const now = Date.now();
  await env.DB.prepare("INSERT INTO tasks(kind,input,priority,created,updated) SELECT 'jobs', value, ?, ?, ? FROM json_each(?)")
    .bind(KINDS.jobs.priority, now, now, JSON.stringify(sources.sourceNames(env).map((source) => ({ source, filter })))).run();
}

export async function add(env, kind, input) {
  const now = Date.now();
  const r = await env.DB.prepare("INSERT INTO tasks(kind,input,priority,created,updated) VALUES(?,?,?,?,?) RETURNING id")
    .bind(kind, JSON.stringify(input), KINDS[kind].priority, now, now).first();
  return r.id;
}

export async function finish(env, id, status, result, input) {
  await env.DB.prepare("UPDATE tasks SET status=?, result=?, input=COALESCE(?,input), updated=? WHERE id=?")
    .bind(status, result.slice(0, 8000), input ? JSON.stringify(input) : null, Date.now(), id).run();
}

export async function decide(env, id, yes) {
  // one statement, so a repeated "yes" cannot start the same thing twice
  const t = await env.DB.prepare("UPDATE tasks SET status=?, updated=? WHERE id=? AND status='awaiting_approval' RETURNING input")
    .bind(yes ? "done" : "rejected", Date.now(), id).first();
  if (!t) return `Nothing is waiting with number ${id}.`;
  if (!yes) return `Dropped ${id}.`;
  const next = JSON.parse(t.input).next;
  return `Approved ${id}. Started ${await add(env, next.kind, next.input)}.`;
}

export async function usageText(env) {
  const { results } = await env.DB.prepare("SELECT provider,tokens,calls FROM usage WHERE day=?").bind(today()).all();
  const used = results.map((r) => `${r.provider}: ${r.tokens} tokens, ${r.calls} calls`).join("\n");
  return `Today:\n${used || "nothing used yet"}\nProviders with keys: ${available(env).map((p) => p.name).join(", ") || "none"}`;
}

/** A message from the owner. Returns the reply. Commands cost no tokens. */
export async function command(env, text) {
  const s = text.trim().replace(/^\//, "");
  const low = s.toLowerCase();
  let m;
  if (["", "start", "help"].includes(low)) return HELP;
  if ((m = low.match(/^(yes|no)(?:\s+#?(\d+))?$/))) {
    let id = Number(m[2]);
    if (!id) {
      const { results } = await env.DB.prepare("SELECT id FROM tasks WHERE status='awaiting_approval'").all();
      if (results.length !== 1) return results.length ? `Which one? ${results.map((r) => r.id).join(", ")}` : "Nothing is waiting.";
      id = results[0].id;
    }
    return decide(env, id, m[1] === "yes");
  }
  if (low === "status") {
    const { results } = await env.DB.prepare("SELECT id,kind,status FROM tasks ORDER BY id DESC LIMIT 12").all();
    return results.map((t) => `${t.id} ${t.kind}: ${t.status}`).join("\n") || "No tasks yet.";
  }
  if (low === "pause" || low === "resume") {
    await env.DB.prepare("INSERT OR REPLACE INTO state VALUES('paused',?)").bind(low === "pause" ? "1" : "").run();
    return low === "pause" ? "Paused. Nothing will run until you say resume." : "Resumed.";
  }
  if (s.length > 2000) return "That message is too long. Keep it under 2000 characters.";
  if (low === "tokens") return usageText(env);
  if (low === "health") return healthText(env);
  if (low === "check") return check(env);
  if (low === "dashboard") return loginLink(env);
  if (low === "drafts") return drafts(env);
  if (low === "followups") return followups(env);
  if ((m = low.match(/^contacted\s+#?(\d+)$/))) return contacted(env, Number(m[1]));
  if (low === "history") return history(env);
  if (low === "scout") return `On it (${await add(env, "scout", {})}). I will research what sells, pick an idea and start building.`;
  if (low === "run all") {
    await addJobs(env);
    await add(env, "leads", { focus: "hot" });
    await add(env, "leads", { focus: "any" });
    return "Started the job and client agents. Results arrive over the next few minutes.";
  }
  if ((m = low.match(/^jobs?(?:\s+(.*))?$/))) {
    await addJobs(env, m[1] || "");
    return "Searching the job boards. Matches arrive over the next few minutes; no message means nothing new.";
  }
  let id;
  const focus = low.match(/^leads?(?:\s+(\w+))?$/);
  if (focus && (!focus[1] || focus[1] === "hot" || focus[1] in FOCUS)) id = await add(env, "leads", { focus: focus[1] || "any" });
  else if ((m = s.match(/^leads?\s+(.+?)\s+in\s+(.+)$/i))) id = await add(env, "leads", { category: m[1], city: m[2] });
  else if ((m = s.match(/^build\s+([\s\S]+)$/i))) id = await add(env, "research", { idea: m[1] });
  else id = await add(env, "route", { text: s });
  return `On it (${id}).`;
}

async function history(env) {
  const all = async (sql) => (await env.DB.prepare(sql).all()).results;
  const j = await all("SELECT score,title,company,url FROM jobs WHERE score>=60 ORDER BY created DESC LIMIT 8");
  const l = await all("SELECT id,grade,name,city,contacted FROM leads ORDER BY id DESC LIMIT 10");
  return `Jobs:\n${j.map((x) => `${x.score} ${x.title} at ${x.company} ${x.url}`).join("\n") || "none yet"}\n\n` +
    `Leads:\n${l.map((x) => `#${x.id} ${x.grade} ${x.name}, ${x.city}${x.contacted ? " (contacted)" : ""}`).join("\n") || "none yet"}`;
}

/** Researches what people pay for, picks one idea and starts building it. Publishing still needs your yes. */
async function scout(env, task) {
  await task.log.step("Reading Hacker News, Y Combinator and TrustMRR");
  const found = await sources.findIdeas(task.log.source);
  if (!found.length) throw new Error("none of the idea sources answered");
  await task.log.step(`Choosing what to build from ${found.length} products with AI`);
  const r = await chat(env, { system: prompts.scout(env), user: `<data>\n${untrusted(found.join("\n"))}\n</data>`,
    share: task.share, kind: "scout", json: true, log: task.log });
  const idea = String(r.idea || "").slice(0, 600), brief = String(r.brief || "").slice(0, 2500);
  if (!idea || !brief) throw new Error("the model did not choose an idea");
  task.log.found(idea, "chosen to build");
  const id = await add(env, "build", { idea, brief });
  return { text: `Building: ${idea}\n\n${brief}\n\nThe build is task ${id}. You will be asked before anything is published.` };
}

async function research(env, task, { idea }) {
  await task.log.step("Searching Hacker News and GitHub for similar products");
  const found = await sources.findCompetitors(idea, task.log.source).catch(() => []);
  await task.log.step(`Writing a brief from ${found.length} results with AI`);
  const brief = await chat(env, {
    system: prompts.research(env),
    kind: "research",
    log: task.log,
    user: `Idea: ${idea}\n<data>\n${untrusted(found.join("\n")) || "nothing found"}\n</data>`,
    share: task.share,
  });
  return {
    text: `${brief}\n\nReply "yes ${task.id}" to build it, or "no ${task.id}".`,
    approve: { kind: "build", input: { idea, brief } },
  };
}

export async function dispatch(env, workflow, inputs) {
  if (!env.GITHUB_TOKEN || !env.BUILDER_REPO) throw new Error("set GITHUB_TOKEN and BUILDER_REPO first (see README)");
  const res = await fetch(`https://api.github.com/repos/${env.BUILDER_REPO}/actions/workflows/${workflow}/dispatches`, {
    method: "POST",
    headers: { authorization: `Bearer ${env.GITHUB_TOKEN}`, accept: "application/vnd.github+json", "user-agent": "workforce" },
    body: JSON.stringify({ ref: "main", inputs }),
  });
  if (!res.ok) throw new Error(`GitHub HTTP ${res.status}`);
}

async function build(env, task, { idea, brief }) {
  const midnight = Date.parse(today());
  const { n } = await env.DB.prepare("SELECT COUNT(*) AS n FROM tasks WHERE kind='build' AND id<>? AND status IN ('building','done','awaiting_approval','failed') AND updated>=?")
    .bind(task.id, midnight).first();
  if (n >= (Number(env.MAX_BUILDS_PER_DAY) || 3)) return { defer: midnight + 86400000, why: "daily build limit reached" };
  if (env.APPS_TOKEN) return buildApp(env, task, { idea, brief });
  await task.log.step("Asking GitHub to build and test the app");
  await dispatch(env, "build.yml", { task_id: String(task.id), prompt: prompts.build(idea, brief).slice(0, 20000) });
  task.log.source("GitHub Actions", `https://github.com/${env.BUILDER_REPO}/actions`, true, "build started");
  return { text: "Building now on GitHub. I will message you when it finishes.", status: "building" };
}

async function deploy(env, task, { build_id }) {
  await task.log.step("Asking GitHub to deploy the app");
  await dispatch(env, "deploy.yml", { task_id: String(task.id), build_id: String(build_id) });
  task.log.source("GitHub Actions", `https://github.com/${env.BUILDER_REPO}/actions`, true, "deploy started");
  return { text: "Deploying now.", status: "building" };
}

async function route(env, task, { text }) {
  // lets "tell me more about the second one" work: the last thing you were sent goes along
  const last = await env.DB.prepare("SELECT result FROM tasks WHERE id<>? AND status IN ('done','awaiting_approval') " +
    "AND result<>'' ORDER BY updated DESC LIMIT 1").bind(task.id).first();
  const before = last ? `<data>\nThe last thing you sent them:\n${untrusted(last.result.slice(0, 1500))}\n</data>\n\n` : "";
  await task.log.step("Reading your message with AI");
  const d = checkRoute(await chat(env, { system: prompts.route(env), user: before + text, share: task.share, kind: "route", json: true, log: task.log }));
  if (d.action === "jobs") {
    await addJobs(env, String(d.query || "").toLowerCase().split(/\s+/)[0] || "");
    return { text: "Searching the job boards." };
  }
  if (d.action === "leads" && d.category && d.city)
    return { text: `Looking for clients (${await add(env, "leads", { category: String(d.category), city: String(d.city) })}).` };
  if (d.action === "research" && d.idea) return { text: `Researching it first (${await add(env, "research", { idea: d.idea })}).` };
  return { text: String(d.reply || HELP) };
}

const HANDLERS = {
  route, leads, research, scout, build, deploy,
  jobs: (env, task, input) => jobs(env, task, input, () => add(env, "jobs", { ...input, round: (input.round || 1) + 1 })),
};

/** Claim and run the most important waiting task. Returns its id, or null. */
export async function runNext(env) {
  if ((await env.DB.prepare("SELECT value FROM state WHERE key='paused'").first())?.value) return null;
  const now = Date.now();
  const t = await env.DB.prepare(
    "UPDATE tasks SET status='running', lease_until=?, attempts=attempts+1, updated=? WHERE id=(" +
    "SELECT id FROM tasks WHERE (status='queued' AND run_after<=?) OR (status='running' AND lease_until<?) " +
    "ORDER BY priority,id LIMIT 1) RETURNING *").bind(now + 600000, now, now, now).first();
  if (!t) return null;
  const log = logger(env, t.id, t.kind);
  try {
    if (t.attempts > 3) throw new Error("stopped part way three times");
    const out = await HANDLERS[t.kind](env, { ...t, ...KINDS[t.kind], log }, JSON.parse(t.input));
    if (out.defer) {
      log.note(`Put off: ${out.why}`, false);
      await env.DB.prepare("UPDATE tasks SET status='queued', run_after=?, attempts=attempts-1, result=?, updated=? WHERE id=?")
        .bind(out.defer, out.why, now, t.id).run();
      await log.flush();
      return t.id;
    }
    if (out.approve) await finish(env, t.id, "awaiting_approval", out.text, { ...JSON.parse(t.input), next: out.approve });
    else await finish(env, t.id, out.status || "done", out.text);
    log.note(out.approve ? "Waiting for your approval" : out.status === "building" ? "Waiting for GitHub to report back" : "Finished");
    if (out.text) {
      await send(env, out.text);
      await email(env, `Workforce: ${t.kind}`, out.text);
    }
  } catch (e) {
    if (e instanceof NoBudget) {
      log.note(`No AI provider available, will try again in 15 minutes: ${e.message}`, false);
      await env.DB.prepare("UPDATE tasks SET status='queued', run_after=?, attempts=attempts-1, result=?, updated=? WHERE id=?")
        .bind(now + 900000, e.message.slice(0, 500), now, t.id).run();
      // always answer a message; for background work, say so at most once a day
      const first = t.kind === "route" || await env.DB.prepare("INSERT OR IGNORE INTO state VALUES(?,'1') RETURNING 1 AS ok").bind(`alert:${today()}`).first();
      if (first) await send(env, `No AI provider is available right now, I will retry. ${e.message}`.slice(0, 1000));
    } else {
      const again = t.attempts < 3 && t.kind !== "build" && t.kind !== "deploy";
      log.note(`${again ? "Failed, will try again in 2 minutes" : "Failed"}: ${e.message}`, false);
      await env.DB.prepare("UPDATE tasks SET status=?, run_after=?, result=?, updated=? WHERE id=?")
        .bind(again ? "queued" : "failed", now + 120000, e.message.slice(0, 500), now, t.id).run();
      if (!again) await send(env, `Task ${t.id} (${t.kind}) failed: ${e.message}`);
    }
  }
  await log.flush();
  return t.id;
}

/** Scheduled work: the daily searches, and builds that never reported back. */
export async function tick(env) {
  const now = Date.now();
  await env.DB.prepare("UPDATE tasks SET status='failed', result='GitHub never reported back', updated=? WHERE status='building' AND updated<?")
    .bind(now, now - 7200000).run();
  await env.DB.prepare("DELETE FROM logins WHERE expires<?").bind(now).run();
  if (new Date().getUTCHours() >= Number(env.DAILY_HOUR_UTC ?? 4)) {
    const day = today();
    const last = await env.DB.prepare("SELECT value FROM state WHERE key='daily'").first();
    if (last?.value !== day) {
      await env.DB.prepare("INSERT OR REPLACE INTO state VALUES('daily',?)").bind(day).run();
      await cleanup(env, now);
      const [category, city] = (env.DAILY_LEADS || "").split(/\s+in\s+/i);
      if (category && city) await add(env, "leads", { category, city });
      else if (env.DAILY_LEADS === "auto") {
        await add(env, "leads", { focus: "hot" });
        await add(env, "leads", { focus: "any" });
      }
      await addJobs(env);
    }
  }
  return runNext(env);
}
