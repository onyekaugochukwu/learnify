import "server-only";
import { safeFetch } from "../ai/net";
import { htmlToText } from "./text";

/** Text of each page of a PDF, extracted on the server with PDF.js (Accord did this in the browser). */
export async function pdfPages(data: Buffer): Promise<{ page: number; text: string }[]> {
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  // Run PDF.js in this thread. Importing the worker module here also makes the build include it.
  const g = globalThis as unknown as { pdfjsWorker?: unknown };
  g.pdfjsWorker ??= await import("pdfjs-dist/legacy/build/pdf.worker.mjs");
  const doc = await pdfjs.getDocument({
    data: new Uint8Array(data),
    disableFontFace: true,
    useSystemFonts: false,
    verbosity: 0,
  }).promise;
  const pages: { page: number; text: string }[] = [];
  try {
    for (let i = 1; i <= Math.min(doc.numPages, 1000); i++) {
      const page = await doc.getPage(i);
      const content = await page.getTextContent();
      let text = "";
      for (const item of content.items as { str?: string; hasEOL?: boolean }[]) {
        text += (item.str ?? "") + (item.hasEOL ? "\n" : " ");
      }
      text = text.replace(/[ \t]+/g, " ").replace(/\n\s*\n+/g, "\n\n").trim();
      if (text) pages.push({ page: i, text });
      page.cleanup();
    }
  } finally {
    await doc.destroy();
  }
  return pages;
}

/** Fetches a public web page and returns its readable text (private addresses are refused). */
export async function fetchPage(url: string): Promise<{ title: string; text: string }> {
  const res = await safeFetch(url, {
    headers: { "user-agent": "LearnifyBot/0.1 (+course knowledge base)", accept: "text/html,application/xhtml+xml,text/plain;q=0.9" },
    signal: AbortSignal.timeout(20_000),
  });
  if (!res.ok) throw new Error(`The page returned HTTP ${res.status}.`);
  const type = res.headers.get("content-type") ?? "";
  if (!/text\/html|text\/plain|application\/xhtml/i.test(type)) throw new Error("That address didn't return a web page or text.");
  let body = await res.text();
  if (body.length > 5_000_000) body = body.slice(0, 5_000_000);
  const { title, text } = /text\/plain/i.test(type) ? { title: "", text: body } : htmlToText(body);
  if (text.length < 20) throw new Error("No readable text was found at that address.");
  return { title: (title || new URL(url).hostname).slice(0, 200), text: text.slice(0, 1_500_000) };
}
