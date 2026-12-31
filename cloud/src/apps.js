// Writes a small app with a model and puts it in a new private GitHub repository. Nothing runs the code here.
import { chat } from "./llm.js";
import { prompts } from "./prompts.js";
import { secretsOnly } from "./guard.js";

const MAX_FILES = 20, MAX_SIZE = 200000;
// an app is written over several short replies, so each fits the free per-minute and per-day limits
const REPLY = 6000, MAX_PARTS = 4;

/** "@@FILE path" ... "@@END" blocks. Survives code full of quotes far better than JSON does. */
export function parseFiles(text, cut = false) {
  const files = new Map();
  let size = 0;
  for (const [, path, content] of String(text).matchAll(/^@@FILE[ \t]+(\S+)[ \t]*\r?\n([\s\S]*?)\r?\n@@END[ \t]*$/gm)) {
    // plain relative paths only: nothing hidden (no .github workflows) and nothing outside the repository
    if (!/^[\w-][\w.-]*(\/[\w-][\w.-]*)*$/.test(path)) continue;
    size += content.length;
    files.set(path, content + "\n");
  }
  if (!files.size && !cut) throw new Error("the model did not return any complete file");
  if (files.size > MAX_FILES || size > MAX_SIZE) throw new Error("the model wrote more than a small app");
  return [...files].map(([path, content]) => ({ path, content }));
}

const repoName = (idea, id) =>
  `${String(idea).toLowerCase().replace(/[^a-z0-9]+/g, " ").trim().split(" ").slice(0, 4).join("-").slice(0, 40) || "app"}-${id}`;

const state = async (env, like) => (await env.DB.prepare("SELECT key,value FROM state WHERE key LIKE ?").bind(like).all()).results;

/** Apps you have had built, newest first. Kept for good, so work on them can carry on. */
const apps = async (env) => (await state(env, "app:%")).map((r) => JSON.parse(r.value)).sort((a, b) => b.ts - a.ts);
export async function saveApp(env, app) {
  await env.DB.prepare("INSERT OR REPLACE INTO state VALUES(?,?)").bind(`app:${app.repo}`, JSON.stringify({ ...app, ts: Date.now() })).run();
}
export async function listApps(env) {
  return (await apps(env)).map((a) => `${a.repo.split("/")[1]}: ${a.idea}\nhttps://github.com/${a.repo}`).join("\n\n") || "No apps yet. Say: build <your idea>.";
}
/** "<app name> <change>", or just the change for the newest app. */
export async function findApp(env, words) {
  const all = await apps(env), [first = "", ...rest] = words.trim().split(/\s+/);
  const named = all.find((a) => a.repo.split("/")[1].toLowerCase() === first.toLowerCase().replace(/[:,]$/, ""));
  return named ? [named, rest.join(" ")] : [all[0], words.trim().replace(/^app\b\s*/i, "")];
}

/** Things you told Novo about yourself. */
export async function remember(env, note) {
  const kept = `${await notes(env)}\n- ${secretsOnly(note).replace(/\s+/g, " ").slice(0, 300)}`.trim().slice(-2000);
  await env.DB.prepare("INSERT OR REPLACE INTO state VALUES('memory',?)").bind(kept).run();
  return "Noted. I will keep that in mind from now on.";
}
export const notes = async (env) => (await env.DB.prepare("SELECT value FROM state WHERE key='memory'").first())?.value || "";
export async function forget(env) {
  await env.DB.prepare("DELETE FROM state WHERE key='memory'").run();
  return "Forgotten.";
}

async function github(env, path, body, method = body ? "POST" : "GET") {
  const res = await fetch(`https://api.github.com/${path}`, {
    method,
    headers: { authorization: `Bearer ${env.APPS_TOKEN.trim()}`, accept: "application/vnd.github+json", "user-agent": "workforce" },
    body: body && JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`GitHub HTTP ${res.status} on ${path.split("/").pop()}`);
  return res.json();
}

/** Keeps what is done so far with the task. */
const save = (env, task, input) => env.DB.prepare("UPDATE tasks SET input=? WHERE id=?").bind(JSON.stringify(input), task.id).run();

/** Saves files to GitHub. A failure here is tried again with the same files, without asking the model again. */
const retried = (work) => work().catch((e) => {
  e.retry = true;
  throw e;
});

/** One model call. Returns { defer } while files are still missing, else { files }. */
async function write(env, task, input, ask, options = {}) {
  if (input.ready) return { files: input.files };
  const have = input.files || [], part = (input.part || 0) + 1;
  await task.log.step(have.length ? `Writing the rest of the app with AI (part ${part})` : "Writing the app with AI");
  const reply = await chat(env, { system: prompts.app(env), share: task.share, kind: "build", maxTokens: REPLY, log: task.log, ...options,
    user: ask + (have.length ? `\nAlready written, do not repeat: ${have.map((f) => f.path).join(", ")}. Write only the files still missing, each short.` : "") });
  // a block that opens and never ends means the reply ran out of room
  const cut = /^@@FILE /m.test(reply.replace(/^@@FILE[^\n]*\n[\s\S]*?\n@@END[ \t]*$/gm, ""));
  const files = [...new Map([...have, ...parseFiles(reply, cut)].map((f) => [f.path, f])).values()];
  const ready = !cut;
  if (!ready && part >= MAX_PARTS) throw new Error(`the app did not fit in ${MAX_PARTS} replies; ask for something smaller`);
  Object.assign(input, { files, part, ready });
  await save(env, task, input);
  if (ready) return { files };
  return { defer: Date.now(), why: `${files.length} files written so far, continuing` };
}

export async function buildApp(env, task, input) {
  const { idea, brief } = input;
  const out = await write(env, task, input, `Idea: ${idea}\nBrief:\n${brief}`);
  if (out.defer) return out;
  const files = [...out.files];
  if (!files.some((f) => f.path === "README.md")) files.push({ path: "README.md", content: `# ${idea}\n\n${brief}\n` });

  await task.log.step(`Putting ${files.length} files in a new private repository`);
  return retried(async () => {
    if (!input.made) {
      // auto_init gives the repository a first commit, which the commit below builds on
      const r = await github(env, "user/repos",
        { name: repoName(idea, task.id), description: String(idea).slice(0, 300), private: true, auto_init: true });
      input.made = { repo: r.full_name, branch: r.default_branch, url: r.html_url };
      await save(env, task, input);
    }
    const { repo, branch, url } = input.made;
    await commitFiles(env, repo, branch, files, "First version");
    await saveApp(env, { repo, idea, brief });
    task.log.source("GitHub", url, true, `${files.length} files`);
    task.log.found(repo, "new private repository", url);
    return { text: report(url, files) };
  });
}

/** What was built, in plain words, then the files. */
function report(url, files) {
  const about = files.find((f) => f.path === "REPORT.md")?.content.slice(0, 4000) || "The model wrote no report.";
  return `${url}\n\n${about}\nFiles: ${files.map((f) => f.path).join(", ")}\nThe code has not been run or tested, and nothing is published.`;
}

/** One commit on the branch; with `base`, files not named stay as they are. */
async function commitFiles(env, repo, branch, files, message, base) {
  const at = `repos/${repo}/git`;
  const head = await github(env, `${at}/ref/heads/${branch}`);
  const tree = await github(env, `${at}/trees`, { base_tree: base, tree: files.map((f) => ({ ...f, mode: "100644", type: "blob" })) });
  const commit = await github(env, `${at}/commits`, { message, tree: tree.sha, parents: [head.object.sha] });
  await github(env, `${at}/refs/heads/${branch}`, { sha: commit.sha }, "PATCH");
}

/** Carries on with an app: reads its files, asks for the changes, commits them. */
export async function updateApp(env, task, input) {
  const { repo, idea, brief, change } = input;
  if (!env.APPS_TOKEN) throw new Error("add the APPS_TOKEN secret to the Worker to continue an app");
  await task.log.step(`Reading the files of ${repo}`);
  const { default_branch: branch } = await github(env, `repos/${repo}`);
  const tree = await github(env, `repos/${repo}/git/trees/${branch}?recursive=1`);
  const wanted = tree.tree.filter((f) => f.type === "blob" && f.size < 40000 && !/(^|\/)(\.|node_modules\/)|lock\.json$|\.(png|jpe?g|gif|ico|woff2?)$/i.test(f.path))
    .slice(0, MAX_FILES);
  let current = "";
  for (const f of input.ready ? [] : wanted) {
    const blob = await github(env, `repos/${repo}/git/blobs/${f.sha}`);
    const content = new TextDecoder().decode(Uint8Array.from(atob(blob.content.replace(/\s/g, "")), (c) => c.charCodeAt(0)));
    if (current.length + content.length < 40000) current += `@@FILE ${f.path}\n${content}\n@@END\n`;
  }
  const out = await write(env, task, input,
    `Idea: ${idea}\nBrief:\n${brief}\nThe app exists. Change wanted: ${change || "finish what REPORT.md and README.md say is missing"}\n` +
    `Reply with only the files that change, whole, and update REPORT.md.\n${current}`, { code: true });
  if (out.defer) return out;
  const { files } = out;
  await task.log.step(`Saving ${files.length} changed files to ${repo}`);
  await retried(() => commitFiles(env, repo, branch, files, (change || "Finish missing parts").slice(0, 70), tree.sha));
  task.log.source("GitHub", `https://github.com/${repo}`, true, `changed ${files.map((f) => f.path).join(", ")}`);
  return { text: `Updated. ${report(`https://github.com/${repo}`, files)}` };
}
