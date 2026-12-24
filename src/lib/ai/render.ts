import "server-only";
import katex from "katex";
import { renderMarkdown } from "../markdown";

/**
 * Markdown with maths, for AI answers: \( … \) inline and \[ … \] / $$ … $$ on their own line, as the
 * tutor is told to write them. Maths is cut out before Markdown runs (so _ and * inside it survive),
 * rendered by KaTeX with untrusted commands off, and put back after sanitising.
 */
export function renderRich(text: string) {
  const math: string[] = [];
  const hold = (tex: string, display: boolean) => {
    math.push(katex.renderToString(tex, { displayMode: display, throwOnError: false, trust: false, strict: "ignore", maxSize: 20, maxExpand: 200 }));
    return `@@MATH${math.length - 1}@@`;
  };
  const prepared = text
    .replace(/\\\[([\s\S]+?)\\\]/g, (_, t) => `\n\n${hold(t, true)}\n\n`)
    .replace(/\$\$([\s\S]+?)\$\$/g, (_, t) => `\n\n${hold(t, true)}\n\n`)
    .replace(/\\\(([\s\S]+?)\\\)/g, (_, t) => hold(t, false));
  return renderMarkdown(prepared).replace(/@@MATH(\d+)@@/g, (_, i) => math[Number(i)] ?? "");
}

/** Turns [S1] / [W2] markers into small superscript labels. */
export function markCitations(html: string) {
  return html.replace(/\[(S|W)(\d{1,2})\]/g, '<sup class="cite">$1$2</sup>');
}
