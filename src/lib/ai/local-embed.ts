import "server-only";
// The built-in embedding model: BAAI bge-small-en-v1.5 (English, 384 dimensions, int8 ONNX, about 34 MB),
// run on this server's CPU with onnxruntime. Nothing leaves the server and there is no API key.
// Ported from Accord's ai/local-embed.ts.
//
// Files are downloaded once, on first use, into MODEL_CACHE_DIR (a Docker volume).
// EMBED_MODEL_DIR points at files placed by hand instead (offline servers);
// EMBED_MODEL_URL changes where they're downloaded from (a mirror).
import { createWriteStream, existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { encode, loadTokenizer, type Tok } from "./tokenizer";

export const BUILTIN_MODEL = "bge-small-en-v1.5";
const QUERY_PREFIX = "Represent this sentence for searching relevant passages: ";
const FILES = [
  { name: "tokenizer.json", remote: "tokenizer.json", min: 100_000 },
  { name: "model_quantized.onnx", remote: "onnx/model_quantized.onnx", min: 10_000_000 },
];

const modelDir = () =>
  process.env.EMBED_MODEL_DIR || join(/* turbopackIgnore: true */ resolve(/* turbopackIgnore: true */ process.env.MODEL_CACHE_DIR || "./models"), BUILTIN_MODEL);
const modelUrl = () => (process.env.EMBED_MODEL_URL || `https://huggingface.co/Xenova/${BUILTIN_MODEL}/resolve/main`).replace(/\/+$/, "");

export type BuiltinState =
  | { state: "not-downloaded" }
  | { state: "downloading"; received: number; total: number | null }
  | { state: "loading" }
  | { state: "ready" }
  | { state: "error"; error: string };

const g = globalThis as unknown as { __lfyEmbed?: { status: BuiltinState } };
const shared = (g.__lfyEmbed ??= { status: { state: "not-downloaded" } });

export const builtinStatus = (): BuiltinState =>
  shared.status.state === "not-downloaded" && FILES.every((f) => existsSync(join(/* turbopackIgnore: true */ modelDir(), f.name))) ? { state: "ready" } : shared.status;

let downloading: Promise<void> | null = null;
async function ensureFiles(): Promise<string> {
  const dir = modelDir();
  if (FILES.every((f) => existsSync(join(/* turbopackIgnore: true */ dir, f.name)))) return dir;
  if (process.env.EMBED_MODEL_DIR) throw new Error(`model files not found in ${dir}`);
  downloading ??= (async () => {
    mkdirSync(dir, { recursive: true });
    for (const f of FILES) {
      const dest = join(/* turbopackIgnore: true */ dir, f.name);
      if (existsSync(dest)) continue;
      const res = await fetch(`${modelUrl()}/${f.remote}`, { signal: AbortSignal.timeout(15 * 60_000) });
      if (!res.ok || !res.body) throw new Error(`could not download ${f.name}: HTTP ${res.status}`);
      shared.status = { state: "downloading", received: 0, total: Number(res.headers.get("content-length")) || null };
      const part = `${dest}.part`;
      const body = Readable.fromWeb(res.body as never);
      body.on("data", (c: Buffer) => {
        if (shared.status.state === "downloading") shared.status.received += c.length;
      });
      await pipeline(body, createWriteStream(part));
      if (statSync(part).size < f.min) {
        rmSync(part, { force: true });
        throw new Error(`${f.name} downloaded incompletely`);
      }
      renameSync(part, dest);
    }
  })().finally(() => {
    downloading = null;
  });
  await downloading;
  return dir;
}

type Ort = typeof import("onnxruntime-node");
type Loaded = { ort: Ort; session: import("onnxruntime-node").InferenceSession; tok: Tok };
let loaded: Promise<Loaded> | null = null;
function model() {
  loaded ??= (async () => {
    try {
      const dir = await ensureFiles();
      shared.status = { state: "loading" };
      const ort = await import("onnxruntime-node");
      const threads = Math.max(1, Math.min(4, Number(process.env.EMBED_THREADS) || 2));
      const session = await ort.InferenceSession.create(join(/* turbopackIgnore: true */ dir, "model_quantized.onnx"), {
        intraOpNumThreads: threads,
        interOpNumThreads: 1,
        graphOptimizationLevel: "all",
      });
      const tok = loadTokenizer(readFileSync(join(/* turbopackIgnore: true */ dir, "tokenizer.json"), "utf8"));
      shared.status = { state: "ready" };
      return { ort, session, tok };
    } catch (error) {
      shared.status = { state: "error", error: (error as Error).message };
      loaded = null;
      throw error;
    }
  })();
  return loaded;
}

// One batch at a time: embedding is CPU work, and queueing keeps searches from piling up behind uploads.
let queue: Promise<unknown> = Promise.resolve();
const serial = <T,>(fn: () => Promise<T>): Promise<T> => {
  const p = queue.then(fn, fn);
  queue = p.catch(() => undefined);
  return p;
};

export async function builtinEmbed(texts: string[], { query = false } = {}): Promise<number[][]> {
  if (!texts.length) return [];
  const { ort, session, tok } = await model();
  const out: number[][] = [];
  for (let i = 0; i < texts.length; i += 16) {
    const batch = texts.slice(i, i + 16).map((t) => encode(tok, query ? QUERY_PREFIX + t : t));
    out.push(
      ...(await serial(async () => {
        const len = Math.max(...batch.map((b) => b.length));
        const ids = new BigInt64Array(batch.length * len);
        const mask = new BigInt64Array(batch.length * len);
        batch.forEach((b, r) =>
          b.forEach((id, c) => {
            ids[r * len + c] = BigInt(id);
            mask[r * len + c] = 1n;
          }),
        );
        const shape = [batch.length, len];
        const feeds: Record<string, import("onnxruntime-node").Tensor> = {
          input_ids: new ort.Tensor("int64", ids, shape),
          attention_mask: new ort.Tensor("int64", mask, shape),
        };
        if (session.inputNames.includes("token_type_ids"))
          feeds.token_type_ids = new ort.Tensor("int64", new BigInt64Array(batch.length * len), shape);
        const result = await session.run(feeds);
        const hidden = result[session.outputNames[0]];
        const dim = hidden.dims[2];
        const data = hidden.data as Float32Array;
        // bge uses the [CLS] vector, scaled to length 1
        return batch.map((_, r) => {
          const v = Array.from(data.subarray(r * len * dim, r * len * dim + dim));
          const n = Math.hypot(...v) || 1;
          return v.map((x) => x / n);
        });
      })),
    );
  }
  return out;
}
