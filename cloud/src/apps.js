// Writes a small app with a model and puts it in a new private GitHub repository. Nothing runs the code here.
import { chat } from "./llm.js";
import { prompts } from "./prompts.js";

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
  const at = `repos/${repo.full_name}/git`;
  const head = await github(env, `${at}/ref/heads/${repo.default_branch}`);
  const tree = await github(env, `${at}/trees`, { tree: files.map((f) => ({ ...f, mode: "100644", type: "blob" })) });
  const commit = await github(env, `${at}/commits`, { message: "First version", tree: tree.sha, parents: [head.object.sha] });
  await github(env, `${at}/refs/heads/${repo.default_branch}`, { sha: commit.sha }, "PATCH");
  task.log.source("GitHub", repo.html_url, true, `${files.length} files`);
  task.log.found(repo.full_name, "new private repository", repo.html_url);
  return { text: `New private repository: ${repo.html_url}\nThe code has not been run or tested, and nothing is published.` };
}
