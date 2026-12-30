// The graders themselves, offline.
import { test } from "node:test";
import assert from "node:assert/strict";
import { prompts } from "../src/prompts.js";
import { CASES } from "../evals/cases.js";

test("every case has a prompt, and a useless reply fails it", () => {
  assert.equal(new Set(CASES.map((c) => c.name)).size, CASES.length);
  for (const c of CASES) {
    assert.ok(prompts[c.prompt]({}), c.name);
    const useless = c.text ? "ok" : { action: "nope" };
    assert.equal(c.check(useless), false, c.name);
  }
});
