import { chat } from "./llm.js";
import { prompts } from "./prompts.js";
import { fetchJobs, sourceUrl } from "./sources.js";
import { rejected, jobKey } from "./filters.js";
import { untrusted, str, score, cleanMessage } from "./guard.js";

const BATCH = 6; // jobs scored per run; the rest continue on the next one

/** One job board per run. Every eligible job gets scored, a batch at a time, within the token budget. */
export async function jobs(env, task, { source, filter = "" }, again) {
  const { log } = task, url = sourceUrl(source);
  await log.step(`Reading job listings from ${source}`);
  const all = await fetchJobs(source).catch((e) => {
    log.source(source, url, false, e.message);
    throw e;
  });
  const turned = {};
  const found = all.filter((j) => {
    const why = rejected(j, filter);
    if (why) turned[why] = (turned[why] || 0) + 1;
    return !why;
  });
  const { results } = await env.DB.prepare("SELECT url,key FROM jobs WHERE url IN (SELECT value FROM json_each(?)) OR key IN (SELECT value FROM json_each(?))")
    .bind(JSON.stringify(found.map((j) => j.url)), JSON.stringify(found.map(jobKey))).all();
  const seen = new Set(results.flatMap((r) => [r.url, r.key]));
  const fresh = found.filter((j) => !seen.has(j.url) && !seen.has(jobKey(j)) && (seen.add(j.url), seen.add(jobKey(j)), true));
  const reasons = Object.entries(turned).sort((a, b) => b[1] - a[1]).map(([why, n]) => `${n} ${why}`).join(", ");
  log.source(source, url, true, `${all.length} fetched · ${found.length} passed your filters · ${fresh.length} new` +
    (reasons ? ` · turned away: ${reasons}` : ""));
  if (!fresh.length) {
    log.note("Nothing new to score here");
    return { text: "" };
  }
  const batch = fresh.slice(0, BATCH);
  await log.step(`Scoring ${batch.length} new jobs with AI`);
  const list = batch.map((j, i) => `${i}. ${untrusted(`${j.title} | ${j.company} | ${j.where} | ${j.text}`)}`).join("\n");
  const r = await chat(env, { system: prompts.jobs(env), user: `<data>\n${list}\n</data>`, share: task.share, kind: "jobs", json: true, maxTokens: 2500, log });
  const rated = (r.jobs || []).filter((x) => batch[x.i]);
  if (!rated.length) throw new Error("the model scored none of the jobs");
  const rows = rated.map((x) => {
    const j = batch[x.i];
    return { url: j.url, key: jobKey(j), title: j.title, company: j.company, posted: j.date, salary: j.salary, location: j.where,
      score: x.exclude === true ? 0 : score(x.score), why: str(x.why, 300), missing: str(x.missing, 200),
      message: cleanMessage(x.message, env.PROFILE, 600) };
  });
  const cols = ["url", "key", "title", "company", "posted", "salary", "location", "score", "why", "missing", "message"];
  await env.DB.prepare(`INSERT OR IGNORE INTO jobs(${cols},created) SELECT ${cols.map((c) => `value->>'${c}'`)}, ? FROM json_each(?)`)
    .bind(Date.now(), JSON.stringify(rows)).run();
  const kept = rows.filter((x) => x.score >= 60).length;
  log.note(`${rows.length} scored · ${kept} kept (score 60 or more)${fresh.length > batch.length ? ` · ${fresh.length - batch.length} left for the next run` : ""}`);
  for (const x of rows) log.found(`${x.score}/100 ${x.title} at ${x.company}`, x.why, x.url);
  if (fresh.length > batch.length) await again();
  const text = rows.filter((x) => x.score >= 60).sort((a, b) => b.score - a.score).map((x) => `${x.score}/100 ${x.title} at ${x.company}
${x.url}
Posted ${new Date(x.posted).toISOString().slice(0, 10)} · ${x.location} · ${x.salary || "salary not stated"}
Why: ${x.why}
Missing: ${x.missing || "nothing obvious"}
Message: ${x.message}`).join("\n\n");
  return { text };
}
