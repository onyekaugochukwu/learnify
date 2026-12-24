import "server-only";
import { safeFetch } from "./net";
import type { ProviderConfig } from "./providers";

/** Web search for AI answers (Tavily, Brave or SearXNG), ported from Accord's ai/websearch.ts. */

export type WebResult = { title: string; url: string; content: string };

export function cleanDomains(value: unknown): string[] {
  const list = Array.isArray(value) ? value : typeof value === "string" ? value.split(/[\s,]+/) : [];
  const out = list
    .filter((v): v is string => typeof v === "string")
    .map((v) => v.trim().toLowerCase().replace(/^https?:\/\//, "").replace(/[/?#].*$/, "").replace(/^www\./, ""))
    .filter((v) => /^[a-z0-9.-]+\.[a-z]{2,}$/.test(v));
  return [...new Set(out)].slice(0, 30);
}

function allowedHost(url: string, allow: string[]) {
  if (!allow.length) return true;
  try {
    const u = new URL(url);
    if (!["http:", "https:"].includes(u.protocol)) return false;
    const host = u.hostname.toLowerCase();
    return allow.some((d) => host === d || host.endsWith(`.${d}`));
  } catch {
    return false;
  }
}

export async function webSearch(c: ProviderConfig, query: string, { throwOnError = false } = {}): Promise<WebResult[]> {
  const allow = cleanDomains(c.extra.allowlist);
  const limit = Math.min(Math.max(Math.round(Number(c.extra.topK ?? 5)) || 5, 1), 10);
  const signal = AbortSignal.timeout(12_000);
  const clip = (s?: string) => (s ?? "").slice(0, 1200);
  try {
    if (c.provider === "tavily") {
      const res = await safeFetch(`${c.baseUrl || "https://api.tavily.com"}/search`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ api_key: c.apiKey, query, max_results: limit, include_answer: false, include_domains: allow }),
        signal,
      });
      if (!res.ok) throw new Error(`Search provider error ${res.status}`);
      const data = (await res.json()) as { results?: { title?: string; url?: string; content?: string }[] };
      return (data.results ?? []).filter((r) => r.url && allowedHost(r.url, allow)).slice(0, limit).map((r) => ({ title: r.title || r.url!, url: r.url!, content: clip(r.content) }));
    }
    if (c.provider === "brave") {
      const url = new URL(`${c.baseUrl || "https://api.search.brave.com"}/res/v1/web/search`);
      url.searchParams.set("q", allow.length ? `${query} ${allow.map((d) => `site:${d}`).join(" OR ")}` : query);
      url.searchParams.set("count", String(limit));
      const res = await safeFetch(url.toString(), { headers: { Accept: "application/json", "X-Subscription-Token": c.apiKey }, signal });
      if (!res.ok) throw new Error(`Search provider error ${res.status}`);
      const data = (await res.json()) as { web?: { results?: { title?: string; url?: string; description?: string }[] } };
      return (data.web?.results ?? []).filter((r) => r.url && allowedHost(r.url, allow)).slice(0, limit).map((r) => ({ title: r.title || r.url!, url: r.url!, content: clip(r.description) }));
    }
    if (c.provider === "searxng") {
      if (!c.baseUrl) throw new Error("Enter your SearXNG address.");
      const url = new URL(`${c.baseUrl.replace(/\/+$/, "")}/search`);
      url.searchParams.set("q", query);
      url.searchParams.set("format", "json");
      const res = await safeFetch(url.toString(), { signal });
      if (!res.ok) throw new Error(`Search provider error ${res.status}`);
      const data = (await res.json()) as { results?: { title?: string; url?: string; content?: string }[] };
      return (data.results ?? []).filter((r) => r.url && allowedHost(r.url, allow)).slice(0, limit).map((r) => ({ title: r.title || r.url!, url: r.url!, content: clip(r.content) }));
    }
    return [];
  } catch (error) {
    if (throwOnError) throw error;
    console.warn("[ai] web search failed:", (error as Error).message);
    return [];
  }
}
