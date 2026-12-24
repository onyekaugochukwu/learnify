"use server";

import { randomUUID } from "node:crypto";
import { and, asc, eq, gt, lt, desc, max } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { embedPending, indexCourse, indexLesson } from "@/lib/kb";
import { redirect } from "next/navigation";
import { z } from "zod";
import { db } from "@/db";
import { attachments, courses, lessons, modules, quizQuestions, type Course, type LessonType } from "@/db/schema";
import type { FormState } from "@/components/form";
import { audit } from "@/lib/audit";
import { requireUser } from "@/lib/auth";
import { fromLocalInput, slugify } from "@/lib/format";
import { deleteObject, saveUpload } from "@/lib/storage";
import { getSchoolBySlug, effectiveRole, isAdminRole, isStaffRole, schoolPath } from "@/lib/tenancy";
import { notFound } from "next/navigation";

const hex = /^#[0-9a-fA-F]{6}$/;

/** Admins can edit any course in their school; instructors only their own. */
async function requireCourseEditor(courseId: string) {
  const user = await requireUser();
  const [course] = await db.select().from(courses).where(eq(courses.id, courseId)).limit(1);
  if (!course) notFound();
  const [school] = await Promise.all([db.query.schools.findFirst({ where: (s, { eq }) => eq(s.id, course.schoolId) })]);
  const role = await effectiveRole(school!, user);
  if (!isStaffRole(role) || (!isAdminRole(role) && course.instructorId !== user.id)) throw new Error("You can't edit this course.");
  return { user, course, school: school!, role };
}

async function courseForLesson(lessonId: string) {
  const [row] = await db
    .select({ lesson: lessons, courseId: modules.courseId })
    .from(lessons)
    .innerJoin(modules, eq(modules.id, lessons.moduleId))
    .where(eq(lessons.id, lessonId))
    .limit(1);
  if (!row) notFound();
  return { ...(await requireCourseEditor(row.courseId)), lesson: row.lesson };
}

const builderPath = (school: string, c: Course, q = "") => schoolPath(school, `/admin/courses/${c.id}${q}`);

function refresh(slug: string, c: Course) {
  revalidatePath(schoolPath(slug, `/admin/courses/${c.id}`), "layout");
  revalidatePath(schoolPath(slug), "layout");
}

/* ───────── Courses ───────── */

export async function createCourseAction(_: FormState, fd: FormData): Promise<FormState> {
  const slug = String(fd.get("school"));
  const school = await getSchoolBySlug(slug);
  const user = await requireUser();
  if (!school) return { error: "School not found." };
  const role = await effectiveRole(school, user);
  if (!isStaffRole(role)) return { error: "You can't create courses here." };
  const title = String(fd.get("title") ?? "").trim();
  if (title.length < 3) return { error: "Give the course a title (at least 3 characters)." };
  let cslug = slugify(title) || "course";
  const taken = await db.select({ slug: courses.slug }).from(courses).where(eq(courses.schoolId, school.id));
  const set = new Set(taken.map((t) => t.slug));
  for (let i = 2; set.has(cslug); i++) cslug = `${slugify(title)}-${i}`;
  const [course] = await db
    .insert(courses)
    .values({ schoolId: school.id, title, slug: cslug, instructorId: user.id, coverColor: school.accentColor })
    .returning();
  await db.insert(modules).values({ courseId: course.id, title: "Module 1", position: 0 });
  await audit({ schoolId: school.id, actorId: user.id, action: "course.created", summary: `created course ${title}` });
  redirect(builderPath(slug, course));
}

export async function updateCourseAction(_: FormState, fd: FormData): Promise<FormState> {
  const courseId = String(fd.get("courseId"));
  let ctx;
  try {
    ctx = await requireCourseEditor(courseId);
  } catch (e) {
    return { error: (e as Error).message };
  }
  const { course, school, role, user } = ctx;
  const parsed = z
    .object({
      title: z.string().trim().min(3).max(120),
      slug: z.string().trim().max(60),
      summary: z.string().trim().max(300).optional(),
      description: z.string().trim().max(20000).optional(),
      coverColor: z.string().regex(hex),
      status: z.enum(["DRAFT", "PUBLISHED"]),
      instructorId: z.string().optional(),
    })
    .safeParse(Object.fromEntries(fd));
  if (!parsed.success) return { error: "Check the title, colour and web address." };
  const d = parsed.data;
  const newSlug = slugify(d.slug || d.title);
  if (!newSlug) return { error: "Enter a web address for the course." };
  if (newSlug !== course.slug) {
    const [clash] = await db.select({ id: courses.id }).from(courses).where(and(eq(courses.schoolId, school.id), eq(courses.slug, newSlug)));
    if (clash) return { error: "Another course already uses that web address." };
  }
  let coverKey = course.coverKey;
  try {
    const up = await saveUpload(fd.get("cover") as File | null, `public/${school.id}/covers`, { maxMb: 5, images: true });
    if (up) {
      await deleteObject(course.coverKey);
      coverKey = up.key;
    }
  } catch (e) {
    return { error: (e as Error).message };
  }
  if (fd.get("removeCover") === "on") {
    await deleteObject(course.coverKey);
    coverKey = null;
  }
  await db
    .update(courses)
    .set({
      title: d.title,
      slug: newSlug,
      summary: d.summary || null,
      description: d.description || null,
      coverColor: d.coverColor,
      status: d.status,
      coverKey,
      certificateEnabled: fd.get("certificateEnabled") === "on",
      // Only admins reassign instructors.
      instructorId: isAdminRole(role) && d.instructorId !== undefined ? d.instructorId || null : course.instructorId,
    })
    .where(eq(courses.id, course.id));
  after(async () => {
    await indexCourse(course.id);
    await embedPending(school.id);
  });
  if (d.status !== course.status)
    await audit({ schoolId: school.id, actorId: user.id, action: "course.status", summary: `${d.status === "PUBLISHED" ? "published" : "unpublished"} ${d.title}` });
  refresh(school.slug, course);
  return { ok: "Course saved." };
}

export async function deleteCourseAction(fd: FormData) {
  const { course, school, user, role } = await requireCourseEditor(String(fd.get("courseId")));
  if (!isAdminRole(role)) return;
  await db.delete(courses).where(eq(courses.id, course.id));
  await audit({ schoolId: school.id, actorId: user.id, action: "course.deleted", summary: `deleted course ${course.title}` });
  redirect(schoolPath(school.slug, "/admin/courses"));
}

export async function togglePublishAction(fd: FormData) {
  const { course, school, user } = await requireCourseEditor(String(fd.get("courseId")));
  const status = course.status === "PUBLISHED" ? "DRAFT" : "PUBLISHED";
  await db.update(courses).set({ status }).where(eq(courses.id, course.id));
  await audit({ schoolId: school.id, actorId: user.id, action: "course.status", summary: `${status === "PUBLISHED" ? "published" : "unpublished"} ${course.title}` });
  refresh(school.slug, course);
}

/* ───────── Modules ───────── */

export async function addModuleAction(fd: FormData) {
  const { course, school } = await requireCourseEditor(String(fd.get("courseId")));
  const [{ m }] = await db.select({ m: max(modules.position) }).from(modules).where(eq(modules.courseId, course.id));
  const title = String(fd.get("title") ?? "").trim() || "New module";
  await db.insert(modules).values({ courseId: course.id, title, position: (m ?? -1) + 1 });
  refresh(school.slug, course);
}

export async function renameModuleAction(fd: FormData) {
  const id = String(fd.get("moduleId"));
  const [mod] = await db.select().from(modules).where(eq(modules.id, id));
  if (!mod) return;
  const { course, school } = await requireCourseEditor(mod.courseId);
  const title = String(fd.get("title") ?? "").trim().slice(0, 120);
  if (title) await db.update(modules).set({ title }).where(eq(modules.id, id));
  refresh(school.slug, course);
}

export async function deleteModuleAction(fd: FormData) {
  const id = String(fd.get("moduleId"));
  const [mod] = await db.select().from(modules).where(eq(modules.id, id));
  if (!mod) return;
  const { course, school } = await requireCourseEditor(mod.courseId);
  await db.delete(modules).where(eq(modules.id, id));
  refresh(school.slug, course);
}

export async function moveModuleAction(fd: FormData) {
  const id = String(fd.get("moduleId"));
  const dir = String(fd.get("dir"));
  const [mod] = await db.select().from(modules).where(eq(modules.id, id));
  if (!mod) return;
  const { course, school } = await requireCourseEditor(mod.courseId);
  const [other] = await db
    .select()
    .from(modules)
    .where(and(eq(modules.courseId, mod.courseId), dir === "up" ? lt(modules.position, mod.position) : gt(modules.position, mod.position)))
    .orderBy(dir === "up" ? desc(modules.position) : asc(modules.position))
    .limit(1);
  if (other) {
    await db.update(modules).set({ position: other.position }).where(eq(modules.id, mod.id));
    await db.update(modules).set({ position: mod.position }).where(eq(modules.id, other.id));
  }
  refresh(school.slug, course);
}

/* ───────── Lessons ───────── */

const DEFAULT_TITLES: Record<LessonType, string> = {
  VIDEO: "New video lesson",
  TEXT: "New reading",
  PDF: "New PDF",
  FILE: "New download",
  QUIZ: "New quiz",
  ASSIGNMENT: "New assignment",
  LIVE: "New live class",
};

export async function addLessonAction(fd: FormData) {
  const moduleId = String(fd.get("moduleId"));
  const type = String(fd.get("type")) as LessonType;
  if (!(type in DEFAULT_TITLES)) return;
  const [mod] = await db.select().from(modules).where(eq(modules.id, moduleId));
  if (!mod) return;
  const { course, school } = await requireCourseEditor(mod.courseId);
  const [{ m }] = await db.select({ m: max(lessons.position) }).from(lessons).where(eq(lessons.moduleId, moduleId));
  const [lesson] = await db
    .insert(lessons)
    .values({ moduleId, type, title: DEFAULT_TITLES[type], position: (m ?? -1) + 1, videoProvider: type === "VIDEO" ? "YOUTUBE" : null })
    .returning();
  refresh(school.slug, course);
  redirect(builderPath(school.slug, course, `?lesson=${lesson.id}`));
}

export async function updateLessonAction(_: FormState, fd: FormData): Promise<FormState> {
  let ctx;
  try {
    ctx = await courseForLesson(String(fd.get("lessonId")));
  } catch (e) {
    return { error: (e as Error).message };
  }
  const { lesson, course, school } = ctx;
  const title = String(fd.get("title") ?? "").trim();
  if (!title) return { error: "Give the lesson a title." };
  const num = (k: string, d: number, min = 0, maxV = 100000) => {
    const v = Number(fd.get(k));
    return Number.isFinite(v) && fd.get(k) !== "" ? Math.min(maxV, Math.max(min, Math.round(v))) : d;
  };
  const upd: Partial<typeof lessons.$inferInsert> = {
    title: title.slice(0, 160),
    body: String(fd.get("body") ?? "").trim() || null,
    isPreview: fd.get("isPreview") === "on",
    discussionEnabled: fd.get("discussionEnabled") === "on",
  };
  if (lesson.type === "VIDEO") {
    const provider = String(fd.get("videoProvider") ?? "YOUTUBE");
    upd.videoProvider = (["YOUTUBE", "VIMEO", "BUNNY", "UPLOAD"].includes(provider) ? provider : "YOUTUBE") as "YOUTUBE";
    upd.videoUrl = String(fd.get("videoUrl") ?? "").trim() || null;
  }
  if (lesson.type === "QUIZ") {
    upd.passMark = num("passMark", 70, 0, 100);
    upd.maxAttempts = fd.get("maxAttempts") ? num("maxAttempts", 0, 1, 100) : null;
  }
  if (lesson.type === "ASSIGNMENT") upd.maxPoints = num("maxPoints", 100, 1, 1000);
  if (lesson.type === "LIVE") {
    upd.liveStartsAt = fromLocalInput(String(fd.get("liveStartsAt") ?? ""));
    upd.liveDurationMin = fd.get("liveDurationMin") ? num("liveDurationMin", 60, 5, 600) : null;
    const url = String(fd.get("liveUrl") ?? "").trim();
    if (url && !/^https?:\/\//i.test(url)) return { error: "The meeting link should start with https://" };
    upd.liveUrl = url || null;
  }
  // Main file for PDF / FILE lessons, or an uploaded video.
  if (["PDF", "FILE", "VIDEO"].includes(lesson.type)) {
    try {
      const rules = lesson.type === "PDF" ? { types: ["application/pdf"] } : lesson.type === "VIDEO" ? { types: ["video/mp4", "video/webm"], maxMb: 500 } : {};
      const up = await saveUpload(fd.get("file") as File | null, `course/${school.id}/${course.id}/${lesson.id}`, rules);
      if (up) {
        await deleteObject(lesson.fileKey);
        upd.fileKey = up.key;
        upd.fileName = up.name;
      }
    } catch (e) {
      return { error: (e as Error).message };
    }
  }
  try {
    const extra = fd.getAll("attachments").filter((f): f is File => f instanceof File && f.size > 0);
    for (const f of extra) {
      const up = await saveUpload(f, `course/${school.id}/${course.id}/${lesson.id}`);
      if (up) await db.insert(attachments).values({ lessonId: lesson.id, key: up.key, name: up.name, size: up.size });
    }
  } catch (e) {
    return { error: (e as Error).message };
  }
  await db.update(lessons).set(upd).where(eq(lessons.id, lesson.id));
  // Keep the knowledge base in step with the lesson (after the response, so saving stays fast).
  after(async () => {
    await indexLesson(lesson.id);
    await embedPending(school.id);
  });
  refresh(school.slug, course);
  return { ok: "Lesson saved." };
}

export async function deleteLessonAction(fd: FormData) {
  const { lesson, course, school } = await courseForLesson(String(fd.get("lessonId")));
  const files = await db.select().from(attachments).where(eq(attachments.lessonId, lesson.id));
  await db.delete(lessons).where(eq(lessons.id, lesson.id));
  await Promise.all([deleteObject(lesson.fileKey), ...files.map((f) => deleteObject(f.key))]);
  refresh(school.slug, course);
  redirect(builderPath(school.slug, course));
}

export async function moveLessonAction(fd: FormData) {
  const { lesson, course, school } = await courseForLesson(String(fd.get("lessonId")));
  const dir = String(fd.get("dir"));
  const target = String(fd.get("toModule") ?? "");
  if (target) {
    const [mod] = await db.select().from(modules).where(and(eq(modules.id, target), eq(modules.courseId, course.id)));
    if (mod) {
      const [{ m }] = await db.select({ m: max(lessons.position) }).from(lessons).where(eq(lessons.moduleId, mod.id));
      await db.update(lessons).set({ moduleId: mod.id, position: (m ?? -1) + 1 }).where(eq(lessons.id, lesson.id));
    }
  } else {
    const siblings = await db.select().from(lessons).where(eq(lessons.moduleId, lesson.moduleId)).orderBy(asc(lessons.position), asc(lessons.createdAt));
    const i = siblings.findIndex((s) => s.id === lesson.id);
    const j = dir === "up" ? i - 1 : i + 1;
    if (j >= 0 && j < siblings.length) {
      [siblings[i], siblings[j]] = [siblings[j], siblings[i]];
      await Promise.all(siblings.map((s, k) => db.update(lessons).set({ position: k }).where(eq(lessons.id, s.id))));
    }
  }
  refresh(school.slug, course);
}

export async function deleteAttachmentAction(fd: FormData) {
  const id = String(fd.get("attachmentId"));
  const [a] = await db.select().from(attachments).where(eq(attachments.id, id));
  if (!a) return;
  const { course, school } = await courseForLesson(a.lessonId);
  await db.delete(attachments).where(eq(attachments.id, id));
  await deleteObject(a.key);
  refresh(school.slug, course);
}

/* ───────── Quiz questions ───────── */

export async function saveQuestionAction(_: FormState, fd: FormData): Promise<FormState> {
  let ctx;
  try {
    ctx = await courseForLesson(String(fd.get("lessonId")));
  } catch (e) {
    return { error: (e as Error).message };
  }
  const { lesson, course, school } = ctx;
  const prompt = String(fd.get("prompt") ?? "").trim();
  const texts = fd.getAll("option").map((o) => String(o).trim());
  const correct = Number(fd.get("correct"));
  const options = texts
    .map((text, i) => ({ text, correct: i === correct }))
    .filter((o) => o.text)
    .map((o) => ({ id: randomUUID().slice(0, 8), ...o }));
  if (!prompt) return { error: "Write the question." };
  if (options.length < 2) return { error: "Add at least two answer options." };
  if (!options.some((o) => o.correct)) return { error: "Mark which answer is correct (the selected option can't be empty)." };
  const qid = String(fd.get("questionId") ?? "");
  if (qid) {
    await db.update(quizQuestions).set({ prompt, options }).where(and(eq(quizQuestions.id, qid), eq(quizQuestions.lessonId, lesson.id)));
  } else {
    const [{ m }] = await db.select({ m: max(quizQuestions.position) }).from(quizQuestions).where(eq(quizQuestions.lessonId, lesson.id));
    await db.insert(quizQuestions).values({ lessonId: lesson.id, prompt, options, position: (m ?? -1) + 1 });
  }
  refresh(school.slug, course);
  return { ok: qid ? "Question updated." : "Question added." };
}

export async function deleteQuestionAction(fd: FormData) {
  const id = String(fd.get("questionId"));
  const [q] = await db.select().from(quizQuestions).where(eq(quizQuestions.id, id));
  if (!q) return;
  const { course, school } = await courseForLesson(q.lessonId);
  await db.delete(quizQuestions).where(eq(quizQuestions.id, id));
  refresh(school.slug, course);
}
