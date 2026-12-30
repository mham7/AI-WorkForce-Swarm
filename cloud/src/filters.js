// Your mandatory job rules that need no AI, so they cost no tokens and cannot be argued with.
export const ROLE = /engineer|developer|programmer|software|devops|sysadmin|\bai\b|\bml\b|\bllm|\brag\b|claude|anthropic|agentic|chatbot|prompt|python|fastapi|\.net|c#|node|next\.?js|react|typescript|javascript|automation|full.?stack|(back|front).?end|\bweb\b|wordpress|mobile app|android|\bios\b|database|\bsql\b|\bdata\b|cloud|\bqa\b|\btester\b|tech(nical)? support|\bit support\b|help ?desk|cyber/i;
// work a client may post as a one-off project
const SERVICE = /seo|\bcrm\b|security|soc ?2|iso ?27001|pen(etration)? ?test|questionnaire|website|web ?app|automation|chatbot|\bsaas\b|integration|dashboard/i;
const CONTRACT = /\bcontract(or)?\b|\bfreelance/i;
export const MAX_AGE_DAYS = 14;
const TOO_SENIOR = /\b(staff|principal|director|head of|vp|architect)\b/i;
const OPEN = /world|anywhere|global|pakistan|\basia\b|apac|not stated|^remote$/i;
const UNPAID = /\bunpaid\b|volunteer|equity[- ]only/i;
export const WANTED = {
  react: /react|next\.?js/i,
  ai: /\bai\b|\bllm|\brag\b|agent|machine learning|gen(erative)? ?ai|voice/i,
  freelance: /freelance|contract/i,
};

export const openToYou = (j) => OPEN.test(j.where.trim());

/** Why a job is turned away, or "" if it passes. */
export function rejected(j, filter = "", now = Date.now()) {
  const all = `${j.title} ${j.type} ${j.text}`;
  if (!/^https:\/\//.test(j.url) || !j.company.trim()) return "no link or company";
  if (!(j.date >= now - MAX_AGE_DAYS * 86400000)) return `older than ${MAX_AGE_DAYS} days`;
  // contract work for another region is kept (and marked), unless it is an office job on a company's own page
  const remoteContract = CONTRACT.test(`${j.title} ${j.type}`) && (!j.careers || /remote/i.test(j.where));
  if (!openToYou(j) && !remoteContract) return "location not open to you";
  const about = j.broad ? `${j.title} ${j.text}` : j.title;
  if (!ROLE.test(about) && !(j.project && SERVICE.test(about))) return "not a tech role";
  if (TOO_SENIOR.test(j.title)) return "too senior";
  if (UNPAID.test(all)) return "unpaid";
  const wanted = WANTED[filter] ? WANTED[filter].test(all) : !filter || all.toLowerCase().includes(filter);
  return wanted ? "" : `not "${filter}"`;
}

export const eligible = (j, filter, now) => !rejected(j, filter, now);

export const jobKey = (j) => `${j.company}|${j.title}`.toLowerCase().replace(/\s+/g, " ");
