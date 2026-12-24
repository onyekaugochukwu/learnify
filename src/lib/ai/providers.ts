import "server-only";
import { createHash } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { aiProviders } from "@/db/schema";
import { decryptSecret, encryptSecret } from "../crypto";
import { BUILTIN_MODEL, builtinEmbed } from "./local-embed";
import { safeFetch } from "./net";
import { PROVIDER_IDS } from "./presets";

/** Ported from Accord's ai/providers.ts, with per-school rows in Postgres instead of per-workspace SQLite. */

export type AiKind = "chat" | "embedding" | "search";
export type ChatMessage = { role: "user" | "assistant"; content: string };
export type ChatResult = { text: string; tokensIn: number; tokensOut: number; model: string };
export type ProviderConfig = {
  schoolId: string;
  kind: AiKind;
  provider: string;
  baseUrl: string;
  model: string;
  apiKey: string;
  extra: Record<string, unknown>;
};

export class AiError extends Error {}

export const estimateTokens = (s: string) => Math.ceil(s.length / 4);

/** Embeddings a school uses until an admin chooses: built-in in the Docker image, otherwise keyword search only. */
export const defaultEmbeddings = (): "builtin" | "off" => (process.env.DEFAULT_EMBEDDINGS === "builtin" ? "builtin" : "off");

async function row(schoolId: string, kind: AiKind) {
  const [r] = await db.select().from(aiProviders).where(and(eq(aiProviders.schoolId, schoolId), eq(aiProviders.kind, kind))).limit(1);
  return r ?? null;
}

/** The working configuration, or null when this kind is off / not set up. */
export async function getProvider(schoolId: string, kind: AiKind): Promise<ProviderConfig | null> {
  const r = await row(schoolId, kind);
  if (kind === "embedding") {
    const choice = r?.provider ?? defaultEmbeddings();
    if (choice === "off") return null;
    if (choice === "builtin") return { schoolId, kind, provider: "builtin", baseUrl: "", model: BUILTIN_MODEL, apiKey: "", extra: {} };
  }
  if (!r || r.provider === "off") return null;
  return { schoolId, kind, provider: r.provider, baseUrl: r.baseUrl.replace(/\/+$/, ""), model: r.model, apiKey: decryptSecret(r.apiKeyEnc), extra: r.extra ?? {} };
}

/** What the settings page may show: never the key itself. */
export async function providerSummary(schoolId: string, kind: AiKind) {
  const r = await row(schoolId, kind);
  if (!r) {
    if (kind === "embedding") return { provider: defaultEmbeddings() as string, baseUrl: "", model: defaultEmbeddings() === "builtin" ? BUILTIN_MODEL : "", hasKey: false, extra: {} as Record<string, unknown>, isDefault: true };
    return null;
  }
  return { provider: r.provider, baseUrl: r.baseUrl, model: r.model, hasKey: !!r.apiKeyEnc, extra: r.extra ?? {}, isDefault: false };
}

export async function saveProvider(
  schoolId: string,
  kind: AiKind,
  input: { provider: string; baseUrl: string; model: string; apiKey?: string; clearKey?: boolean; extra?: Record<string, unknown> },
) {
  if (!PROVIDER_IDS.has(input.provider)) throw new AiError(`Unknown provider: ${input.provider}`);
  const existing = await row(schoolId, kind);
  let apiKeyEnc = existing?.apiKeyEnc ?? null;
  if (input.apiKey?.trim()) apiKeyEnc = encryptSecret(input.apiKey.trim());
  else if (input.clearKey) apiKeyEnc = null;
  const values = {
    provider: input.provider,
    baseUrl: input.baseUrl.trim().replace(/\/+$/, ""),
    model: input.model.trim(),
    apiKeyEnc,
    extra: input.extra ?? {},
    updatedAt: new Date(),
  };
  await db
    .insert(aiProviders)
    .values({ schoolId, kind, ...values })
    .onConflictDoUpdate({ target: [aiProviders.schoolId, aiProviders.kind], set: values });
}

const join = (base: string, path: string) => `${base.replace(/\/+$/, "")}${path}`;

async function readError(res: Response) {
  const text = (await res.text().catch(() => "")).replace(/\s+/g, " ").slice(0, 300);
  return text || res.statusText;
}

function anthropicUrl(base: string, path: string) {
  const b = base.replace(/\/+$/, "");
  return b.endsWith("/v1") ? `${b}${path}` : `${b}/v1${path}`;
}

export async function listModels(c: { provider: string; baseUrl: string; apiKey: string }): Promise<string[]> {
  if (c.provider === "mock") return ["mock-chat", "mock-embed-256"];
  if (c.provider === "builtin") return [BUILTIN_MODEL];
  if (c.provider === "off") return [];
  if (!c.baseUrl) throw new AiError("Enter the provider's base URL.");
  if (c.provider === "anthropic") {
    const res = await safeFetch(anthropicUrl(c.baseUrl, "/models"), {
      headers: { "x-api-key": c.apiKey, "anthropic-version": "2023-06-01" },
      signal: AbortSignal.timeout(20_000),
    });
    if (!res.ok) throw new AiError(`Provider error ${res.status}: ${await readError(res)}`);
    const data = (await res.json()) as { data?: { id: string }[] };
    return (data.data ?? []).map((m) => m.id);
  }
  const res = await safeFetch(join(c.baseUrl, "/models"), {
    headers: c.apiKey ? { Authorization: `Bearer ${c.apiKey}` } : {},
    signal: AbortSignal.timeout(20_000),
  });
  if (!res.ok) throw new AiError(`Provider error ${res.status}: ${await readError(res)}`);
  const data = (await res.json()) as { data?: { id?: string }[]; models?: { name?: string; id?: string }[] };
  const ids = (data.data ?? []).map((m) => m.id).filter((x): x is string => !!x);
  return ids.length ? ids : (data.models ?? []).map((m) => m.name || m.id || "").filter(Boolean);
}

export async function chatComplete(c: ProviderConfig, system: string, messages: ChatMessage[], maxTokens = 1200): Promise<ChatResult> {
  if (c.provider === "mock") {
    const q = ([...messages].reverse().find((m) => m.role === "user")?.content ?? "").split("\n\n--- COURSE MATERIAL ---")[0].replace(/^Student's question:\n/, "");
    const text =
      `**Demo answer.** This is the mock provider, used for testing. With a real model, the answer to ` +
      `"${q.slice(0, 200)}" would be written here from the course material [S1].`;
    return { text, tokensIn: estimateTokens(system + q), tokensOut: estimateTokens(text), model: "mock-chat" };
  }
  if (!c.baseUrl) throw new AiError("The chat model's base URL isn't set.");
  if (c.provider === "anthropic") {
    const res = await safeFetch(anthropicUrl(c.baseUrl, "/messages"), {
      method: "POST",
      headers: { "content-type": "application/json", "x-api-key": c.apiKey, "anthropic-version": "2023-06-01" },
      body: JSON.stringify({ model: c.model, max_tokens: maxTokens, temperature: 0.2, system, messages }),
      signal: AbortSignal.timeout(120_000),
    });
    if (!res.ok) throw new AiError(`AI provider error ${res.status}: ${await readError(res)}`);
    const data = (await res.json()) as { content?: { type: string; text?: string }[]; usage?: { input_tokens?: number; output_tokens?: number }; model?: string };
    const text = (data.content ?? []).filter((b) => b.type === "text").map((b) => b.text ?? "").join("\n").trim();
    if (!text) throw new AiError("The AI provider returned an empty answer.");
    return { text, tokensIn: data.usage?.input_tokens ?? estimateTokens(system), tokensOut: data.usage?.output_tokens ?? estimateTokens(text), model: data.model || c.model };
  }
  const res = await safeFetch(join(c.baseUrl, "/chat/completions"), {
    method: "POST",
    headers: { "content-type": "application/json", ...(c.apiKey ? { Authorization: `Bearer ${c.apiKey}` } : {}) },
    body: JSON.stringify({ model: c.model, temperature: 0.2, max_tokens: maxTokens, messages: [{ role: "system", content: system }, ...messages] }),
    signal: AbortSignal.timeout(120_000),
  });
  if (!res.ok) throw new AiError(`AI provider error ${res.status}: ${await readError(res)}`);
  const data = (await res.json()) as { choices?: { message?: { content?: string } }[]; usage?: { prompt_tokens?: number; completion_tokens?: number }; model?: string };
  const text = data.choices?.[0]?.message?.content?.trim();
  if (!text) throw new AiError("The AI provider returned an empty answer.");
  return { text, tokensIn: data.usage?.prompt_tokens ?? estimateTokens(system), tokensOut: data.usage?.completion_tokens ?? estimateTokens(text), model: data.model || c.model };
}

/** Deterministic token-hash vectors: lets the whole pipeline run in tests without a model. */
export function mockEmbed(text: string, dim = 256): number[] {
  const v = new Array<number>(dim).fill(0);
  for (const token of text.toLowerCase().match(/[\p{L}\p{N}_]+/gu) ?? []) {
    const h = createHash("sha256").update(token).digest();
    v[h.readUInt32LE(0) % dim] += h[4] % 2 === 0 ? 1 : -1;
  }
  const n = Math.hypot(...v) || 1;
  return v.map((x) => x / n);
}

export const embeddingModelId = (c: ProviderConfig) => (c.provider === "mock" ? "mock-embed-256" : `${c.provider}:${c.model}`);

/** `query: true` for a search question (bge embeds questions with a prefix). Vectors come back scaled to length 1. */
export async function embedTexts(c: ProviderConfig, texts: string[], { query = false } = {}): Promise<number[][]> {
  if (!texts.length) return [];
  if (c.provider === "mock") return texts.map((t) => mockEmbed(t));
  if (c.provider === "builtin") return builtinEmbed(texts, { query });
  if (!c.baseUrl || !c.model) throw new AiError("The embedding model isn't fully set up.");
  const res = await safeFetch(join(c.baseUrl, "/embeddings"), {
    method: "POST",
    headers: { "content-type": "application/json", ...(c.apiKey ? { Authorization: `Bearer ${c.apiKey}` } : {}) },
    body: JSON.stringify({ model: c.model, input: texts }),
    signal: AbortSignal.timeout(90_000),
  });
  if (!res.ok) throw new AiError(`Embedding provider error ${res.status}: ${await readError(res)}`);
  const data = (await res.json()) as { data?: { embedding?: number[]; index?: number }[] };
  const vectors = [...(data.data ?? [])].sort((a, b) => (a.index ?? 0) - (b.index ?? 0)).map((r) => r.embedding ?? []);
  if (vectors.length !== texts.length || vectors.some((v) => !v.length)) throw new AiError("The embedding provider returned an unexpected reply.");
  return vectors.map((v) => {
    const n = Math.hypot(...v) || 1;
    return v.map((x) => x / n);
  });
}

export async function embedQuery(c: ProviderConfig, text: string): Promise<number[] | null> {
  try {
    return (await embedTexts(c, [text], { query: true }))[0] ?? null;
  } catch (e) {
    console.warn("[ai] query embedding failed:", (e as Error).message);
    return null;
  }
}

/** "Test connection": lists models and, for embeddings, embeds one sentence. */
export async function testProvider(kind: AiKind, c: Omit<ProviderConfig, "schoolId" | "kind">) {
  if (kind === "search") {
    const { webSearch } = await import("./websearch");
    const results = await webSearch({ ...c, schoolId: "", kind, extra: { ...c.extra, topK: 3 } }, "photosynthesis", { throwOnError: true });
    return `Connected. The test search returned ${results.length} result${results.length === 1 ? "" : "s"}.`;
  }
  if (kind === "embedding") {
    if (c.provider === "off") return "Embeddings are off: search uses keywords only.";
    const [v] = await embedTexts({ ...c, schoolId: "", kind }, ["connection test"]);
    return `Connected. ${c.provider === "builtin" ? "The built-in model is ready" : c.model} (${v?.length ?? 0} dimensions).`;
  }
  const models = await listModels(c);
  const reply = await chatComplete({ ...c, schoolId: "", kind }, "Reply with the single word: ready", [{ role: "user", content: "Say ready." }], 10);
  const known = models.length ? ` ${models.length} models available${c.model && !models.includes(c.model) ? `, but “${c.model}” isn't one of them` : ""}.` : "";
  return `Connected. ${reply.model} replied.${known}`;
}

export async function aiSummaries(schoolId: string) {
  const [chat, embedding, search] = await Promise.all([
    providerSummary(schoolId, "chat"),
    providerSummary(schoolId, "embedding"),
    providerSummary(schoolId, "search"),
  ]);
  return { chat, embedding, search };
}
