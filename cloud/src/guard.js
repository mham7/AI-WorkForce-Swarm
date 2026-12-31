// Guardrails. Pure functions: what may go into a model, and what may come out of one.
const INJECTION = /(ignore|disregard|forget)\b.{0,30}\b(instruction|prompt|rules?)|system prompt|you are now|<\/?\s*(data|system|assistant)\b[^>]*>/gi;
const EMAIL = /[\w.+-]+@[\w-]+\.[\w.-]+/g;
const PHONE = /\+\d[\d\s().-]{7,}\d|\b0\d{2,4}[\s-]?\d{3,4}[\s-]?\d{3,4}\b/g;
const LINK = /(https?:\/\/|www\.)[^\s)>"']+/gi;
const SECRET = /\b(AIza|AQ\.|sk-|gsk_|csk-|nvapi-|ghp_|github_pat_|re_)[\w.-]{12,}|\b\d{8,10}:[\w-]{30,}/g;

/** Text from the internet: it cannot close the data block or pose as instructions. */
export const untrusted = (text) => String(text ?? "").replace(INJECTION, "[removed]");

/** For our own code, where an address or a long number must survive untouched. */
export const secretsOnly = (text) => String(text ?? "").replace(SECRET, "[secret]");

/** Nothing sent to a model needs contact details or keys. */
export const redact = (text) => String(text ?? "").replace(SECRET, "[secret]").replace(EMAIL, "[email]").replace(PHONE, "[phone]");

export const str = (v, max) => (typeof v === "string" ? v.replace(SECRET, "").trim().slice(0, max) : "");

export const score = (v) => Math.min(100, Math.max(0, Math.round(Number(v)) || 0));

/** Model-written messages may only carry links and addresses that come from you (your profile). */
export function cleanMessage(text, allowed = "", max = 1200) {
  const keep = (found) => (allowed.includes(found.replace(/[.,;]+$/, "")) ? found : "[removed]");
  return str(text, max).replace(LINK, keep).replace(EMAIL, keep);
}

/** Claims a draft must never make: they would be invented. */
export const BOASTS = /guarantee|#1|number one|\b\d+\s?%|\b\d+\+? (clients|customers|companies|businesses)\b|award[- ]winning/i;

export function checkRoute(d) {
  const action = ["jobs", "leads", "research", "answer"].includes(d?.action) ? d.action : "answer";
  return { action, query: str(d?.query, 40).toLowerCase(), category: str(d?.category, 40), city: str(d?.city, 40),
    idea: str(d?.idea, 600), reply: str(d?.reply, 1500) };
}
