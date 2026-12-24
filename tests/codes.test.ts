import assert from "node:assert/strict";
import { test } from "node:test";
import { ALPHABET, DAY_MS, generateCode, nextAccessWindow, normalizeCode } from "../src/lib/code-utils";
import { embedUrl } from "../src/lib/video";

test("generated codes use the readable alphabet and LRN-XXXX-XXXX shape", () => {
  const seen = new Set<string>();
  for (let i = 0; i < 2000; i++) {
    const c = generateCode();
    assert.match(c, /^LRN-[A-Z0-9]{4}-[A-Z0-9]{4}$/);
    for (const ch of c.slice(4).replace("-", "")) assert.ok(ALPHABET.includes(ch), `unexpected ${ch}`);
    seen.add(c);
  }
  assert.equal(seen.size, 2000, "codes should not repeat in a small sample");
});

test("normalizeCode accepts spaces, lowercase and missing dashes", () => {
  assert.equal(normalizeCode("lrn 8f3k q2zp"), "LRN-8F3K-Q2ZP");
  assert.equal(normalizeCode("LRN8F3KQ2ZP"), "LRN-8F3K-Q2ZP");
  assert.equal(normalizeCode(" lrn-8f3k-q2zp "), "LRN-8F3K-Q2ZP");
});

test("a first redemption starts a fresh window from now", () => {
  const now = new Date("2026-12-24T10:00:00Z");
  const w = nextAccessWindow(null, 30, now);
  assert.equal(w.startsAt.getTime(), now.getTime());
  assert.equal(w.expiresAt.getTime(), now.getTime() + 30 * DAY_MS);
});

test("redeeming while still active stacks days on top of the current end date", () => {
  const now = new Date("2026-12-24T10:00:00Z");
  const started = new Date(now.getTime() - 20 * DAY_MS);
  const ends = new Date(now.getTime() + 10 * DAY_MS);
  const w = nextAccessWindow({ status: "ACTIVE", startsAt: started, expiresAt: ends }, 30, now);
  assert.equal(w.startsAt.getTime(), started.getTime());
  assert.equal(w.expiresAt.getTime(), ends.getTime() + 30 * DAY_MS);
});

test("redeeming after access ended (or was revoked) restarts from now", () => {
  const now = new Date("2026-12-24T10:00:00Z");
  const old = { startsAt: new Date(now.getTime() - 40 * DAY_MS), expiresAt: new Date(now.getTime() - 10 * DAY_MS) };
  assert.equal(nextAccessWindow({ status: "ACTIVE", ...old }, 30, now).expiresAt.getTime(), now.getTime() + 30 * DAY_MS);
  const revoked = { status: "REVOKED" as const, startsAt: old.startsAt, expiresAt: new Date(now.getTime() + 5 * DAY_MS) };
  assert.equal(nextAccessWindow(revoked, 30, now).startsAt.getTime(), now.getTime());
});

test("video links become embeddable player URLs", () => {
  assert.equal(embedUrl("YOUTUBE", "https://youtu.be/dQw4w9WgXcQ"), "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?rel=0&modestbranding=1");
  assert.equal(embedUrl("YOUTUBE", "https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=10"), "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?rel=0&modestbranding=1");
  assert.equal(embedUrl("VIMEO", "https://vimeo.com/123456789"), "https://player.vimeo.com/video/123456789");
  assert.equal(embedUrl("YOUTUBE", "javascript:alert(1)"), null);
  assert.equal(embedUrl("YOUTUBE", "not a url"), null);
});
