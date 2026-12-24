"use server";

import { and, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { db } from "@/db";
import { courses, kbDocuments } from "@/db/schema";
import type { FormState } from "@/components/form";
import { audit } from "@/lib/audit";
import { requireUser } from "@/lib/auth";
import { hasAppSecret } from "@/lib/crypto";
import { assertPublicUrl, UrlNotAllowed } from "@/lib/ai/net";
import { getProvider, saveProvider, testProvider, type AiKind } from "@/lib/ai/providers";
import { cleanDomains } from "@/lib/ai/websearch";
import { fetchPage, pdfPages } from "@/lib/kb/extract";
import { createDocument, embedPending, indexCourse, pageChunks, textChunks } from "@/lib/kb";
import { parseTranscript } from "@/lib/kb/text";
import { deleteObject, readObject, saveUpload } from "@/lib/storage";
import { ADMIN_ROLES, effectiveRole, getSchoolBySlug, isAdminRole, isStaffRole, requireSchoolRole, schoolPath } from "@/lib/tenancy";

const NEEDS_URL = new Set(["openai", "anthropic", "deepseek", "openrouter", "groq", "together", "mistral", "ollama", "custom", "searxng"]);

/* ───────── School AI settings ───────── */

export async function saveAiProviderAction(_: FormState, fd: FormData): Promise<FormState> {
  const slug = String(fd.get("school"));
  const { school, user } = await requireSchoolRole(slug, ADMIN_ROLES);
  const kind = String(fd.get("kind")) as AiKind;
  if (!["chat", "embedding", "search"].includes(kind)) return { error: "Unknown setting." };
  const intent = String(fd.get("intent") ?? "save");
  const provider = String(fd.get("provider") ?? "off");
  const baseUrl = String(fd.get("baseUrl") ?? "").trim();
  const model = String(fd.get("model") ?? "").trim();
  const apiKey = String(fd.get("apiKey") ?? "").trim();
  const clearKey = fd.get("clearKey") === "on";
  const extra: Record<string, unknown> =
    kind === "search"
      ? { allowlist: cleanDomains(String(fd.get("allowlist") ?? "")), topK: Math.min(10, Math.max(1, Number(fd.get("topK")) || 5)) }
      : {};

  if (NEEDS_URL.has(provider) && !baseUrl) return { error: "Enter the provider's base URL." };
  if (kind === "chat" && provider !== "mock" && provider !== "off" && !model) return { error: "Enter the model name, for example gpt-4o-mini." };
  if (kind === "embedding" && ["openai", "custom"].includes(provider) && !model) return { error: "Enter the embedding model, for example text-embedding-3-small." };
  if (NEEDS_URL.has(provider) && baseUrl) {
    try {
      await assertPublicUrl(baseUrl);
    } catch (e) {
      if (e instanceof UrlNotAllowed)
        return { error: `${e.message} Self-hosted models on this server need AI_ALLOW_PRIVATE_URLS=true in the server settings.` };
      throw e;
    }
  }
  if (apiKey && !hasAppSecret()) return { error: "The server has no APP_SECRET, so API keys can't be stored safely. Ask the platform admin to set it." };

  if (intent === "test") {
    const saved = await getProvider(school.id, kind);
    const key = apiKey || (clearKey ? "" : saved?.provider === provider ? saved.apiKey : "");
    try {
      return { ok: await testProvider(kind, { provider, baseUrl, model, apiKey: key, extra }) };
    } catch (e) {
      return { error: `Test failed: ${(e as Error).message}` };
    }
  }

  await saveProvider(school.id, kind, { provider, baseUrl, model, apiKey, clearKey, extra });
  await audit({ schoolId: school.id, actorId: user.id, action: `ai.${kind}`, summary: `set the ${kind === "chat" ? "AI model" : kind === "embedding" ? "embedding model" : "web search"} to ${provider}${model ? ` (${model})` : ""}` });
  if (kind === "embedding") after(() => embedPending(school.id));
  revalidatePath(schoolPath(slug, "/admin/ai"));
  return { ok: "Saved." };
}

export async function embedNowAction(fd: FormData) {
  const slug = String(fd.get("school"));
  const { school } = await requireSchoolRole(slug, ADMIN_ROLES);
  after(() => embedPending(school.id));
  revalidatePath(schoolPath(slug, "/admin/ai"));
}

/* ───────── Course knowledge base ───────── */

/** Course editors (admins, or the course's instructor) manage its sources. `courseId` "shared" = school-wide (admins only). */
async function requireKbEditor(slug: string, courseId: string) {
  const school = await getSchoolBySlug(slug);
  const user = await requireUser();
  if (!school) throw new Error("School not found.");
  const role = await effectiveRole(school, user);
  if (!isStaffRole(role)) throw new Error("You can't change this knowledge base.");
  if (courseId === "shared") {
    if (!isAdminRole(role)) throw new Error("Only school admins can change school-wide sources.");
    return { school, user, course: null };
  }
  const [course] = await db.select().from(courses).where(and(eq(courses.id, courseId), eq(courses.schoolId, school.id))).limit(1);
  if (!course) throw new Error("Course not found.");
  if (!isAdminRole(role) && course.instructorId !== user.id) throw new Error("You can only change courses you teach.");
  return { school, user, course };
}

const kbPath = (slug: string, courseId: string) => schoolPath(slug, `/admin/courses/${courseId}/knowledge`);

export async function addKbSourceAction(_: FormState, fd: FormData): Promise<FormState> {
  const slug = String(fd.get("school"));
  const courseId = String(fd.get("courseId"));
  let ctx;
  try {
    ctx = await requireKbEditor(slug, courseId);
  } catch (e) {
    return { error: (e as Error).message };
  }
  const { school, user, course } = ctx;
  const type = String(fd.get("type"));
  const wantsShared = courseId === "shared" || fd.get("shared") === "on";
  if (wantsShared && courseId !== "shared") {
    try {
      await requireKbEditor(slug, "shared");
    } catch (e) {
      return { error: (e as Error).message };
    }
  }
  const target = wantsShared ? null : course!.id;
  const staffOnly = fd.get("staffOnly") === "on";
  let title = String(fd.get("title") ?? "").trim();
  let uploadedKey: string | null = null;
  try {
    if (type === "text") {
      const text = String(fd.get("text") ?? "");
      if (!title) return { error: "Give the source a title." };
      if (text.trim().length < 20) return { error: "Paste at least a few sentences." };
      await createDocument({ schoolId: school.id, courseId: target, title, sourceType: "text", staffOnly, createdById: user.id, chunks: textChunks(text) });
    } else if (type === "url") {
      const url = String(fd.get("url") ?? "").trim();
      const page = await fetchPage(url);
      await createDocument({ schoolId: school.id, courseId: target, title: title || page.title, sourceType: "url", sourceUrl: url, staffOnly, createdById: user.id, chunks: textChunks(page.text) });
    } else if (type === "pdf") {
      const file = fd.get("file") as File | null;
      const up = await saveUpload(file, `kb/${school.id}/${target ?? "shared"}`, { types: ["application/pdf"], maxMb: 50 });
      if (!up) return { error: "Choose a PDF file." };
      uploadedKey = up.key;
      const pages = await pdfPages((await readObject(up.key))!);
      if (pages.length === 0) return { error: "No text was found in that PDF. Scanned pages need to be typed up or run through OCR first." };
      await createDocument({
        schoolId: school.id,
        courseId: target,
        title: title || up.name.replace(/\.pdf$/i, ""),
        sourceType: "pdf",
        fileKey: up.key,
        fileName: up.name,
        staffOnly,
        createdById: user.id,
        chunks: pageChunks(pages),
      });
      uploadedKey = null;
    } else if (type === "transcript") {
      const file = fd.get("file") as File | null;
      if (!file || file.size === 0) return { error: "Choose a .vtt or .srt transcript file." };
      if (file.size > 10 * 1024 * 1024) return { error: "That transcript is too large (max 10 MB)." };
      const cues = parseTranscript(await file.text());
      if (cues.length === 0) return { error: "That file doesn't look like a .vtt or .srt transcript." };
      await createDocument({
        schoolId: school.id,
        courseId: target,
        title: title || file.name.replace(/\.(vtt|srt|txt)$/i, ""),
        sourceType: "transcript",
        staffOnly,
        createdById: user.id,
        chunks: cues.map((c) => ({ text: c.text, meta: { start: c.start, end: c.end } })),
      });
    } else return { error: "Choose a kind of source." };
  } catch (e) {
    if (uploadedKey) await deleteObject(uploadedKey);
    return { error: (e as Error).message };
  }
  await audit({ schoolId: school.id, actorId: user.id, action: "kb.added", summary: `added “${title || type}” to the ${course ? `${course.title} ` : "school-wide "}knowledge base` });
  after(() => embedPending(school.id));
  revalidatePath(kbPath(slug, courseId));
  return { ok: "Added. Search can use it now; meaning-based search catches up in the background." };
}

export async function deleteKbDocumentAction(fd: FormData) {
  const slug = String(fd.get("school"));
  const courseId = String(fd.get("courseId"));
  const { school, user } = await requireKbEditor(slug, courseId);
  const [doc] = await db.select().from(kbDocuments).where(and(eq(kbDocuments.id, String(fd.get("documentId"))), eq(kbDocuments.schoolId, school.id)));
  if (!doc || doc.lessonId || doc.sourceType === "course") return; // lesson documents follow their lessons
  if (doc.courseId === null) await requireKbEditor(slug, "shared");
  await db.delete(kbDocuments).where(eq(kbDocuments.id, doc.id));
  await deleteObject(doc.fileKey);
  await audit({ schoolId: school.id, actorId: user.id, action: "kb.deleted", summary: `removed “${doc.title}” from the knowledge base` });
  revalidatePath(kbPath(slug, courseId));
}

export async function reindexCourseAction(fd: FormData) {
  const slug = String(fd.get("school"));
  const courseId = String(fd.get("courseId"));
  const { school, course } = await requireKbEditor(slug, courseId);
  if (!course) return;
  await indexCourse(course.id);
  after(() => embedPending(school.id));
  revalidatePath(kbPath(slug, courseId));
}
