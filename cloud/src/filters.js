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

export function eligible(j, filter = "", now = Date.now()) {
  const all = `${j.title} ${j.type} ${j.text}`;
  const wanted = WANTED[filter] ? WANTED[filter].test(all) : !filter || all.toLowerCase().includes(filter);
  return /^https:\/\//.test(j.url) && Boolean(j.company.trim()) && j.date >= now - 7 * 86400000 &&
    OPEN.test(j.where.trim()) && ROLE.test(j.title) && !TOO_SENIOR.test(j.title) && !UNPAID.test(all) && wanted;
}

export const jobKey = (j) => `${j.company}|${j.title}`.toLowerCase().replace(/\s+/g, " ");
