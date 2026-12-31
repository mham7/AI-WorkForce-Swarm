// Writes a small app with a model and puts it in a new private GitHub repository. Nothing runs the code here.
import { chat } from "./llm.js";
import { prompts } from "./prompts.js";
import { secretsOnly } from "./guard.js";

const MAX_FILES = 20, MAX_SIZE = 200000;

/** "@@FILE path" ... "@@END" blocks. Survives code full of quotes far better than JSON does. */
export function parseFiles(text) {
  const files = new Map();
  let size = 0;
  for (const [, path, content] of String(text).matchAll(/^@@FILE[ \t]+(\S+)[ \t]*\r?\n([\s\S]*?)\r?\n@@END[ \t]*$/gm)) {
    // plain relative paths only: nothing hidden (no .github workflows) and nothing outside the repository
    if (!/^[\w-][\w.-]*(\/[\w-][\w.-]*)*$/.test(path)) continue;
    size += content.length;
    files.set(path, content + "\n");
  }
  if (!files.size) throw new Error("the model did not return any complete file");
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

export async function buildApp(env, task, { idea, brief }) {
  await task.log.step("Writing the app with AI");
  const reply = await chat(env, { system: prompts.app(env), user: `Idea: ${idea}\nBrief:\n${brief}`,
    share: task.share, kind: "build", maxTokens: 8000, log: task.log });
  const files = parseFiles(reply);
  if (!files.some((f) => f.path === "README.md")) files.push({ path: "README.md", content: `# ${idea}\n\n${brief}\n` });

  await task.log.step(`Putting ${files.length} files in a new private repository`);
  // auto_init gives the repository a first commit, which the commit below builds on
  const repo = await github(env, "user/repos",
    { name: repoName(idea, task.id), description: String(idea).slice(0, 300), private: true, auto_init: true });
  await commitFiles(env, repo.full_name, repo.default_branch, files, "First version");
  await saveApp(env, { repo: repo.full_name, idea, brief });
  task.log.source("GitHub", repo.html_url, true, `${files.length} files`);
  task.log.found(repo.full_name, "new private repository", repo.html_url);
  return { text: report(repo.html_url, files) };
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
export async function updateApp(env, task, { repo, idea, brief, change }) {
  if (!env.APPS_TOKEN) throw new Error("add the APPS_TOKEN secret to the Worker to continue an app");
  await task.log.step(`Reading the files of ${repo}`);
  const { default_branch: branch } = await github(env, `repos/${repo}`);
  const tree = await github(env, `repos/${repo}/git/trees/${branch}?recursive=1`);
  const wanted = tree.tree.filter((f) => f.type === "blob" && f.size < 40000 && !/(^|\/)(\.|node_modules\/)|lock\.json$|\.(png|jpe?g|gif|ico|woff2?)$/i.test(f.path))
    .slice(0, MAX_FILES);
  let current = "";
  for (const f of wanted) {
    const blob = await github(env, `repos/${repo}/git/blobs/${f.sha}`);
    const content = new TextDecoder().decode(Uint8Array.from(atob(blob.content.replace(/\s/g, "")), (c) => c.charCodeAt(0)));
    if (current.length + content.length < 60000) current += `@@FILE ${f.path}\n${content}\n@@END\n`;
  }
  await task.log.step("Writing the changes with AI");
  const reply = await chat(env, { system: prompts.app(env), share: task.share, kind: "build", maxTokens: 8000, log: task.log, code: true,
    user: `Idea: ${idea}\nBrief:\n${brief}\nThe app exists. Change wanted: ${change || "finish what REPORT.md and README.md say is missing"}\n` +
      `Reply with only the files that change, whole, and update REPORT.md.\n${current}` });
  const files = parseFiles(reply);
  await task.log.step(`Saving ${files.length} changed files to ${repo}`);
  await commitFiles(env, repo, branch, files, (change || "Finish missing parts").slice(0, 70), tree.sha);
  task.log.source("GitHub", `https://github.com/${repo}`, true, `changed ${files.map((f) => f.path).join(", ")}`);
  return { text: `Updated. ${report(`https://github.com/${repo}`, files)}` };
}
