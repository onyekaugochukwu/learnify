import "server-only";
import { and, asc, count, eq, inArray } from "drizzle-orm";
import { db } from "@/db";
import {
  certificates,
  courses,
  enrollments,
  lessonProgress,
  lessons,
  modules,
  schools,
  users,
  type Role,
} from "@/db/schema";
import { displayName } from "./auth";
import { generateCode } from "./code-utils";
import { isStaffRole } from "./tenancy";

export async function getCourseOutline(courseId: string) {
  const mods = await db.select().from(modules).where(eq(modules.courseId, courseId)).orderBy(asc(modules.position));
  if (mods.length === 0) return [];
  const ls = await db
    .select()
    .from(lessons)
    .where(
      inArray(
        lessons.moduleId,
        mods.map((m) => m.id),
      ),
    )
    .orderBy(asc(lessons.position), asc(lessons.createdAt));
  return mods.map((m) => ({ ...m, lessons: ls.filter((l) => l.moduleId === m.id) }));
}

export type Outline = Awaited<ReturnType<typeof getCourseOutline>>;

export async function getEnrollment(userId: string, courseId: string) {
  const [e] = await db
    .select()
    .from(enrollments)
    .where(and(eq(enrollments.userId, userId), eq(enrollments.courseId, courseId)))
    .limit(1);
  return e ?? null;
}

export type AccessState = "active" | "expired" | "revoked" | "none";

export function accessState(e: { status: string; expiresAt: Date } | null | undefined, now = new Date()): AccessState {
  if (!e) return "none";
  if (e.status === "REVOKED") return "revoked";
  return e.expiresAt > now ? "active" : "expired";
}

export function daysLeft(expiresAt: Date, now = new Date()) {
  return Math.max(0, Math.ceil((expiresAt.getTime() - now.getTime()) / 86_400_000));
}

export function canViewContent(role: Role | null, e: { status: string; expiresAt: Date } | null) {
  return isStaffRole(role) || accessState(e) === "active";
}

export async function completedLessonIds(userId: string, lessonIds: string[]) {
  if (lessonIds.length === 0) return new Set<string>();
  const rows = await db
    .select({ id: lessonProgress.lessonId })
    .from(lessonProgress)
    .where(and(eq(lessonProgress.userId, userId), inArray(lessonProgress.lessonId, lessonIds)));
  return new Set(rows.map((r) => r.id));
}

/** Returns { courseId: { done, total } } for a user across many courses. */
export async function progressForCourses(userId: string, courseIds: string[]) {
  const out: Record<string, { done: number; total: number }> = {};
  if (courseIds.length === 0) return out;
  const totals = await db
    .select({ courseId: modules.courseId, total: count(lessons.id) })
    .from(lessons)
    .innerJoin(modules, eq(modules.id, lessons.moduleId))
    .where(inArray(modules.courseId, courseIds))
    .groupBy(modules.courseId);
  const done = await db
    .select({ courseId: modules.courseId, done: count(lessonProgress.lessonId) })
    .from(lessonProgress)
    .innerJoin(lessons, eq(lessons.id, lessonProgress.lessonId))
    .innerJoin(modules, eq(modules.id, lessons.moduleId))
    .where(and(eq(lessonProgress.userId, userId), inArray(modules.courseId, courseIds)))
    .groupBy(modules.courseId);
  for (const id of courseIds) out[id] = { done: 0, total: 0 };
  for (const t of totals) out[t.courseId].total = Number(t.total);
  for (const d of done) out[d.courseId].done = Number(d.done);
  return out;
}

export const pct = (p?: { done: number; total: number }) =>
  p && p.total > 0 ? Math.round((p.done / p.total) * 100) : 0;

export async function markLessonComplete(userId: string, lessonId: string) {
  await db.insert(lessonProgress).values({ userId, lessonId }).onConflictDoNothing();
  const [row] = await db
    .select({ courseId: modules.courseId })
    .from(lessons)
    .innerJoin(modules, eq(modules.id, lessons.moduleId))
    .where(eq(lessons.id, lessonId))
    .limit(1);
  if (row) await maybeIssueCertificate(userId, row.courseId);
}

export function newCertificateCode() {
  return generateCode("LRN").replace("LRN-", "LRN-C-");
}

/** Issues a certificate once every lesson in the course is complete. */
export async function maybeIssueCertificate(userId: string, courseId: string) {
  const [course] = await db
    .select({ course: courses, school: schools })
    .from(courses)
    .innerJoin(schools, eq(schools.id, courses.schoolId))
    .where(eq(courses.id, courseId))
    .limit(1);
  if (!course || !course.course.certificateEnabled) return null;
  const progress = (await progressForCourses(userId, [courseId]))[courseId];
  if (!progress || progress.total === 0 || progress.done < progress.total) return null;

  const [existing] = await db
    .select()
    .from(certificates)
    .where(and(eq(certificates.userId, userId), eq(certificates.courseId, courseId)))
    .limit(1);
  if (existing) return existing;

  const [learner] = await db.select().from(users).where(eq(users.id, userId)).limit(1);
  const instructor = course.course.instructorId
    ? (await db.select().from(users).where(eq(users.id, course.course.instructorId)).limit(1))[0]
    : undefined;

  const [cert] = await db
    .insert(certificates)
    .values({
      code: newCertificateCode(),
      userId,
      courseId,
      schoolId: course.school.id,
      learnerName: displayName(learner),
      courseTitle: course.course.title,
      schoolName: course.school.name,
      instructorName: instructor ? displayName(instructor) : null,
      instructorId: instructor?.id ?? null,
    })
    .onConflictDoNothing()
    .returning();
  return cert ?? null;
}
