import { lookup } from "node:dns/promises";
import { isIP } from "node:net";

/**
 * Guards outgoing requests to addresses that school admins type in (provider base URLs, web pages
 * for the knowledge base). On a shared platform those must not reach the server's own network.
 * Set AI_ALLOW_PRIVATE_URLS=true to allow self-hosted models (Ollama, LM Studio) on the same machine.
 */
export const allowPrivateUrls = () => process.env.AI_ALLOW_PRIVATE_URLS === "true";

export function isPrivateAddress(ip: string): boolean {
  const v = ip.toLowerCase().replace(/^::ffff:/, "");
  if (isIP(v) === 4) {
    const [a, b] = v.split(".").map(Number);
    return (
      a === 0 ||
      a === 10 ||
      a === 127 ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      a >= 224
    );
  }
  return v === "::" || v === "::1" || v.startsWith("fc") || v.startsWith("fd") || v.startsWith("fe80");
}

export class UrlNotAllowed extends Error {}

/** Throws UrlNotAllowed unless the URL is http(s) and resolves only to public addresses. */
export async function assertPublicUrl(raw: string) {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new UrlNotAllowed("That isn't a valid web address.");
  }
  if (!["http:", "https:"].includes(url.protocol)) throw new UrlNotAllowed("Only http and https addresses are allowed.");
  if (allowPrivateUrls()) return url;
  const host = url.hostname.replace(/^\[|\]$/g, "");
  if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") || host.endsWith(".internal"))
    throw new UrlNotAllowed("Local and private addresses aren't allowed on this server.");
  const addresses = isIP(host) ? [{ address: host }] : await lookup(host, { all: true }).catch(() => []);
  if (addresses.length === 0) throw new UrlNotAllowed(`Couldn't find the server ${host}.`);
  if (addresses.some((a) => isPrivateAddress(a.address))) throw new UrlNotAllowed("Local and private addresses aren't allowed on this server.");
  return url;
}

/** fetch() that re-checks every redirect hop against the same rule. */
export async function safeFetch(raw: string, init: RequestInit = {}, hops = 4): Promise<Response> {
  let current = raw;
  for (let i = 0; i <= hops; i++) {
    await assertPublicUrl(current);
    const res = await fetch(current, { ...init, redirect: "manual" });
    if (res.status >= 300 && res.status < 400 && res.headers.get("location")) {
      current = new URL(res.headers.get("location")!, current).toString();
      continue;
    }
    return res;
  }
  throw new UrlNotAllowed("Too many redirects.");
}
