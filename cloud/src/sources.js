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

const URLS = {
  remotive: "https://remotive.com/api/remote-jobs?category=software-dev&limit=100",
  jobicy: "https://jobicy.com/api/v2/remote-jobs?count=50&industry=dev",
  himalayas: "https://himalayas.app/jobs/api?limit=50",
  remoteok: "https://remoteok.com/api",
  weworkremotely: "https://weworkremotely.com/categories/remote-programming-jobs.rss",
};
const BOARDS = {
  greenhouse: (c) => `https://boards-api.greenhouse.io/v1/boards/${c}/jobs`,
  lever: (c) => `https://api.lever.co/v0/postings/${c}?mode=json`,
  ashby: (c) => `https://api.ashbyhq.com/posting-api/job-board/${c}`,
};

export const JOB_SOURCES = {
  remotive: async () => (await getJson(URLS.remotive)).jobs.map((j) =>
    job(j.url, j.title, j.company_name, j.candidate_required_location, j.publication_date, j.salary, j.job_type, j.description)),
  jobicy: async () => ((await getJson(URLS.jobicy)).jobs || []).map((j) =>
    job(j.url, j.jobTitle, j.companyName, j.jobGeo, j.pubDate, "", String(j.jobType), j.jobExcerpt)),
  himalayas: async () => ((await getJson(URLS.himalayas)).jobs || []).map((j) =>
    job(j.applicationLink, j.title, j.companyName, j.locationRestrictions?.join(", ") || "worldwide", j.pubDate,
      range(j.minSalary, j.maxSalary, j.currency), j.employmentType, j.excerpt)),
  remoteok: async () => (await getJson(URLS.remoteok)).slice(1).map((j) =>
    job(j.url, j.position, j.company, j.location, j.epoch, range(j.salary_min, j.salary_max), (j.tags || []).join(" "), j.description)),
  weworkremotely: async () => {
    const xml = await getText(URLS.weworkremotely);
    return xml.split("<item>").slice(1).map((item) => {
      const tag = (n) => (item.match(new RegExp(`<${n}>([\\s\\S]*?)</${n}>`))?.[1] || "").replace(/&amp;/g, "&");
      const [company, ...title] = tag("title").split(": ");
      return job(tag("link"), title.join(": "), company, tag("region"), tag("pubDate"), "", tag("type"), tag("description"));
    });
  },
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
  return [...Object.keys(JOB_SOURCES), ...pages];
}

/** The address a job source is read from. */
export function sourceUrl(name) {
  const [kind, company] = name.split(":");
  return company ? BOARDS[kind](company) : URLS[kind];
}

export function fetchJobs(name) {
  const [kind, company] = name.split(":");
  return company ? CAREERS[kind](company) : JOB_SOURCES[kind]();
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
    note("Their website", url.href, true, `home page read, ${out.facts.length} problems seen`);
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
