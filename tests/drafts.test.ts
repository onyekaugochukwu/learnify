import assert from "node:assert/strict";
import { test } from "node:test";
import { forStudents } from "../src/lib/ai/drafts";

const cites = [
  { label: "S1", kind: "kb" as const, title: "Lesson", excerpt: "", staffOnly: false },
  { label: "S2", kind: "kb" as const, title: "Answer key", excerpt: "", staffOnly: true },
  { label: "S3", kind: "kb" as const, title: "Slides", excerpt: "", staffOnly: false },
];

test("staff-only sources are removed from a reply before students see it", () => {
  const { body, citations } = forStudents("Use XLOOKUP [S1] [S2]. The answer key agrees [S2].", cites);
  assert.equal(body, "Use XLOOKUP [S1]. The answer key agrees.");
  assert.deepEqual(citations.map((c) => c.label), ["S1"]);
  assert.ok(citations.every((c) => !("staffOnly" in c)));
});

test("sources the edited reply no longer mentions are dropped", () => {
  const { citations } = forStudents("I rewrote this answer myself [S3].", cites);
  assert.deepEqual(citations.map((c) => c.label), ["S3"]);
});
