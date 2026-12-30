// Everything shown on the page goes through these.
export const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const out = (href, label) => `<a href="${href}" target="_blank" rel="noreferrer noopener">${label}</a>`;
export const linked = (v) => esc(v).replace(/https:\/\/(?:(?!&#)[^\s<])+/g, (u) => out(u, u));
/** A link with its own label; plain text if the address is not a web address. */
export const anchor = (url, label) => (/^https?:\/\//i.test(url || "") ? out(esc(url), esc(label)) : esc(label));
