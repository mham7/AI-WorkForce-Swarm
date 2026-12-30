import { chat } from "./llm.js";
import { prompts } from "./prompts.js";
import * as sources from "./sources.js";
import { untrusted, str, score as clamp, cleanMessage, BOASTS } from "./guard.js";

// Where to look when you just say "leads". Cities follow your country priority.
const CITIES = ["Austin", "London", "Dubai", "Toronto", "Sydney", "Riyadh", "Doha", "Singapore", "Berlin", "Amsterdam"];
const UAE = ["Dubai", "Abu Dhabi", "Sharjah"];
export const FOCUS = {
  any: ["dentist", "estate_agent", "clinic", "lawyer", "restaurant", "accountant", "employment_agency", "insurance", "logistics", "it"],
  websites: ["restaurant", "dentist", "estate_agent", "lawyer", "hotel", "plumber"],
  automation: ["clinic", "dentist", "employment_agency", "accountant", "logistics", "insurance"],
  saas: ["it", "advertising_agency", "consulting"],
  uae: ["dentist", "estate_agent", "clinic", "restaurant"],
};

/** Each call moves on to the next industry and city. */
export async function nextSearch(env, focus) {
  const row = await env.DB.prepare("INSERT INTO state VALUES(?,'0') ON CONFLICT(key) DO UPDATE SET value=value+1 RETURNING value")
    .bind(`leads:${focus}`).first();
  const n = Number(row.value), kinds = FOCUS[focus], cities = focus === "uae" ? UAE : CITIES;
  return { category: kinds[n % kinds.length], city: cities[(n + Math.floor(n / kinds.length)) % cities.length] };
}

const show = (l) => {
  const d = JSON.parse(l.drafts || "{}");
  return `#${l.id} ${l.grade} ${l.score}/100 ${l.name} (${l.industry}, ${l.city})
${[l.website, l.contact].filter(Boolean).join(" · ") || "no public contact found"}
Decision maker: ${d.decision_maker || "not found on their site"}${d.speed === null || d.speed === undefined ? "" : `\nMobile speed: ${d.speed}/100`}${
  d.news?.length ? `\nPossible news (check it is them):\n${d.news.map((n) => `- ${n.title} ${n.link}`).join("\n")}` : ""}
Evidence: ${l.problem}
Pitch: ${l.service} (${l.value})
Source: ${l.source}

Email: ${d.subject || ""}
${d.email || ""}

LinkedIn: ${d.linkedin || ""}${d.warning ? "\n⚠ Check the claims in this draft before sending." : ""}`;
};

/** The written messages, stripped of unknown links, with a warning if they boast. */
function drafted(d, profile) {
  const out = {};
  for (const k of ["subject", "email", "linkedin", "linkedin_followup", "email_followup"]) out[k] = cleanMessage(d[k], profile);
  out.warning = BOASTS.test(Object.values(out).join(" "));
  return out;
}

export async function leads(env, task, input) {
  const { log } = task;
  const hot = input.focus === "hot";
  const { category, city } = hot ? { category: "hiring contractors", city: "remote" }
    : input.category ? input : await nextSearch(env, input.focus || "any");
  await log.step(hot ? "Looking for companies that say they hire contractors" : `Searching the map for ${category} in ${city}`);
  const found = hot ? await sources.findHiring(log.source) : await sources.findBusinesses(category, city, log.source);
  const keyed = found.map((b) => ({ ...b, key: `${b.name}|${city}`.toLowerCase() }));
  const { results } = await env.DB.prepare("SELECT key FROM leads WHERE key IN (SELECT value FROM json_each(?))")
    .bind(JSON.stringify(keyed.map((b) => b.key))).all();
  const seen = new Set(results.map((r) => r.key));
  const fresh = keyed.filter((b) => !seen.has(b.key) && (seen.add(b.key), true)).slice(0, 3);
  log.note(`${found.length} found · ${fresh.length} new picked to check (3 at most per run)`);
  if (!fresh.length) return { text: `No new leads for ${category} in ${city}.` };

  for (const b of fresh) {
    await log.step(`Checking ${b.name}`);
    const a = b.website ? await sources.audit(b.website, log.source) : { facts: [] };
    b.facts = hot ? [`posted that they take contractors: ${b.text}`] : [...a.facts];
    if (b.website && !hot) {
      const score = await sources.speed(env, b.website, log.source);
      if (score !== null && score < 50) b.facts.push(`Google mobile speed score ${score}/100`);
      b.speed = score;
      b.about = await sources.about(b.website, log.source);
    }
    b.news = await sources.news(b.name, hot ? "" : city, log.source);
    b.grade = hot ? "HOT" : a.facts.length >= 2 ? "WARM" : "COLD";
    b.contact = [a.email, b.contact, a.linkedin].filter(Boolean).join(" · ");
    b.source ||= b.website || "https://www.openstreetmap.org";
  }
  const list = fresh.map((b, i) => `${i}. ` + untrusted(`${b.name} (${category}, ${city}) facts: ${b.facts.join("; ") || "none verified"}` +
    ` | about page: ${b.about || "nothing"} | possible news: ${b.news.map((n) => n.title).join("; ") || "none"}`)).join("\n");
  await log.step(`Grading ${fresh.length} and writing drafts with AI`);
  const r = await chat(env, { system: prompts.leads(env), user: `<data>\n${list}\n</data>`, share: task.share, kind: "leads", json: true, maxTokens: 2500, log });

  const out = [];
  for (const [i, b] of fresh.entries()) {
    const d = r.leads?.find((x) => x.i === i);
    if (!d) continue;
    // a name is kept only if it really is on their page
    const maker = str(d.decision_maker, 80);
    const found = maker && b.about?.toLowerCase().includes(maker.split(",")[0].toLowerCase()) ? maker : "";
    const row = await env.DB.prepare("INSERT OR IGNORE INTO leads(key,name,industry,city,website,contact,grade,score,problem,service,value,source,drafts,created) " +
      "VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?) RETURNING *").bind(b.key, b.name, category, city, b.website, b.contact, b.grade,
      clamp(d.score), b.facts.length ? str(d.problem || b.facts.join("; "), 400) : "not confirmed (potential fit only)",
      str(d.service, 120), str(d.value, 120), b.source,
      JSON.stringify({ ...drafted(d, env.PROFILE), decision_maker: found, speed: b.speed ?? null, news: b.news }),
      Date.now()).first();
    if (row) out.push(row);
  }
  out.sort((a, b) => b.score - a.score);
  log.note(`${out.length} saved to Clients`);
  for (const l of out) log.found(`${l.grade} ${l.score}/100 ${l.name}`, l.problem, l.source);
  return { text: out.length ? `${out.map(show).join("\n\n———\n\n")}\n\nNothing was sent. After you send one, reply "contacted <number>".` : "No drafts came back." };
}

export async function drafts(env) {
  const { results } = await env.DB.prepare("SELECT * FROM leads WHERE contacted IS NULL ORDER BY (grade='HOT') DESC, (grade='WARM') DESC, score DESC LIMIT 5").all();
  return results.map(show).join("\n\n———\n\n") || "No unsent drafts.";
}

export async function contacted(env, id) {
  const l = await env.DB.prepare("UPDATE leads SET contacted=? WHERE id=? RETURNING name").bind(Date.now(), id).first();
  return l ? `Marked ${l.name} as contacted.` : `No lead #${id}.`;
}

/** Follow-ups for people you wrote to at least 3 days ago. Shown once each. */
export async function followups(env) {
  const { results } = await env.DB.prepare("UPDATE leads SET followed=? WHERE followed IS NULL AND contacted<? RETURNING id,name,drafts")
    .bind(Date.now(), Date.now() - 3 * 86400000).all();
  return results.map((l) => {
    const d = JSON.parse(l.drafts);
    return `#${l.id} ${l.name}\nEmail: ${d.email_followup || ""}\nLinkedIn: ${d.linkedin_followup || ""}`;
  }).join("\n\n") || "No follow-ups are due.";
}
