import { randomInt } from "node:crypto";

// No 0/O, 1/I/L, so codes read cleanly over the phone or on paper.
export const ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";

function block(n: number) {
  let s = "";
  for (let i = 0; i < n; i++) s += ALPHABET[randomInt(ALPHABET.length)];
  return s;
}

export function generateCode(prefix = "LRN") {
  return `${prefix}-${block(4)}-${block(4)}`;
}

/** Accepts "lrn 8f3k q2zp", "LRN8F3KQ2ZP", "lrn-8f3k-q2zp" … */
export function normalizeCode(input: string) {
  const raw = input.toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (raw.length === 11 && raw.startsWith("LRN")) return `LRN-${raw.slice(3, 7)}-${raw.slice(7)}`;
  return input.trim().toUpperCase();
}

export const DAY_MS = 86_400_000;

/** Pure rule for how a redemption changes an existing access window. */
export function nextAccessWindow(
  existing: { status: "ACTIVE" | "REVOKED"; startsAt: Date; expiresAt: Date } | null,
  accessDays: number,
  now = new Date(),
) {
  if (existing && existing.status === "ACTIVE" && existing.expiresAt > now) {
    // Still active: stack the new days on top of the current end date.
    return { startsAt: existing.startsAt, expiresAt: new Date(existing.expiresAt.getTime() + accessDays * DAY_MS) };
  }
  return { startsAt: now, expiresAt: new Date(now.getTime() + accessDays * DAY_MS) };
}

