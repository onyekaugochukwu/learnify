import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { test } from "node:test";

import { iceServers } from "../realtime/huddles";
import { realtimeToken, verifyRealtimeToken } from "../src/lib/realtime/token";

process.env.APP_SECRET = "test-secret-0123456789";
process.env.TURN_URLS = "turn:relay.example.org:3478?transport=udp";
process.env.TURN_SECRET = "turn-secret";

const uid = "0b6f2d36-3c49-4f0e-9a43-1b2c3d4e5f60";

test("a realtime pass identifies its user", () => {
  assert.equal(verifyRealtimeToken(realtimeToken(uid)), uid);
});

test("tampered, expired or foreign passes are refused", () => {
  const t = realtimeToken(uid);
  const [, exp, sig] = t.split(".");
  assert.equal(verifyRealtimeToken(`0b6f2d36-3c49-4f0e-9a43-000000000000.${exp}.${sig}`), null, "someone else's id");
  assert.equal(verifyRealtimeToken(t.slice(0, -2) + "xx"), null, "changed signature");
  assert.equal(verifyRealtimeToken(realtimeToken(uid, -1)), null, "expired");
  assert.equal(verifyRealtimeToken("nonsense"), null);
  assert.equal(verifyRealtimeToken(undefined), null);
  process.env.APP_SECRET = "another-secret-9876543210";
  assert.equal(verifyRealtimeToken(t), null, "signed with a different secret");
  process.env.APP_SECRET = "test-secret-0123456789";
});

test("relay logins are coturn REST credentials that expire, and never contain the secret", () => {
  const servers = iceServers(uid);
  const turn = servers.find((s) => s.urls.some((u) => u.startsWith("turn:")))!;
  const [expires, who] = turn.username!.split(":");
  assert.equal(who, uid);
  assert.ok(Number(expires) > Date.now() / 1000 + 11 * 3600);
  assert.equal(turn.credential, createHmac("sha1", "turn-secret").update(turn.username!).digest("base64"));
  assert.ok(!JSON.stringify(servers).includes("turn-secret"));
});
