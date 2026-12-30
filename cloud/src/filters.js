// Your mandatory job rules that need no AI, so they cost no tokens and cannot be argued with.
const ROLE = /engineer|developer|\bai\b|\bllm|\brag\b|python|fastapi|\.net|c#|node|next\.?js|react|automation|full.?stack|back.?end|software/i;
const TOO_SENIOR = /\b(staff|principal|director|head of|vp|architect)\b/i;
const OPEN = /world|anywhere|global|pakistan|\basia\b|apac|not stated|^remote$/i;
const UNPAID = /\bunpaid\b|volunteer|equity[- ]only/i;
export const WANTED = {
  react: /react|next\.?js/i,
  ai: /\bai\b|\bllm|\brag\b|agent|machine learning|gen(erative)? ?ai|voice/i,
  freelance: /freelance|contract/i,
};

/** Why a job is turned away, or "" if it passes. */
export function rejected(j, filter = "", now = Date.now()) {
  const all = `${j.title} ${j.type} ${j.text}`;
  if (!/^https:\/\//.test(j.url) || !j.company.trim()) return "no link or company";
  if (!(j.date >= now - 7 * 86400000)) return "older than 7 days";
  if (!OPEN.test(j.where.trim())) return "location not open to you";
  if (!ROLE.test(j.title)) return "not a developer role";
  if (TOO_SENIOR.test(j.title)) return "too senior";
  if (UNPAID.test(all)) return "unpaid";
  const wanted = WANTED[filter] ? WANTED[filter].test(all) : !filter || all.toLowerCase().includes(filter);
  return wanted ? "" : `not "${filter}"`;
}

export const eligible = (j, filter, now) => !rejected(j, filter, now);

export const jobKey = (j) => `${j.company}|${j.title}`.toLowerCase().replace(/\s+/g, " ");
