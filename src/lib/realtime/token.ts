import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Short-lived passes for the realtime service. The app signs "<userId>.<expires>" with APP_SECRET;
 * the realtime service checks it. Used instead of cookies so the service can live on another port
 * or subdomain. No server-only import: the realtime service uses this file too.
 */
const sign = (payload: string) => createHmac("sha256", `realtime:${process.env.APP_SECRET ?? ""}`).update(payload).digest("base64url");

export function realtimeToken(userId: string, hours = 12) {
  const payload = `${userId}.${Math.floor(Date.now() / 1000) + hours * 3600}`;
  return `${payload}.${sign(payload)}`;
}

export function verifyRealtimeToken(token: unknown): string | null {
  if (typeof token !== "string" || (process.env.APP_SECRET ?? "").length < 16) return null;
  const [userId, exp, sig] = token.split(".");
  if (!userId || !exp || !sig || !/^[0-9a-f-]{36}$/.test(userId)) return null;
  if (Number(exp) * 1000 < Date.now()) return null;
  const expected = Buffer.from(sign(`${userId}.${exp}`));
  const got = Buffer.from(sig);
  return got.length === expected.length && timingSafeEqual(got, expected) ? userId : null;
}
