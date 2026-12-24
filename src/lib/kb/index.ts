import "server-only";
import { and, asc, count, eq, isNull, ne, or, sql } from "drizzle-orm";
import { db } from "@/db";
import { courses, kbChunks, kbDocuments, lessons, modules } from "@/db/schema";
import { embedTexts, embeddingModelId, getProvider } from "../ai/providers";
import { readObject } from "../storage";
import { pdfPages } from "./extract";
import { splitText } from "./text";

export type ChunkInput = { text: string; meta?: { page?: number; start?: number; end?: number } };

const MAX_CHUNKS = 1500;
const MAX_TOTAL_CHARS = 6_000_000;

/** Bumped on every write so search caches in this process know to reload. */
const g = globalThis as unknown as { __lfyKb?: { version: number; running: Set<string>; status: Map<string, { error?: string; at: Date }> } };
export const kbState = (g.__lfyKb ??= { version: 0, running: new Set(), status: new Map() });

/**
 * Replaces a document's chunks. Embeddings are kept for chunks whose text didn't change,
 * so editing one paragraph of a lesson doesn't re-embed the whole lesson.
 */
async function writeChunks(documentId: string, schoolId: string, chunks: ChunkInput[]) {
  const clean = chunks.map((c) => ({ text: c.text.trim(), meta: c.meta ?? {} })).filter((c) => c.text.length > 0);
  if (clean.length > MAX_CHUNKS) throw new Error(`That source is too long (more than ${MAX_CHUNKS} passages). Split it into smaller files.`);
  if (clean.reduce((n, c) => n + c.text.length, 0) > MAX_TOTAL_CHARS) throw new Error("That source has too much text.");
  await db.transaction(async (tx) => {
    const old = await tx
      .select({ text: kbChunks.text, embedding: kbChunks.embedding, model: kbChunks.embeddingModel })
      .from(kbChunks)
      .where(eq(kbChunks.documentId, documentId));
    const reuse = new Map(old.filter((o) => o.embedding).map((o) => [o.text, o]));
    await tx.delete(kbChunks).where(eq(kbChunks.documentId, documentId));
    if (clean.length)
      await tx.insert(kbChunks).values(
        clean.map((c, ord) => ({
          documentId,
          schoolId,
          ord,
          text: c.text,
          meta: c.meta,
          embedding: reuse.get(c.text)?.embedding ?? null,
          embeddingModel: reuse.get(c.text)?.model ?? null,
        })),
      );
    await tx.update(kbDocuments).set({ chunkCount: clean.length, updatedAt: new Date() }).where(eq(kbDocuments.id, documentId));
  });
  kbState.version++;
}

export async function createDocument(input: {
  schoolId: string;
  courseId: string | null;
  title: string;
  sourceType: "text" | "pdf" | "url" | "transcript";
  sourceUrl?: string | null;
  fileKey?: string | null;
  fileName?: string | null;
  staffOnly?: boolean;
  createdById: string;
  chunks: ChunkInput[];
}) {
  if (!input.chunks.some((c) => c.text.trim())) throw new Error("No text was found in that source.");
  const [doc] = await db
    .insert(kbDocuments)
    .values({
      schoolId: input.schoolId,
      courseId: input.courseId,
      title: input.title.trim().slice(0, 200) || "Untitled source",
      sourceType: input.sourceType,
      sourceUrl: input.sourceUrl ?? null,
      fileKey: input.fileKey ?? null,
      fileName: input.fileName ?? null,
      staffOnly: !!input.staffOnly,
      createdById: input.createdById,
    })
    .returning();
  try {
    await writeChunks(doc.id, input.schoolId, input.chunks);
  } catch (e) {
    await db.delete(kbDocuments).where(eq(kbDocuments.id, doc.id));
    throw e;
  }
  return doc;
}

export const textChunks = (text: string): ChunkInput[] => splitText(text).map((t) => ({ text: t }));

export function pageChunks(pages: { page: number; text: string }[]): ChunkInput[] {
  return pages.flatMap((p) => splitText(p.text).map((t) => ({ text: t, meta: { page: p.page } })));
}

/* ───────── Lessons are indexed automatically ───────── */

/** The text of a lesson that the tutor may use. Quiz questions and answers are left out on purpose. */
async function lessonChunks(lesson: typeof lessons.$inferSelect): Promise<ChunkInput[]> {
  const head = `Lesson: ${lesson.title}`;
  const parts: ChunkInput[] = [];
  const add = (text: string | null | undefined, meta?: ChunkInput["meta"]) => {
    for (const t of splitText(text ?? "")) parts.push({ text: `${head}\n\n${t}`, meta });
  };
  if (lesson.type === "LIVE")
    add(`Live class${lesson.liveStartsAt ? ` on ${lesson.liveStartsAt.toISOString().slice(0, 16).replace("T", " ")} UTC` : ""}.\n\n${lesson.body ?? ""}`);
  else add(lesson.body);
  if (lesson.type === "PDF" && lesson.fileKey) {
    const bytes = await readObject(lesson.fileKey);
    if (bytes) {
      try {
        for (const p of await pdfPages(bytes)) add(p.text, { page: p.page });
      } catch (e) {
        console.warn("[kb] could not read lesson PDF", lesson.id, (e as Error).message);
      }
    }
  }
  return parts;
}

/** Rebuilds one lesson's knowledge-base document (or removes it when the lesson has no text). */
export async function indexLesson(lessonId: string) {
  const [row] = await db
    .select({ l: lessons, c: courses })
    .from(lessons)
    .innerJoin(modules, eq(modules.id, lessons.moduleId))
    .innerJoin(courses, eq(courses.id, modules.courseId))
    .where(eq(lessons.id, lessonId))
    .limit(1);
  if (!row) return;
  const chunks = await lessonChunks(row.l);
  const [existing] = await db.select().from(kbDocuments).where(eq(kbDocuments.lessonId, lessonId)).limit(1);
  if (chunks.length === 0) {
    if (existing) await db.delete(kbDocuments).where(eq(kbDocuments.id, existing.id));
    kbState.version++;
    return;
  }
  const title = `${row.c.title} › ${row.l.title}`;
  const doc =
    existing ??
    (
      await db
        .insert(kbDocuments)
        .values({ schoolId: row.c.schoolId, courseId: row.c.id, lessonId, title, sourceType: "lesson" })
        .returning()
    )[0];
  if (existing && existing.title !== title) await db.update(kbDocuments).set({ title }).where(eq(kbDocuments.id, doc.id));
  await writeChunks(doc.id, row.c.schoolId, chunks);
}

/** The course overview (title, summary, description) as its own document. */
export async function indexCourseOverview(courseId: string) {
  const [c] = await db.select().from(courses).where(eq(courses.id, courseId)).limit(1);
  if (!c) return;
  const text = [`Course: ${c.title}`, c.summary, c.description].filter(Boolean).join("\n\n");
  const [existing] = await db
    .select()
    .from(kbDocuments)
    .where(and(eq(kbDocuments.courseId, courseId), eq(kbDocuments.sourceType, "course")))
    .limit(1);
  const doc =
    existing ??
    (await db.insert(kbDocuments).values({ schoolId: c.schoolId, courseId, title: `${c.title} › About this course`, sourceType: "course" }).returning())[0];
  await writeChunks(doc.id, c.schoolId, textChunks(text));
}

/** Re-indexes every lesson of a course (the "Re-index lessons" button, and after big changes). */
export async function indexCourse(courseId: string) {
  await indexCourseOverview(courseId);
  const ls = await db
    .select({ id: lessons.id })
    .from(lessons)
    .innerJoin(modules, eq(modules.id, lessons.moduleId))
    .where(eq(modules.courseId, courseId))
    .orderBy(asc(modules.position), asc(lessons.position));
  for (const l of ls) await indexLesson(l.id);
}

/* ───────── Embeddings run in the background ───────── */

/**
 * Embeds every chunk of a school that has no vector for the current model. Runs one school at a
 * time per process; called after uploads and lesson saves, and by the hourly maintenance job.
 */
export async function embedPending(schoolId: string, budgetMs = 4 * 60_000) {
  if (kbState.running.has(schoolId)) return;
  const config = await getProvider(schoolId, "embedding");
  if (!config) return;
  const model = embeddingModelId(config);
  kbState.running.add(schoolId);
  const started = Date.now();
  try {
    while (Date.now() - started < budgetMs) {
      const batch = await db
        .select({ id: kbChunks.id, text: kbChunks.text })
        .from(kbChunks)
        .where(and(eq(kbChunks.schoolId, schoolId), or(isNull(kbChunks.embeddingModel), ne(kbChunks.embeddingModel, model))))
        .limit(32);
      if (batch.length === 0) break;
      const vectors = await embedTexts(config, batch.map((b) => b.text));
      await db.transaction(async (tx) => {
        for (let i = 0; i < batch.length; i++)
          await tx.update(kbChunks).set({ embedding: vectors[i], embeddingModel: model }).where(eq(kbChunks.id, batch[i].id));
      });
      kbState.version++;
    }
    kbState.status.set(schoolId, { at: new Date() });
  } catch (e) {
    kbState.status.set(schoolId, { at: new Date(), error: (e as Error).message });
    console.warn("[kb] embedding paused for school", schoolId, (e as Error).message);
  } finally {
    kbState.running.delete(schoolId);
  }
}

export async function embeddingProgress(schoolId: string) {
  const config = await getProvider(schoolId, "embedding");
  const [{ total }] = await db.select({ total: count() }).from(kbChunks).where(eq(kbChunks.schoolId, schoolId));
  if (!config) return { total: Number(total), done: 0, model: null as string | null };
  const [{ done }] = await db
    .select({ done: count() })
    .from(kbChunks)
    .where(and(eq(kbChunks.schoolId, schoolId), eq(kbChunks.embeddingModel, embeddingModelId(config))));
  return { total: Number(total), done: Number(done), model: embeddingModelId(config) };
}

/** Schools that have text still waiting for embeddings (for the maintenance job). */
export async function schoolsWithPendingEmbeddings() {
  const rows = await db.execute<{ school_id: string }>(sql`select distinct school_id from kb_chunks where embedding_model is null limit 200`);
  return rows.rows.map((r) => r.school_id);
}
