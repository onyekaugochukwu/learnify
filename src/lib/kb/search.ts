import "server-only";
import { and, eq, inArray, isNull, or, sql, type SQL } from "drizzle-orm";
import { db } from "@/db";
import { kbChunks, kbDocuments } from "@/db/schema";
import { embedQuery, embeddingModelId, getProvider } from "../ai/providers";
import { kbState } from "./index";
import { dot, formatTimestamp, fuseRankings, tsQuery } from "./text";

/**
 * Hybrid retrieval: Postgres full-text search + cosine similarity over stored embeddings, fused with
 * reciprocal-rank fusion (the same recipe as Accord's search engine, on Postgres instead of SQLite FTS5).
 */

export type Scope = {
  schoolId: string;
  /** The course a question is about. Its documents plus the school-wide ones are searched. */
  courseId?: string | null;
  /** Staff-only sources (answer keys, marking notes) are used for drafts, never for students. */
  includeStaffOnly?: boolean;
};

export type Passage = {
  chunkId: number;
  documentId: string;
  title: string;
  sourceType: string;
  sourceUrl: string | null;
  lessonId: string | null;
  courseId: string | null;
  fileKey: string | null;
  staffOnly: boolean;
  text: string;
  meta: { page?: number; start?: number; end?: number };
  score: number;
  keywordRank?: number;
  vectorScore?: number;
};

function scopeWhere(s: Scope): SQL {
  const parts: SQL[] = [eq(kbDocuments.schoolId, s.schoolId)];
  parts.push(s.courseId ? or(eq(kbDocuments.courseId, s.courseId), isNull(kbDocuments.courseId))! : isNull(kbDocuments.courseId));
  if (!s.includeStaffOnly) parts.push(eq(kbDocuments.staffOnly, false));
  return and(...parts)!;
}

// Vectors per scope stay in memory until the knowledge base changes (or 5 minutes pass, for other processes' writes).
type Cached = { version: number; at: number; ids: number[]; vectors: Float32Array[] };
const cache = new Map<string, Cached>();

async function scopeVectors(s: Scope, model: string) {
  const key = `${s.schoolId}|${s.courseId ?? ""}|${s.includeStaffOnly ? 1 : 0}|${model}`;
  const hit = cache.get(key);
  if (hit && hit.version === kbState.version && Date.now() - hit.at < 5 * 60_000) return hit;
  const rows = await db
    .select({ id: kbChunks.id, embedding: kbChunks.embedding })
    .from(kbChunks)
    .innerJoin(kbDocuments, eq(kbDocuments.id, kbChunks.documentId))
    .where(and(scopeWhere(s), eq(kbChunks.embeddingModel, model)));
  const entry: Cached = {
    version: kbState.version,
    at: Date.now(),
    ids: rows.map((r) => r.id),
    vectors: rows.map((r) => Float32Array.from(r.embedding ?? [])),
  };
  if (cache.size > 200) cache.clear();
  cache.set(key, entry);
  return entry;
}

export async function searchKb(question: string, scope: Scope, topK = 8): Promise<Passage[]> {
  const q = tsQuery(question);
  const keywordIds: number[] = [];
  if (q) {
    const rows = await db
      .select({ id: kbChunks.id })
      .from(kbChunks)
      .innerJoin(kbDocuments, eq(kbDocuments.id, kbChunks.documentId))
      .where(and(scopeWhere(scope), sql`${kbChunks.tsv} @@ to_tsquery('english', ${q})`))
      .orderBy(sql`ts_rank_cd(${kbChunks.tsv}, to_tsquery('english', ${q})) desc`)
      .limit(100);
    keywordIds.push(...rows.map((r) => r.id));
  }

  const vectorHits: { id: number; similarity: number }[] = [];
  const config = await getProvider(scope.schoolId, "embedding");
  if (config) {
    const [vectors, queryVec] = await Promise.all([scopeVectors(scope, embeddingModelId(config)), embedQuery(config, question)]);
    if (queryVec && vectors.ids.length) {
      const scored: { id: number; similarity: number }[] = [];
      for (let i = 0; i < vectors.ids.length; i++) {
        if (vectors.vectors[i].length !== queryVec.length) continue;
        const sim = dot(vectors.vectors[i], queryVec);
        if (sim > 0.02) scored.push({ id: vectors.ids[i], similarity: sim });
      }
      scored.sort((a, b) => b.similarity - a.similarity);
      vectorHits.push(...scored.slice(0, 100));
    }
  }

  const fused = fuseRankings(keywordIds, vectorHits, topK);
  if (fused.length === 0) return [];
  const ids = fused.map((f) => Number(f.id));
  const rows = await db
    .select({ c: kbChunks, d: kbDocuments })
    .from(kbChunks)
    .innerJoin(kbDocuments, eq(kbDocuments.id, kbChunks.documentId))
    .where(inArray(kbChunks.id, ids));
  const byId = new Map(rows.map((r) => [r.c.id, r]));
  return fused.flatMap((f) => {
    const r = byId.get(Number(f.id));
    if (!r) return [];
    return [
      {
        chunkId: r.c.id,
        documentId: r.d.id,
        title: r.d.title,
        sourceType: r.d.sourceType,
        sourceUrl: r.d.sourceUrl,
        lessonId: r.d.lessonId,
        courseId: r.d.courseId,
        fileKey: r.d.fileKey,
        staffOnly: r.d.staffOnly,
        text: r.c.text,
        meta: r.c.meta ?? {},
        score: f.score,
        keywordRank: f.keywordRank,
        vectorScore: f.vectorScore,
      },
    ];
  });
}

/** "Formulas › Lookups, page 3" / "Lecture 2 @ 14:05": used in citations and prompts. */
export function citationLabel(p: Passage) {
  const where = [p.title];
  if (p.meta.page) where.push(`page ${p.meta.page}`);
  if (p.meta.start !== undefined) where.push(`@ ${formatTimestamp(p.meta.start)}`);
  if (p.sourceUrl && p.sourceType === "url") where.push(p.sourceUrl);
  return where.join(" · ");
}
