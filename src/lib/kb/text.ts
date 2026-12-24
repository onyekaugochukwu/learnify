// Pure text helpers for the knowledge base (no database), ported from Accord's search-text.ts.
// Kept free of server-only imports so they're covered by unit tests.

export function splitText(text: string, maxChars = 1200, overlap = 150): string[] {
  const clean = text.replace(/\r\n/g, "\n").replace(/[ \t]+/g, " ").trim();
  if (!clean) return [];
  if (clean.length <= maxChars) return [clean];
  const chunks: string[] = [];
  let current = "";
  const flush = () => {
    const v = current.trim();
    if (v) chunks.push(v);
    current = "";
  };
  const pushLong = (paragraph: string) => {
    for (const sentence of paragraph.split(/(?<=[.!?])\s+/)) {
      if (sentence.length > maxChars) {
        flush();
        for (let i = 0; i < sentence.length; i += maxChars - overlap) chunks.push(sentence.slice(i, i + maxChars).trim());
        continue;
      }
      if (current.length + sentence.length + 1 > maxChars) {
        const tail = current.slice(Math.max(0, current.length - overlap));
        flush();
        current = tail ? `${tail} ${sentence}` : sentence;
      } else current = current ? `${current} ${sentence}` : sentence;
    }
  };
  for (const paragraph of clean.split(/\n{2,}/)) {
    if (paragraph.length > maxChars) {
      flush();
      pushLong(paragraph);
    } else if (current.length + paragraph.length + 2 > maxChars) {
      const tail = current.slice(Math.max(0, current.length - overlap));
      flush();
      current = tail ? `${tail}\n${paragraph}` : paragraph;
    } else current = current ? `${current}\n\n${paragraph}` : paragraph;
  }
  flush();
  return chunks.filter((c) => c.trim().length > 0);
}

export const STOPWORDS = new Set([
  "the", "and", "for", "are", "but", "not", "you", "all", "any", "can", "had", "her", "was", "one", "our", "out", "day", "get", "has",
  "him", "his", "how", "its", "may", "new", "now", "old", "see", "two", "who", "did", "she", "use", "way", "what", "when", "where",
  "which", "while", "with", "this", "that", "these", "those", "from", "have", "will", "your", "about", "into", "than", "then", "them",
  "they", "were", "been", "being", "does", "doing", "would", "could", "should", "there", "their", "here", "also", "just", "some",
  "such", "only", "very", "more", "most", "other", "is", "in", "to", "of", "on", "at", "an", "as", "by", "or", "it", "be", "do", "if", "so", "my", "me", "we",
]);

// Notation that keyword search can't see once symbols are dropped ("0!", "P(A|B)", "x̄").
const NOTATION: [RegExp, string][] = [
  [/\b\d+\s*!|\b[a-z]\s*!(?!=)|\bn\s*!/i, "factorial"],
  [/\bp\s*\(\s*[a-z][^()|]*\|[^()]*\)/i, "conditional probability given"],
  [/\bp\s*\(\s*z\s*[<>≤≥=]/i, "standard normal area"],
  [/x̄|\bx[\s-]?bar\b/i, "sample mean"],
  [/μ/, "population mean"],
  [/σ²|σ\^2|\bsigma squared\b/i, "variance"],
  [/σ/, "standard deviation"],
  [/\bh[0₀]\b|\bh_?0\b/i, "null hypothesis"],
  [/\br²|\br\^2|\br[\s-]squared\b/i, "coefficient determination"],
];

export function searchTerms(question: string, max = 14): string[] {
  const notation: string[] = [];
  for (const [re, words] of NOTATION) if (re.test(question)) notation.push(...words.split(" "));
  const tokens = [...notation, ...(question.toLowerCase().match(/[\p{L}\p{N}]{2,}/gu) ?? [])];
  const out: string[] = [];
  for (const t of tokens) {
    if (STOPWORDS.has(t) || out.includes(t)) continue;
    out.push(t);
    if (out.length >= max) break;
  }
  return out;
}

/** A Postgres to_tsquery string that matches any of the terms (letters and digits only, so it can't be malformed). */
export function tsQuery(question: string): string | null {
  const terms = searchTerms(question)
    .map((t) => t.normalize("NFKD").replace(/[^\p{L}\p{N}]/gu, ""))
    .filter((t) => t.length >= 2);
  return terms.length ? terms.join(" | ") : null;
}

/** Reciprocal-rank fusion of keyword and vector rankings (Accord: keyword weight 0.9, K = 60). */
export function fuseRankings(keyword: (string | number)[], vector: { id: string | number; similarity: number }[], topK: number) {
  const K = 60;
  const fused = new Map<string | number, { score: number; keywordRank?: number; vectorScore?: number }>();
  keyword.forEach((id, i) => fused.set(id, { score: 0.9 / (K + i + 1), keywordRank: i + 1 }));
  vector.forEach(({ id, similarity }, i) => {
    const cur = fused.get(id) ?? { score: 0 };
    cur.score += 1 / (K + i + 1);
    cur.vectorScore = similarity;
    fused.set(id, cur);
  });
  return [...fused].sort(([, a], [, b]) => b.score - a.score).slice(0, topK).map(([id, v]) => ({ id, ...v }));
}

export function dot(a: ArrayLike<number>, b: ArrayLike<number>) {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i] * b[i];
  return s;
}

/** WebVTT / SRT transcripts (Zoom, Meet, YouTube) to timed passages of about `maxChars`. */
export function parseTranscript(raw: string, maxChars = 1000): { text: string; start: number; end: number }[] {
  const toSec = (t: string) => {
    const m = t.trim().replace(",", ".").match(/(?:(\d+):)?(\d{1,2}):(\d{2}(?:\.\d+)?)/);
    return m ? Number(m[1] ?? 0) * 3600 + Number(m[2]) * 60 + Number(m[3]) : NaN;
  };
  const cues: { text: string; start: number; end: number }[] = [];
  for (const block of raw.replace(/\r\n/g, "\n").split(/\n{2,}/)) {
    const lines = block.split("\n").filter(Boolean);
    const timing = lines.findIndex((l) => l.includes("-->"));
    if (timing < 0) continue;
    const [a, b] = lines[timing].split("-->");
    const text = lines
      .slice(timing + 1)
      .join(" ")
      .replace(/<[^>]+>/g, "")
      .trim();
    const start = toSec(a);
    if (text && Number.isFinite(start)) cues.push({ text, start, end: toSec(b.split(" ")[1] ?? b) || start });
  }
  if (cues.length === 0) return [];
  const out: { text: string; start: number; end: number }[] = [];
  let cur = { text: "", start: cues[0].start, end: cues[0].end };
  for (const c of cues) {
    if (cur.text && cur.text.length + c.text.length > maxChars) {
      out.push(cur);
      cur = { text: "", start: c.start, end: c.end };
    }
    cur.text = cur.text ? `${cur.text} ${c.text}` : c.text;
    cur.end = c.end;
  }
  if (cur.text) out.push(cur);
  return out;
}

export function formatTimestamp(seconds?: number) {
  if (seconds === undefined || !Number.isFinite(seconds)) return "";
  const t = Math.max(0, Math.round(seconds));
  const h = Math.floor(t / 3600);
  const m = Math.floor((t % 3600) / 60);
  const s = t % 60;
  return h ? `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}` : `${m}:${String(s).padStart(2, "0")}`;
}

export function htmlToText(html: string) {
  const decode = (s: string) =>
    s
      .replace(/&nbsp;/gi, " ")
      .replace(/&amp;/gi, "&")
      .replace(/&lt;/gi, "<")
      .replace(/&gt;/gi, ">")
      .replace(/&quot;/gi, '"')
      .replace(/&#0?39;|&#x27;/gi, "'");
  const title = decode(html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? "").replace(/\s+/g, " ").trim();
  const text = decode(
    html
      .replace(/<script[\s\S]*?<\/script>/gi, " ")
      .replace(/<style[\s\S]*?<\/style>/gi, " ")
      .replace(/<noscript[\s\S]*?<\/noscript>/gi, " ")
      .replace(/<(nav|footer|header)[\s\S]*?<\/\1>/gi, " ")
      .replace(/<(br|\/p|\/div|\/li|\/h[1-6]|\/tr)[^>]*>/gi, "\n")
      .replace(/<[^>]+>/g, " "),
  )
    .replace(/[ \t]+/g, " ")
    .replace(/\n\s*\n\s*\n+/g, "\n\n")
    .trim();
  return { title, text };
}

/** "Formulas › Lookups, page 3" / "Lecture 2 @ 14:05": used in citations and prompts. */
export function citationLabel(p: { title: string; sourceType: string; sourceUrl: string | null; meta: { page?: number; start?: number } }) {
  const where = [p.title];
  if (p.meta.page) where.push(`page ${p.meta.page}`);
  if (p.meta.start !== undefined) where.push(`@ ${formatTimestamp(p.meta.start)}`);
  if (p.sourceUrl && p.sourceType === "url") where.push(p.sourceUrl);
  return where.join(" · ");
}
