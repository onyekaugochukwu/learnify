import assert from "node:assert/strict";
import { test } from "node:test";
import { markCitations, renderRich } from "../src/lib/ai/render";
import { sourceList } from "../src/lib/ai/sources";
import { toView } from "../src/lib/ai/tutor-view";

test("maths renders with KaTeX and Markdown still works around it", () => {
  const html = renderRich("The mean is \\(\\bar{x} = \\frac{1}{n}\\sum x_i\\) and **bold**.\n\n\\[ s^2 = \\frac{\\sum (x_i-\\bar x)^2}{n-1} \\]");
  assert.match(html, /class="katex"/);
  assert.match(html, /katex-display/);
  assert.match(html, /<strong>bold<\/strong>/);
  assert.ok(!html.includes("@@MATH"));
});

test("AI answers can't inject scripts, through Markdown or through maths", () => {
  const html = renderRich('<script>alert(1)</script><img src=x onerror=alert(1)> [x](javascript:alert(1)) \\(\\href{javascript:alert(1)}{click}\\)');
  assert.ok(!/<script/i.test(html));
  assert.ok(!/onerror/i.test(html));
  assert.ok(!/href\s*=\s*["']?javascript:/i.test(html), "no javascript: links");
  assert.ok(!/<a\b/i.test(html), "no links at all from this input");
});

test("a dollar amount is not treated as maths", () => {
  const html = renderRich("It costs $5 and $10.");
  assert.ok(!html.includes("katex"));
});

test("citation markers become labels", () => {
  assert.equal(markCitations("<p>See [S1] and [W2].</p>"), '<p>See <sup class="cite">S1</sup> and <sup class="cite">W2</sup>.</p>');
});

test("sources are numbered and carry pages and times", () => {
  const p = (over: object) => ({ chunkId: 1, documentId: "d", title: "Course › Lesson", sourceType: "pdf", sourceUrl: null, lessonId: null, courseId: "c", fileKey: "kb/x.pdf", staffOnly: false, text: "Some text", meta: {}, score: 1, ...over });
  const { citations, context } = sourceList([p({ meta: { page: 3 } }), p({ sourceType: "transcript", fileKey: null, meta: { start: 845 } })], [{ title: "Docs", url: "https://docs.example.org", content: "Web text" }]);
  assert.deepEqual(citations.map((c) => c.label), ["S1", "S2", "W1"]);
  assert.match(context, /\[S1\] Course › Lesson · page 3/);
  assert.match(context, /\[S2\] Course › Lesson · @ 14:05/);
  assert.match(context, /\[W1\] Docs — https:\/\/docs\.example\.org/);
});

test("a student's message is shown as plain text, never HTML", () => {
  const v = toView({ id: "1", role: "student", body: "<b>hi</b>\nthere", citations: [], createdAt: new Date(), authorName: null, escalation: null }, "acme", "course");
  assert.equal(v.html, "&lt;b&gt;hi&lt;/b&gt;<br>there");
});

test("citations link to the lesson, the PDF page, or the web page", () => {
  const v = toView(
    {
      id: "2",
      role: "tutor",
      body: "Answer [S1] [S2] [W1]",
      citations: [
        { label: "S1", kind: "kb", title: "Course › Lookups", lessonId: "L1", excerpt: "" },
        { label: "S2", kind: "kb", title: "Slides", fileKey: "kb/s/c/slides.pdf", page: 4, excerpt: "" },
        { label: "W1", kind: "web", title: "Docs", url: "https://docs.example.org/x", excerpt: "" },
      ],
      createdAt: new Date(),
      authorName: null,
      escalation: null,
    },
    "acme",
    "sheets",
  );
  assert.deepEqual(v.citations.map((c) => c.href), ["/s/acme/learn/sheets/L1", "/api/files/kb/s/c/slides.pdf#page=4", "https://docs.example.org/x"]);
  assert.equal(v.citations[0].title, "Lookups");
});
