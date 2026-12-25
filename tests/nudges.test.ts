import assert from "node:assert/strict";
import { test } from "node:test";
import { DEFAULT_NUDGE_BODY, daysText, fillTemplate, unknownPlaceholders } from "../src/lib/nudge-template";
import { prefToken, unsubscribeUrl, verifyPrefToken } from "../src/lib/email-prefs";

process.env.APP_SECRET = "test-secret-0123456789";
process.env.DATABASE_URL ??= "postgres://localhost/unused";
const m = "0b6f2d36-3c49-4f0e-9a43-1b2c3d4e5f60";

test("nudge templates fill in the learner's details and flag typos", () => {
  const out = fillTemplate("Hi {first_name}, {progress} of {course}. {nope}", { first_name: "Ngozi", progress: "40%", course: "Spreadsheets" });
  assert.equal(out, "Hi Ngozi, 40% of Spreadsheets. {nope}", "unknown placeholders stay visible");
  assert.deepEqual(unknownPlaceholders("{first_name} {firstname} {nope} {nope}"), ["firstname", "nope"]);
  assert.deepEqual(unknownPlaceholders(DEFAULT_NUDGE_BODY), [], "the default wording only uses real placeholders");
  assert.equal(fillTemplate("{course}", { course: "Use {first_name} here" }), "Use {first_name} here", "values aren't filled in twice");
  assert.deepEqual([0, 1, 6].map(daysText), ["less than a day", "1 day", "6 days"]);
});

test("unsubscribe links are signed per membership and email type", () => {
  const t = prefToken(m, "nudges");
  assert.ok(verifyPrefToken(m, "nudges", t));
  assert.equal(verifyPrefToken(m, "digest", t), false, "a nudges link can't stop the digest");
  assert.equal(verifyPrefToken("0b6f2d36-3c49-4f0e-9a43-000000000000", "nudges", t), false, "someone else's membership");
  assert.equal(verifyPrefToken(m, "nudges", t.slice(0, -1) + (t.endsWith("A") ? "B" : "A")), false);
  assert.equal(verifyPrefToken(m, "admin", t), false);
  assert.match(unsubscribeUrl("https://learn.example.com", m, "digest"), /^https:\/\/learn\.example\.com\/unsubscribe\?m=.+&k=digest&t=.+$/);
});

test("digest time: the set weekday at or after the hour, in the app's timezone", async () => {
  const { isDigestTime } = await import("../src/lib/digest-time");
  const mon = { day: 1, hour: 7 };
  assert.equal(isDigestTime(new Date("2026-12-28T06:30:00Z"), "Africa/Lagos", mon), true, "07:30 Monday in Lagos");
  assert.equal(isDigestTime(new Date("2026-12-28T05:30:00Z"), "Africa/Lagos", mon), false, "06:30 is too early");
  assert.equal(isDigestTime(new Date("2026-12-27T23:30:00Z"), "Africa/Lagos", mon), false, "00:30 Monday is before 07:00");
  assert.equal(isDigestTime(new Date("2026-12-29T08:00:00Z"), "Africa/Lagos", mon), false, "Tuesday");
});

test("a learner nudged in the last 3 days is skipped", async () => {
  const { recentlyNudged } = await import("../src/lib/nudge-template");
  const now = Date.parse("2026-12-25T12:00:00Z");
  assert.equal(recentlyNudged({ lastNudgedAt: new Date(now - 2 * 86_400_000) }, now), true);
  assert.equal(recentlyNudged({ lastNudgedAt: new Date(now - 4 * 86_400_000) }, now), false);
  assert.equal(recentlyNudged({ lastNudgedAt: null }, now), false);
});

test("WhatsApp links need the full international number", async () => {
  const { cleanWhatsapp, whatsappLink } = await import("../src/lib/whatsapp");
  assert.equal(cleanWhatsapp("+234 803 123 4567"), "2348031234567");
  assert.equal(cleanWhatsapp("(234) 803-123-4567"), "2348031234567");
  assert.equal(cleanWhatsapp("0803 123 4567"), null, "local format needs the country code");
  assert.equal(cleanWhatsapp("12345"), null);
  assert.equal(cleanWhatsapp(""), null);
  assert.equal(whatsappLink("+2348031234567", 'Renew "Excel" & more'), "https://wa.me/2348031234567?text=Renew%20%22Excel%22%20%26%20more");
  assert.equal(whatsappLink(null, "x"), null);
});
