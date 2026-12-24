import assert from "node:assert/strict";
import { test } from "node:test";
import { pairConfig, runnerUrl } from "../src/lib/pair/config";
import { hintParts, isBase64, stripAnsi } from "../src/lib/pair/output";
import { canWrite, nextHost } from "../realtime/pair";

test("runner addresses: defaults, your own copy, turned off, and nothing but http(s)", () => {
  assert.equal(runnerUrl(undefined, "https://example.org/pycode/"), "https://example.org/pycode/");
  assert.equal(runnerUrl("https://learn.example.com/runners/pycode/", "https://x/"), "https://learn.example.com/runners/pycode/");
  assert.equal(runnerUrl("", "https://x/"), "", "empty turns the language off");
  assert.equal(runnerUrl("javascript:alert(1)", "https://x/"), "");
  assert.equal(runnerUrl("not a url", "https://x/"), "");
});

test("settings: languages come and go with their runner, and the size limit stays in range", () => {
  process.env.PAIR_R_URL = "";
  process.env.PAIR_MAX_PEOPLE = "500";
  let c = pairConfig();
  assert.deepEqual(Object.keys(c.runners).sort(), ["python", "sql"]);
  assert.equal(c.maxPeople, 100);
  process.env.PAIR_MAX_PEOPLE = "nonsense";
  delete process.env.PAIR_R_URL;
  c = pairConfig();
  assert.equal(c.maxPeople, 30);
  assert.ok(c.runners.r?.includes("/arr/"));
});

test("staff can always type and run; students only while the editor is unlocked", () => {
  assert.equal(canWrite({ studentsCanEdit: false }, { lead: true }), true);
  assert.equal(canWrite({ studentsCanEdit: true }, { lead: false }), true);
  assert.equal(canWrite({ studentsCanEdit: false }, { lead: false }), false);
  assert.equal(canWrite({ studentsCanEdit: true }, undefined), false, "not in the session");
});

test("when the host leaves, the longest-present member of staff runs the code, never a student", () => {
  const p = (userId: string, lead: boolean, joinedAt: number) => ({ userId, name: userId, lead, socketId: userId, joinedAt });
  const people = [p("host", true, 1), p("student", false, 2), p("ta-late", true, 9), p("ta-early", true, 5)];
  assert.equal(nextHost(people, "host")?.userId, "ta-early");
  assert.equal(nextHost([p("host", true, 1), p("student", false, 2)], "host"), null);
});

test("output: colour codes stripped, hint markup parsed, only plain base64 used for plots", () => {
  assert.equal(stripAnsi("\x1b[31mError\x1b[0m"), "Error");
  assert.deepEqual(hintParts("Use `len(x)` for **length**"), [
    { kind: "text", text: "Use " },
    { kind: "code", text: "len(x)" },
    { kind: "text", text: " for " },
    { kind: "bold", text: "length" },
  ]);
  assert.equal(isBase64("iVBORw0KGgo="), true);
  assert.equal(isBase64('x" onerror="alert(1)'), false);
  assert.equal(isBase64(42), false);
});
