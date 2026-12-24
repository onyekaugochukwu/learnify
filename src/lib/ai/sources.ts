import type { Citation } from "@/db/schema";
import type { Passage } from "../kb/search";
import { citationLabel } from "../kb/text";
import type { WebResult } from "./websearch";

/** Numbered sources for a prompt ([S1] course material, [W1] web) and the citations shown with the answer. */
export function sourceList(passages: Passage[], web: WebResult[]) {
  const citations: Citation[] = [];
  const lines: string[] = [];
  const snippet = (s: string) => (s.length > 280 ? `${s.slice(0, 277).trimEnd()}…` : s);
  passages.forEach((p, i) => {
    const label = `S${i + 1}`;
    citations.push({ label, kind: "kb", title: p.title, url: p.sourceType === "url" ? p.sourceUrl : null, lessonId: p.lessonId, fileKey: p.fileKey, page: p.meta.page, start: p.meta.start, excerpt: snippet(p.text) });
    lines.push(`[${label}] ${citationLabel(p)}\n${p.text}`);
  });
  web.forEach((w, i) => {
    const label = `W${i + 1}`;
    citations.push({ label, kind: "web", title: w.title, url: w.url, excerpt: snippet(w.content) });
    lines.push(`[${label}] ${w.title} — ${w.url}\n${w.content}`);
  });
  return { citations, context: lines.join("\n\n") };
}

export const MATH_FORMAT_RULE =
  "Write maths in LaTeX: inline as \\( ... \\), and formulas on their own line as \\[ ... \\]. Never use single $ signs for maths, and never put maths in code blocks.";
