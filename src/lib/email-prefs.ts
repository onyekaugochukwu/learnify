import { createHmac, timingSafeEqual } from "node:crypto";

/** Signed links to stop an email type for one school membership, without signing in. */
export type EmailKind = "nudges" | "digest";

const sign = (membershipId: string, kind: EmailKind) =>
  createHmac("sha256", `email-prefs:${process.env.APP_SECRET ?? ""}`).update(`${membershipId}:${kind}`).digest("base64url").slice(0, 32);

export function prefToken(membershipId: string, kind: EmailKind) {
  return sign(membershipId, kind);
}

export function verifyPrefToken(membershipId: string, kind: string, token: string): kind is EmailKind {
  if ((kind !== "nudges" && kind !== "digest") || !/^[0-9a-f-]{36}$/.test(membershipId) || typeof token !== "string") return false;
  const want = Buffer.from(sign(membershipId, kind));
  const got = Buffer.from(token);
  return want.length === got.length && timingSafeEqual(want, got);
}

export function unsubscribeUrl(appUrl: string, membershipId: string, kind: EmailKind) {
  const q = new URLSearchParams({ m: membershipId, k: kind, t: prefToken(membershipId, kind) });
  return `${appUrl}/unsubscribe?${q}`;
}
