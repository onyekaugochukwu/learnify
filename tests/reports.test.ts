import assert from "node:assert/strict";
import { test } from "node:test";
import { bucketFor, csvCell, filterQuery, fmtDuration, parseFilters, toCsv } from "../src/lib/reports/filters";

const now = new Date("2026-12-24T12:00:00Z");
const DAY = 86_400_000;

test("ranges: presets, buckets, and bad input falls back to 30 days", () => {
  const f = parseFilters({ range: "90d" }, now);
  assert.equal(Math.round((now.getTime() - f.from.getTime()) / DAY), 90);
  assert.equal(f.bucket, "week");
  assert.equal(parseFilters({ range: "7d" }, now).bucket, "day");
  assert.equal(parseFilters({ range: "12m" }, now).bucket, "month");
  const bad = parseFilters({ range: "forever", course: "x' or 1=1", batch: ["a"] }, now);
  assert.equal(bad.range, "30d");
  assert.equal(bad.courseId, null, "only uuids are accepted as filters");
  assert.equal(bad.batchId, null);
  assert.equal(bucketFor(new Date(0), new Date(31 * DAY)), "day");
  assert.equal(bucketFor(new Date(0), new Date(32 * DAY)), "week");
});

test("custom dates: inclusive end, never in the future, at most two years, and they round-trip", () => {
  const f = parseFilters({ range: "custom", from: "2026-11-01", to: "2026-11-30" }, now);
  assert.equal(f.from.toISOString(), "2026-11-01T00:00:00.000Z");
  assert.equal(f.to.toISOString(), "2026-11-30T23:59:59.999Z");
  assert.equal(parseFilters({ range: "custom", from: "2026-12-01", to: "2027-06-01" }, now).to.getTime(), now.getTime());
  const long = parseFilters({ range: "custom", from: "2015-01-01", to: "2026-12-01" }, now);
  assert.ok(long.to.getTime() - long.from.getTime() <= 731 * DAY);
  const back = parseFilters(Object.fromEntries(new URLSearchParams(filterQuery(f))), now);
  assert.equal(back.from.toISOString(), f.from.toISOString());
  assert.equal(back.to.toISOString(), f.to.toISOString());
});

test("CSV: quoting, and no spreadsheet formulas from learner names", () => {
  assert.equal(csvCell('Okafor, "Ada"'), '"Okafor, ""Ada"""');
  assert.equal(csvCell("=HYPERLINK(\"http://x\")"), "\"'=HYPERLINK(\"\"http://x\"\")\"");
  assert.equal(csvCell("+234 80"), "'+234 80");
  assert.equal(csvCell("@me"), "'@me");
  assert.equal(csvCell(-12), "-12", "negative numbers stay numbers");
  assert.equal(csvCell(null), "");
  assert.equal(toCsv(["a", "b"], [[1, "x\ny"]]), 'a,b\r\n1,"x\ny"\r\n');
});

test("durations read naturally", () => {
  assert.equal(fmtDuration(0), "—");
  assert.equal(fmtDuration(30), "under a minute");
  assert.equal(fmtDuration(45 * 60), "45 min");
  assert.equal(fmtDuration(3600 * 38 + 38 * 60), "38 h 38 min");
  assert.equal(fmtDuration(7200), "2 h");
  assert.equal(fmtDuration(7199), "2 h", "never '1 h 60 min'");
  assert.equal(fmtDuration(3600 + 59 * 60 + 40), "2 h");
});

test("insights: the biggest drop needs a real fall and enough learners; frequent words skip filler", async () => {
  process.env.DATABASE_URL ??= "postgres://localhost/unused";
  const { biggestDrop, topTerms } = await import("../src/lib/reports/insights");
  const l = (id: string, completed: number) => ({ lessonId: id, title: id, type: "TEXT", module: "m", opened: 0, completed, avgSeconds: null, comments: 0 });
  assert.equal(biggestDrop([l("a", 40), l("b", 36), l("c", 20), l("d", 18)], 42), "c");
  assert.equal(biggestDrop([l("a", 40), l("b", 36), l("c", 33)], 42), null, "small dips aren't flagged");
  assert.equal(biggestDrop([l("a", 2), l("b", 0)], 2), null, "too few learners to tell");
  assert.deepEqual(topTerms(["Please explain VLOOKUP", "VLOOKUP returns #N/A", "help with pivot tables", "What is a pivot table?"]), ["pivot", "vlookup"]);
  assert.deepEqual(topTerms(["one odd question"]), []);
});

test("learner streak: today or yesterday keeps it alive; a gap ends it", async () => {
  const { streakFrom } = await import("../src/lib/reports/learner");
  assert.equal(streakFrom(["2026-12-22", "2026-12-23", "2026-12-24"], "2026-12-24"), 3);
  assert.equal(streakFrom(["2026-12-22", "2026-12-23"], "2026-12-24"), 2, "not studied yet today");
  assert.equal(streakFrom(["2026-12-20", "2026-12-22"], "2026-12-24"), 0);
  assert.equal(streakFrom([], "2026-12-24"), 0);
});

test("learner pace: lessons a week needed before access ends", async () => {
  const { paceFor } = await import("../src/lib/reports/learner");
  assert.deepEqual(paceFor(6, 14, 4), { needed: 3, onTrack: true });
  assert.deepEqual(paceFor(6, 7, 2), { needed: 6, onTrack: false });
  assert.deepEqual(paceFor(0, 3, 0), { needed: 0, onTrack: true });
  assert.equal(paceFor(3, 0, 0).needed, 21, "last day: everything in a day");
});

test("periods before tracking began are blank", async () => {
  const { beforeTracking } = await import("../src/lib/reports/filters");
  const since = new Date("2026-09-05T10:00:00Z");
  assert.equal(beforeTracking("2026-08-01", "month", since), true);
  assert.equal(beforeTracking("2026-09-01", "month", since), false, "the month tracking began has partial data");
  assert.equal(beforeTracking("2026-09-04", "day", since), true);
  assert.equal(beforeTracking("2026-09-05", "day", since), false);
  assert.equal(beforeTracking("2026-09-01", "week", null), true);
});
