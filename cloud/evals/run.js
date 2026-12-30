// Scores the real prompts against real providers. Uses the keys in your shell, for example:
//   $env:GROQ_API_KEY = Read-Host "groq key"; node evals/run.js
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { available, call, parseJson } from "../src/llm.js";
import { prompts } from "../src/prompts.js";
import { CASES, PROFILE } from "./cases.js";

const env = { ...process.env, PROFILE };
const file = new URL("results.json", import.meta.url);
const before = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : {};
const providers = available(env);
if (!providers.length) {
  console.error("No provider keys in this shell. Set at least one, for example GROQ_API_KEY.");
  process.exit(2);
}

const after = { ...before };
let regressed = false;
for (const p of providers) {
  const passed = [];
  const failed = [];
  for (const c of CASES) {
    try {
      const { text } = await call(env, p, [{ role: "system", content: prompts[c.prompt](env) }, { role: "user", content: c.user }], 2500);
      (c.check(c.text ? text : parseJson(text)) ? passed : failed).push(c.name);
    } catch (e) {
      failed.push(`${c.name} (${e.message})`);
    }
    await new Promise((r) => setTimeout(r, 2500)); // stay inside free rate limits
  }
  const lost = (before[p.name] || []).filter((name) => !passed.includes(name));
  regressed ||= lost.length > 0;
  after[p.name] = passed;
  console.log(`${p.name}: ${passed.length}/${CASES.length} passed`);
  for (const f of failed) console.log(`  failed: ${f}`);
  for (const l of lost) console.log(`  REGRESSION: ${l}`);
}
// a worse run never overwrites the baseline; delete results.json to reset it on purpose
if (!regressed) writeFileSync(file, `${JSON.stringify(after, null, 2)}\n`);
process.exit(regressed ? 1 : 0);
