import assert from "node:assert/strict";
import { test } from "node:test";
import { alertText, resetAlertThrottle, shouldSend } from "../src/lib/alerts-core";

test("alerts: the same error at most every 15 minutes, and at most 20 an hour", () => {
  resetAlertThrottle();
  const t = Date.parse("2026-12-25T10:00:00Z");
  assert.equal(shouldSend("app|DB down", t), true);
  assert.equal(shouldSend("app|DB down", t + 60_000), false, "a repeat a minute later is held back");
  assert.equal(shouldSend("app|DB down", t + 16 * 60_000), true, "after 15 minutes it's sent again");
  let sent = 2;
  for (let i = 0; i < 40; i++) if (shouldSend(`app|error ${i}`, t + 17 * 60_000)) sent++;
  assert.equal(sent, 20, "at most 20 in the hour");
  assert.equal(shouldSend("app|new", t + 61 * 60_000), true, "a new hour starts afresh");
});

test("alert text names the server and keeps details short", () => {
  process.env.APP_URL = "https://learn.example.com";
  const text = alertText({ source: "app", title: "Error in GET /s/[school]/learn", detail: "x".repeat(5000) });
  assert.ok(text.startsWith("⚠️ learn.example.com · app: Error in GET /s/[school]/learn"));
  assert.ok(text.length < 1700);
});

test("a backup older than 36 hours counts as stale", async () => {
  process.env.DATABASE_URL ??= "postgres://localhost/unused";
  const { backupIsStale } = await import("../src/lib/system-status");
  const now = Date.parse("2026-12-25T10:00:00Z");
  assert.equal(backupIsStale({ ok: true, at: "2026-12-25T02:00:00Z", detail: "" }, now), false);
  assert.equal(backupIsStale({ ok: true, at: "2026-12-23T02:00:00Z", detail: "" }, now), true);
  assert.equal(backupIsStale(null, now), true);
});
