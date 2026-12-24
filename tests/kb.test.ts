import assert from "node:assert/strict";
import { test } from "node:test";
import { isPrivateAddress, assertPublicUrl } from "../src/lib/ai/net";
import { encode, loadTokenizer, basicTokens } from "../src/lib/ai/tokenizer";
import { dot, fuseRankings, htmlToText, parseTranscript, searchTerms, splitText, tsQuery } from "../src/lib/kb/text";

test("splitText keeps short text whole and splits long text with overlap", () => {
  assert.deepEqual(splitText("  A short note.  "), ["A short note."]);
  const para = Array.from({ length: 40 }, (_, i) => `Sentence number ${i} explains one idea about lookups.`).join(" ");
  const chunks = splitText(`${para}\n\n${para}`, 600, 100);
  assert.ok(chunks.length > 3);
  assert.ok(chunks.every((c) => c.length <= 700));
});

test("tsQuery drops stopwords and symbols, so it can't produce malformed queries", () => {
  assert.equal(tsQuery("What is the difference between VLOOKUP and XLOOKUP?"), "difference | between | vlookup | xlookup");
  assert.equal(tsQuery("the and for"), null);
  assert.equal(tsQuery("it's (a) 'quote' & | ! :*"), "quote");
  assert.ok(searchTerms("what is x̄ here").includes("mean"), "notation becomes words");
});

test("rank fusion favours passages found by both keyword and meaning", () => {
  const fused = fuseRankings([1, 2, 3], [{ id: 3, similarity: 0.8 }, { id: 9, similarity: 0.7 }], 4);
  assert.equal(fused[0].id, 3);
  assert.deepEqual(new Set(fused.map((f) => f.id)), new Set([1, 2, 3, 9]));
  assert.equal(dot([0.6, 0.8], [0.6, 0.8]).toFixed(6), "1.000000");
});

test("VTT and SRT transcripts become timed passages", () => {
  const vtt = "WEBVTT\n\n00:00:01.000 --> 00:00:04.000\nHello and welcome.\n\n00:01:05.500 --> 00:01:09.000\n<v Ada>Pivot tables summarise data.";
  const out = parseTranscript(vtt);
  assert.equal(out.length, 1);
  assert.equal(out[0].start, 1);
  assert.match(out[0].text, /welcome\. Pivot tables summarise data\./);
  const srt = "1\n00:02:00,000 --> 00:02:03,000\nFirst cue\n\n2\n01:00:00,000 --> 01:00:02,000\nLater cue";
  const s = parseTranscript(srt, 10);
  assert.equal(s.length, 2);
  assert.equal(s[1].start, 3600);
});

test("htmlToText keeps the readable text and title", () => {
  const { title, text } = htmlToText("<html><title>Mean &amp; median</title><script>x()</script><nav>menu</nav><p>The mean</p><p>adds up</p></html>");
  assert.equal(title, "Mean & median");
  assert.match(text, /The mean\s*\n\s*adds up/);
  assert.ok(!text.includes("x()") && !text.includes("menu"));
});

test("WordPiece tokenizer splits words into known pieces", () => {
  const tok = loadTokenizer(JSON.stringify({ model: { vocab: { "[PAD]": 0, "[UNK]": 1, "[CLS]": 2, "[SEP]": 3, look: 4, "##up": 5, "##s": 6, ",": 7, cafe: 8 } } }));
  assert.deepEqual(encode(tok, "Lookups, CAFÉ zzz"), [2, 4, 5, 6, 7, 8, 1, 3]);
  assert.deepEqual(basicTokens("Hello,World"), ["hello", ",", "world"]);
});

test("private network addresses are recognised", () => {
  for (const ip of ["127.0.0.1", "10.1.2.3", "172.20.0.5", "192.168.1.1", "169.254.169.254", "100.64.0.1", "::1", "fd00::1", "::ffff:10.0.0.1"])
    assert.ok(isPrivateAddress(ip), ip);
  for (const ip of ["8.8.8.8", "104.18.2.1", "2606:4700::1111"]) assert.ok(!isPrivateAddress(ip), ip);
});

test("provider URLs on the server's own network are refused", async () => {
  delete process.env.AI_ALLOW_PRIVATE_URLS;
  for (const url of ["http://localhost:11434/v1", "http://169.254.169.254/latest", "http://10.0.0.5/", "file:///etc/passwd", "http://db:5432x"])
    await assert.rejects(assertPublicUrl(url), url);
  process.env.AI_ALLOW_PRIVATE_URLS = "true";
  await assertPublicUrl("http://localhost:11434/v1");
  delete process.env.AI_ALLOW_PRIVATE_URLS;
});

test("API keys round-trip through encryption and need the same secret", async () => {
  process.env.APP_SECRET = "test-secret-0123456789";
  const { encryptSecret, decryptSecret } = await import("../src/lib/crypto");
  const enc = encryptSecret("sk-live-abc");
  assert.ok(enc.startsWith("v1.") && !enc.includes("sk-live"));
  assert.equal(decryptSecret(enc), "sk-live-abc");
  process.env.APP_SECRET = "a-different-secret-xyz";
  assert.equal(decryptSecret(enc), "");
});
