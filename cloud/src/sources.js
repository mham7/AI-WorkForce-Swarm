// Public, free data sources. No keys needed.
// `note(name, url, ok, what)` reports each place contacted, for the control page.
import { redact } from "./guard.js";

const quiet = () => {};
const UA = { "user-agent": "workforce-personal-assistant" };

async function getText(url) {
  const res = await fetch(url, { headers: UA, signal: AbortSignal.timeout(30000) });
  if (!res.ok) throw new Error(`${new URL(url).host} HTTP ${res.status}`);
  return res.text();
}

async function getJson(url, init = {}) {
  const res = await fetch(url, { ...init, headers: { ...UA, ...init.headers }, signal: AbortSignal.timeout(30000) });
  if (!res.ok) throw new Error(`${new URL(url).host} HTTP ${res.status}`);
  return res.json();
}

async function collect(promises) {
  const done = await Promise.allSettled(promises);
  if (done.every((d) => d.status === "rejected")) throw new Error(done.map((d) => d.reason.message).join("; "));
  return done.flatMap((d) => d.value || []);
}

const strip = (html) => String(html || "").slice(0, 3000).replace(/&lt;/g, "<").replace(/&gt;/g, ">")
  .replace(/<[^>]*>/g, " ").replace(/&[#a-z0-9]+;/gi, " ").replace(/\s+/g, " ").trim().slice(0, 500);
const when = (v) => (typeof v === "number" ? (v < 1e11 ? v * 1000 : v) : Date.parse(v) || 0);
const job = (url, title, company, where, date, salary, type, text) => ({
  url: String(url || ""), title: String(title || ""), company: String(company || ""), where: String(where || "not stated"),
  date: when(date), salary: String(salary || ""), type: String(type || ""), text: strip(text) });
const range = (lo, hi, cur) => (lo || hi ? `${lo || "?"}-${hi || "?"} ${cur || "USD"}` : "");

const wwr = (c) => `https://weworkremotely.com/categories/remote-${c}-jobs.rss`;
const freelancer = (q) => `https://www.freelancer.com/api/projects/0.1/projects/active/?compact=true&limit=30&query=${encodeURIComponent(q)}`;
const workable = (q) => `https://jobs.workable.com/api/v1/jobs?query=${encodeURIComponent(q)}&workplace=remote&day_range=14`;
const URLS = {
  jobspresso: "https://jobspresso.co/?feed=job_feed",
  "workable-ai": workable("AI engineer"),
  "workable-dotnet": workable(".NET developer"),
  "workable-fullstack": workable("full stack developer"),
  "workable-python": workable("python backend developer"),
  "workable-evaluator": workable("AI trainer coding evaluator"),
  "workable-forward": workable("forward deployed engineer"),
  "workable-automation": workable("AI automation engineer"),
  "workable-devsecops": workable("DevSecOps engineer"),
  "workable-pakistan": `${workable("developer")}&location=Pakistan`,
  remotive: "https://remotive.com/api/remote-jobs?category=software-dev&limit=100",
  jobicy: "https://jobicy.com/api/v2/remote-jobs?count=50&industry=dev",
  himalayas: "https://himalayas.app/jobs/api?limit=50",
  remoteok: "https://remoteok.com/api",
  weworkremotely: wwr("programming"),
  "weworkremotely-backend": wwr("back-end-programming"),
  "weworkremotely-frontend": wwr("front-end-programming"),
  "weworkremotely-fullstack": wwr("full-stack-programming"),
  "weworkremotely-devops": wwr("devops-sysadmin"),
  "jobicy-engineering": "https://jobicy.com/api/v2/remote-jobs?count=50&industry=engineering",
  workingnomads: "https://www.workingnomads.com/api/exposed_jobs/",
  remotefirstjobs: "https://remotefirstjobs.com/rss/jobs.rss",
  "freelancer-ai": freelancer("AI agent"),
  "freelancer-web": freelancer("web application developer"),
  "freelancer-dotnet": freelancer(".net developer"),
  "freelancer-security": freelancer("security audit"),
  "freelancer-seo": freelancer("SEO audit"),
  "freelancer-crm": freelancer("CRM"),
  "freelancer-automation": freelancer("AI automation chatbot"),
};

// Dice's own job search server: public, no key. Contract roles, because most of its other roles are US only.
const DICE = {
  "dice-ai": "AI engineer",
  "dice-llm": "LLM agent engineer",
  "dice-dotnet": ".NET developer",
  "dice-python": "Python backend developer",
  "dice-fullstack": "full stack developer",
  "dice-devsecops": "DevSecOps cloud security engineer",
};
const DICE_URL = "https://mcp.dice.com/mcp";

async function diceJobs(name) {
  const res = await fetch(DICE_URL, {
    method: "POST",
    headers: { ...UA, "content-type": "application/json", accept: "application/json, text/event-stream" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "search_jobs", arguments: {
      keyword: DICE[name], workplace_types: ["Remote"], employment_types: ["CONTRACTS"], posted_date: "SEVEN", jobs_per_page: 50 } } }),
    signal: AbortSignal.timeout(30000),
  });
  if (!res.ok) throw new Error(`mcp.dice.com HTTP ${res.status}`);
  const body = await res.text(); // one server-sent event, or plain JSON
  const reply = JSON.parse(body.slice(body.indexOf("{"), body.lastIndexOf("}") + 1));
  const found = JSON.parse(reply.result?.content?.[0]?.text || "{}").data;
  if (!found) throw new Error("Dice did not return a job list");
  return found.map((j) => job(String(j.detailsPageUrl || "").split("?")[0], j.title, j.companyName,
    j.jobLocation?.displayName || "United States", j.postedDate, /^depends/i.test(j.salary) ? "" : j.salary, j.employmentType, j.summary));
}

// Whole-web searches through Tavily (free key). Job searches are limited to hiring systems, so results are real openings.
const SKIP = ["linkedin.com", "indeed.com", "glassdoor.com"];
const ATS = ["boards.greenhouse.io", "job-boards.greenhouse.io", "jobs.lever.co", "jobs.ashbyhq.com", "apply.workable.com"];
const WEB = {
  "web-ai": { query: "remote AI engineer OR LLM OR agentic OR Claude developer, worldwide or contract", include_domains: ATS },
  "web-dotnet": { query: "remote .NET OR C# software engineer, worldwide or contract", include_domains: ATS },
  "web-software": { query: "remote junior full-stack OR backend OR Python developer, worldwide or contract", include_domains: ATS },
  "web-boards": { query: "remote AI OR software engineer job, worldwide, posted this week", include_domains: ["linkedin.com/jobs", "wellfound.com", "workatastartup.com", "bayt.com", "dynamitejobs.com", "arc.dev"] },
  "web-pakistan": { query: "remote software OR AI engineer job open to Pakistan", include_domains: [...ATS, "linkedin.com/jobs", "reddit.com/r/hiringpakistan"] },
  "web-ziprecruiter": { query: "remote contract AI engineer OR .NET developer OR Python developer, worldwide", include_domains: ["ziprecruiter.com", "dice.com"] },
  "web-forward": { query: "forward deployed engineer OR AI automation engineer OR applied AI engineer, remote worldwide", include_domains: [...ATS, "wellfound.com", "workatastartup.com"] },
  "web-rag": { query: "RAG engineer OR LLM agents FastAPI developer, remote, hiring", include_domains: [...ATS, "linkedin.com/jobs", "remotenomadjobs.com"] },
  "web-reddit": { query: "[Hiring] remote developer OR AI automation", include_domains: ["reddit.com/r/forhire", "reddit.com/r/DeveloperJobs", "x.com"], project: true },
  "web-evaluator": { query: "AI coding evaluator OR AI trainer for programmers, remote, hiring now" },
  "web-gigs": { query: "hiring freelance developer for AI OR web OR automation project", include_domains: ["upwork.com", "contra.com", "peopleperhour.com", "reddit.com/r/forhire"], project: true },
  "web-security": { query: "startup needs help with security questionnaire OR SOC 2 OR penetration test, freelance consultant wanted", exclude_domains: SKIP, project: true },
  "web-crm": { query: "business looking to hire someone to build a CRM OR AI automation OR website, request for proposal", exclude_domains: SKIP, project: true },
};
const BOARDS = {
  greenhouse: (c) => `https://boards-api.greenhouse.io/v1/boards/${c}/jobs`,
  lever: (c) => `https://api.lever.co/v0/postings/${c}?mode=json`,
  ashby: (c) => `https://api.ashbyhq.com/posting-api/job-board/${c}`,
};

/** The items of an RSS feed. Only the newest 100 are read, to stay inside the free CPU limit. */
async function rss(url) {
  return (await getText(url)).split("<item>", 101).slice(1).map((item) => (n) =>
    (item.match(new RegExp(`<${n}>([\\s\\S]*?)</${n}>`))?.[1] || "").replace(/^<!\[CDATA\[|\]\]>$/g, "").replace(/&amp;/g, "&"));
}

const weWork = (name) => async () => (await rss(URLS[name])).map((tag) => {
  const [company, ...title] = tag("title").split(": ");
  return job(tag("link"), title.join(": "), company, tag("region"), tag("pubDate"), "", tag("type"), tag("description"));
});

const projects = (name) => async () => ((await getJson(URLS[name])).result?.projects || []).map((p) =>
  ({ ...job(`https://www.freelancer.com/projects/${p.seo_url}`, p.title, "Freelancer.com (client project)", p.local ? "local only" : "worldwide",
    p.time_submitted, range(p.budget?.minimum, p.budget?.maximum, p.currency?.code), "freelance contract project", p.preview_description), project: true }));

async function webSearch(env, name) {
  const { project = false, ...search } = WEB[name];
  const d = await getJson("https://api.tavily.com/search", {
    method: "POST",
    headers: { authorization: `Bearer ${env.TAVILY_API_KEY.trim()}`, "content-type": "application/json" },
    body: JSON.stringify({ ...search, max_results: 20, time_range: "week" }),
  });
  // results carry no date; the search itself is limited to the last week
  return (d.results || []).map((r) => {
    const url = new URL(r.url), board = ATS.includes(url.host) && url.pathname.split("/")[1];
    return { ...job(r.url, r.title, project ? `${url.host} (client project)` : board || url.host, "not stated", Date.now(), "",
      project ? "freelance project" : "", r.content), project, broad: project };
  });
}

const workableJobs = (name) => async () => ((await getJson(URLS[name])).jobs || []).map((j) =>
  job(j.url, j.title, j.company?.title, j.location?.countryName || "worldwide", j.created, "", j.employmentType, j.socialSharingDescription));

export const JOB_SOURCES = {
  ...Object.fromEntries(Object.keys(URLS).filter((n) => n.startsWith("workable-")).map((n) => [n, workableJobs(n)])),
  jobspresso: async () => (await rss(URLS.jobspresso)).map((tag) => {
    const [company, where = ""] = tag("dc:creator").split("<br>");
    return job(tag("link"), tag("title"), company, where.replace(/&nbsp;|⚲/g, " ").trim(), tag("pubDate"), "", "", tag("description"));
  }),
  remotive: async () => (await getJson(URLS.remotive)).jobs.map((j) =>
    job(j.url, j.title, j.company_name, j.candidate_required_location, j.publication_date, j.salary, j.job_type, j.description)),
  jobicy: async () => ((await getJson(URLS.jobicy)).jobs || []).map((j) =>
    job(j.url, j.jobTitle, j.companyName, j.jobGeo, j.pubDate, "", String(j.jobType), j.jobExcerpt)),
  himalayas: async () => ((await getJson(URLS.himalayas)).jobs || []).map((j) =>
    job(j.applicationLink, j.title, j.companyName, j.locationRestrictions?.join(", ") || "worldwide", j.pubDate,
      range(j.minSalary, j.maxSalary, j.currency), j.employmentType, j.excerpt)),
  remoteok: async () => (await getJson(URLS.remoteok)).slice(1).map((j) =>
    job(j.url, j.position, j.company, j.location, j.epoch, range(j.salary_min, j.salary_max), (j.tags || []).join(" "), j.description)),
  ...Object.fromEntries(Object.keys(URLS).filter((n) => n.startsWith("weworkremotely")).map((n) => [n, weWork(n)])),
  "jobicy-engineering": async () => ((await getJson(URLS["jobicy-engineering"])).jobs || []).map((j) =>
    job(j.url, j.jobTitle, j.companyName, j.jobGeo, j.pubDate, "", String(j.jobType), j.jobExcerpt)),
  workingnomads: async () => (await getJson(URLS.workingnomads)).map((j) =>
    job(j.url, j.title, j.company_name, j.location, j.pub_date, "", String(j.tags), j.description)),
  remotefirstjobs: async () => (await rss(URLS.remotefirstjobs)).map((tag) => {
    const [, title = "", company = ""] = tag("title").match(/^([\s\S]*) at ([\s\S]*)$/) || [];
    return job(tag("link"), title, company, "", tag("pubDate"), "", "", tag("description"));
  }),
  ...Object.fromEntries(Object.keys(DICE).map((n) => [n, () => diceJobs(n)])),
  "freelancer-ai": projects("freelancer-ai"),
  "freelancer-web": projects("freelancer-web"),
  "freelancer-dotnet": projects("freelancer-dotnet"),
  "freelancer-security": projects("freelancer-security"),
  "freelancer-seo": projects("freelancer-seo"),
  "freelancer-crm": projects("freelancer-crm"),
  "freelancer-automation": projects("freelancer-automation"),
};

/** Company career pages that publish their openings: "greenhouse:name", "lever:name", "ashby:name". */
const CAREERS = {
  greenhouse: async (c) => (await getJson(BOARDS.greenhouse(c))).jobs.map((j) =>
    job(j.absolute_url, j.title, j.company_name || c, j.location?.name, j.first_published || j.updated_at, "", "", "")),
  lever: async (c) => (await getJson(BOARDS.lever(c))).map((j) =>
    job(j.hostedUrl, j.text, c, j.categories?.location, j.createdAt, "", j.categories?.commitment, j.descriptionPlain)),
  ashby: async (c) => (await getJson(BOARDS.ashby(c))).jobs.map((j) =>
    job(j.jobUrl, j.title, c, j.isRemote ? `${j.location || ""} remote` : `${j.location || ""} on-site`, j.publishedAt, "",
      j.employmentType, j.descriptionPlain)),
};

export function sourceNames(env) {
  const pages = String(env.COMPANIES || "").split(",").map((s) => s.trim().toLowerCase())
    .filter((s) => /^(greenhouse|lever|ashby):[a-z0-9_.-]+$/.test(s));
  return [...Object.keys(JOB_SOURCES), ...(env.TAVILY_API_KEY ? Object.keys(WEB) : []), ...pages];
}

/** The address a job source is read from. */
export function sourceUrl(name) {
  const [kind, company] = name.split(":");
  return company ? BOARDS[kind](company) : WEB[kind] ? "https://app.tavily.com" : DICE[kind] ? DICE_URL : URLS[kind];
}

/** What exactly is asked for at that address. */
export function searched(name) {
  const [kind, company] = name.split(":");
  if (company) return `every opening on ${company}'s ${kind} career page`;
  if (WEB[kind]) return `"${WEB[kind].query}"${WEB[kind].include_domains ? ` on ${[...new Set(WEB[kind].include_domains.map((d) => d.split("/")[0]))].join(", ")}` : ""}`;
  if (DICE[kind]) return `"${DICE[kind]}", remote contract, last 7 days`;
  const q = new URL(URLS[kind]).searchParams.get("query");
  return q ? `"${q}"` : "the newest listings";
}

export async function fetchJobs(name, env) {
  const [kind, company] = name.split(":");
  if (company) return (await CAREERS[kind](company)).map((j) => ({ ...j, careers: true }));
  return WEB[kind] ? webSearch(env, kind) : JOB_SOURCES[kind]();
}

/** Recent headlines naming the business. They can be about a namesake, so they are only ever "possible" news. */
export async function news(name, city, note = quiet) {
  const q = encodeURIComponent(`"${name.replace(/"/g, "")}" ${city} (funding OR raises OR opens OR expands OR launches) when:180d`);
  const url = `https://news.google.com/rss/search?q=${q}&hl=en-GB&gl=GB&ceid=GB:en`;
  let failed = "";
  const xml = await getText(url).catch((e) => ((failed = e.message), ""));
  const hits = xml.split("<item>").slice(1, 4).map((item) => ({
    title: strip(item.match(/<title>([\s\S]*?)<\/title>/)?.[1]).slice(0, 160),
    link: item.match(/<link>(https:[^<]+)<\/link>/)?.[1] || "",
  })).filter((n) => n.title.toLowerCase().includes(name.toLowerCase()));
  note("Google News", url, !failed, failed || `${hits.length} headlines name ${name}`);
  return hits;
}

/** Text of the about page, where a founder or owner is usually named. */
export async function about(website, note = quiet) {
  try {
    const url = new URL("/about", /^https?:/i.test(website) ? website : `https://${website}`);
    const res = await fetch(url, { headers: UA, signal: AbortSignal.timeout(10000) });
    if (!res.ok) {
      note("About page", url.href, false, `HTTP ${res.status}`);
      return "";
    }
    const html = (await res.text()).slice(0, 60000).replace(/<(script|style)[\s\S]*?<\/\1>/gi, " ");
    const text = html.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ");
    const at = text.search(/founder|owner|\bceo\b|managing director|principal dentist/i);
    note("About page", url.href, true, at < 0 ? "no founder or owner mentioned" : "mentions a founder or owner");
    return at < 0 ? "" : text.slice(Math.max(0, at - 200), at + 300);
  } catch {
    note("About page", /^https?:/i.test(website) ? website : `https://${website}`, false, "could not be reached");
    return "";
  }
}

/** Google's mobile speed score, 0-100. Needs a free PAGESPEED_KEY. */
export async function speed(env, website, note = quiet) {
  if (!env.PAGESPEED_KEY) return null;
  const report = `https://pagespeed.web.dev/analysis?url=${encodeURIComponent(website)}`; // the API address holds the key
  try {
    const u = `https://www.googleapis.com/pagespeedonline/v5/runPagespeed?strategy=mobile&category=performance` +
      `&fields=lighthouseResult/categories/performance/score&url=${encodeURIComponent(website)}&key=${env.PAGESPEED_KEY.trim()}`;
    const score = (await getJson(u)).lighthouseResult?.categories?.performance?.score;
    const out = typeof score === "number" ? Math.round(score * 100) : null;
    note("Google PageSpeed", report, true, out === null ? "no score given" : `mobile speed ${out}/100`);
    return out;
  } catch {
    note("Google PageSpeed", report, false, "no answer");
    return null;
  }
}

/** Companies saying, in the latest "Who is hiring?" thread, that they take contractors: real buying intent. */
export async function findHiring(note = quiet) {
  const hn = "https://news.ycombinator.com/submitted?id=whoishiring";
  const posts = await hackerNewsContractors().then(
    (p) => (note("Hacker News: Who is hiring?", hn, true, `${p.length} posts say they take contractors`), p),
    (e) => (note("Hacker News: Who is hiring?", hn, false, e.message), []));
  const week = Date.now() - 7 * 86400000;
  const all = await JOB_SOURCES.jobicy().then((j) => j,
    (e) => (note("jobicy", URLS.jobicy, false, e.message), null));
  const contract = (all || []).filter((j) => j.date > week && /contract|freelance/i.test(j.type));
  if (all) note("jobicy", URLS.jobicy, true, `${all.length} fetched · ${contract.length} contract roles from the last 7 days`);
  const listed = contract
    .map((j) => ({ name: j.company, website: "", contact: "", text: `${j.title} (contract) ${j.where}`, source: j.url }));
  return [...listed, ...posts];
}

async function hackerNewsContractors() {
  const threads = await getJson("https://hn.algolia.com/api/v1/search_by_date?tags=story,author_whoishiring&hitsPerPage=6");
  const thread = threads.hits.find((h) => /who is hiring/i.test(h.title));
  if (!thread) return [];
  const found = await getJson(`https://hn.algolia.com/api/v1/search_by_date?tags=comment,story_${thread.objectID}&query=contract&hitsPerPage=50`);
  return found.hits.filter((h) => h.parent_id === Number(thread.objectID)).map((h) => ({
    name: strip(h.comment_text).split("|")[0].trim().slice(0, 80),
    website: "", contact: "", text: strip(h.comment_text),
    source: `https://news.ycombinator.com/item?id=${h.objectID}`,
  })).filter((h) => h.name && /\b(contract|contractors?|freelance)/i.test(h.text));
}

/** Reads a home page and reports only what was actually seen (or not found) there. */
export async function audit(website, note = quiet) {
  const out = { facts: [], email: "", linkedin: "" };
  let url;
  try {
    url = new URL(/^https?:/i.test(website) ? website : `https://${website}`);
    if (!/^https?:$/.test(url.protocol)) return out;
    const res = await fetch(url, { headers: UA, signal: AbortSignal.timeout(10000) });
    if (!res.ok) {
      note("Their website", url.href, false, `HTTP ${res.status}`);
      return out;
    }
    const html = (await res.text()).slice(0, 150000);
    if (res.url.startsWith("http:")) out.facts.push("the home page is served without HTTPS");
    if (!/name=["']?viewport/i.test(html)) out.facts.push("no mobile viewport tag on the home page");
    if (!/name=["']?description/i.test(html)) out.facts.push("no meta description (search results show no summary)");
    if (!/<form|book(ing| now| online| an)|appointment|reservation|calendly/i.test(html))
      out.facts.push("no contact form or online booking found on the home page");
    out.email = html.match(/mailto:([^"'?\s<>]+@[^"'?\s<>]+)/i)?.[1] || "";
    out.linkedin = html.match(/https?:\/\/(?:www\.)?linkedin\.com\/company\/[\w%-]+/i)?.[0] || "";
    // read from the same response: nothing is probed
    const missing = Object.entries({ "strict-transport-security": "HSTS", "content-security-policy": "Content-Security-Policy",
      "x-content-type-options": "X-Content-Type-Options" }).filter(([h]) => !res.headers.get(h)).map(([, name]) => name);
    if (missing.length) out.security = `the home page sends no ${missing.join(", ")} security header${missing.length > 1 ? "s" : ""}`;
    note("Their website", url.href, true, `home page read, ${out.facts.length} problems seen, ${missing.length} security headers missing`);
  } catch {
    // unreachable or blocked: that is not evidence of anything
    note("Their website", url?.href, false, "could not be reached");
  }
  return out;
}

const clean = (s) => String(s).replace(/[^\p{L}\p{N} -]/gu, "").trim(); // goes inside a query string

export async function findBusinesses(category, city, note = quiet) {
  const kind = clean(category).replace(/s$/i, "").replace(/ /g, "_"), place = clean(city);
  if (!kind || !place) throw new Error("need a business type and a city");
  // find the city first: map data often has no usable city boundary to search by name
  const geo = `https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&featureType=settlement&q=${encodeURIComponent(place)}`;
  const [hit] = await getJson(geo).catch((e) => {
    note("Nominatim (find the city)", geo, false, e.message);
    throw e;
  });
  note("Nominatim (find the city)", geo, Boolean(hit), hit ? `found ${place}` : `no city called ${place}`);
  if (!hit) throw new Error(`cannot find a city called ${place}`);
  const [south, north, west, east] = hit.boundingbox;
  const query = `[out:json][timeout:25];nwr[~"^(amenity|shop|office|craft|healthcare|leisure|tourism)$"~"^${kind}$",i]` +
    `(${south},${west},${north},${east});out tags 200;`;
  let last;
  for (const server of ["https://overpass-api.de", "https://overpass.kumi.systems", "https://overpass.private.coffee"]) {
    const seen = `${server}/api/interpreter?data=${encodeURIComponent(query)}`;
    try {
      const d = await getJson(`${server}/api/interpreter`, { method: "POST", body: new URLSearchParams({ data: query }) });
      const usable = (d.elements || []).map((e) => e.tags || {}).filter((t) => t.name).map((t) => ({
        name: t.name,
        website: t.website || t["contact:website"] || "",
        contact: [t.email || t["contact:email"], t.phone || t["contact:phone"]].filter(Boolean).join(" · "),
      })).filter((b) => b.website || b.contact);
      note("Overpass (map search)", seen, true, `${(d.elements || []).length} map entries · ${usable.length} with a name and a way to reach them`);
      return usable;
    } catch (e) {
      note("Overpass (map search)", seen, false, e.message);
      last = e;
    }
  }
  throw last;
}

export function findCompetitors(idea, note = quiet) {
  const q = encodeURIComponent(idea.slice(0, 80)), shown = encodeURIComponent(redact(idea.slice(0, 80)));
  const report = (name, url, promise) => promise.then(
    (found) => (note(name, url, true, `${found.length} similar results`), found),
    (e) => {
      note(name, url, false, e.message);
      throw e;
    });
  return collect([
    report("Hacker News search", `https://hn.algolia.com/?q=${shown}`,
      getJson(`https://hn.algolia.com/api/v1/search?tags=story&hitsPerPage=8&query=${q}`)
        .then((d) => d.hits.map((h) => `HN (${h.points} points): ${h.title} ${h.url || ""}`))),
    report("GitHub search", `https://github.com/search?type=repositories&s=stars&q=${shown}`,
      getJson(`https://api.github.com/search/repositories?per_page=8&sort=stars&q=${q}`)
        .then((d) => d.items.map((r) => `GitHub (${r.stargazers_count} stars): ${r.full_name}: ${r.description || ""}`))),
  ]);
}

/** What people are building and paying for right now: Hacker News launches, Y Combinator, TrustMRR verified revenue. */
export async function findIdeas(note = quiet, now = Date.now()) {
  const out = [];
  const read = async (name, page, work) => {
    try {
      const found = await work();
      note(name, page, true, `${found.length} products read`);
      out.push(...found);
    } catch (e) {
      note(name, page, false, e.message);
    }
  };
  await read("Hacker News launches", "https://news.ycombinator.com/show", async () =>
    (await getJson(`https://hn.algolia.com/api/v1/search?tags=show_hn&hitsPerPage=15&numericFilters=points%3E60,created_at_i%3E${Math.floor(now / 1000) - 30 * 86400}`))
      .hits.map((h) => `HN launch (${h.points} points): ${strip(h.title)}`));
  await read("Y Combinator, newest batch", "https://www.ycombinator.com/companies", async () => {
    const d = new Date(now);
    const season = ["winter", "spring", "summer", "fall"][Math.floor(d.getUTCMonth() / 3)];
    const list = await getJson(`https://yc-oss.github.io/api/batches/${season}-${d.getUTCFullYear()}.json`);
    return list.slice(-20).map((c) => `YC startup: ${strip(c.name)}: ${strip(c.one_liner).slice(0, 140)}`);
  });
  await read("TrustMRR, fastest growing", "https://trustmrr.com", async () =>
    (await getJson("https://trustmrr.com/api/ai/discovery")).fastestGrowingStartups.filter((s) => s.revenue?.last30Days > 0).slice(0, 20).map((s) =>
      `TrustMRR ($${Math.round(s.revenue.last30Days)} in 30 days,${s.category || "no category"}): ${strip(s.name)}: ${strip(s.description).slice(0, 140)}`));
  return out;
}
