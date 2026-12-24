import "server-only";
import { and, asc, desc, eq, gt, inArray } from "drizzle-orm";
import { db } from "@/db";
import { courses, enrollments, lessons, modules, quizAttempts, submissions } from "@/db/schema";
import { accessState } from "./learning";

/** Enrollments (with course) for a student in one school. */
export async function studentEnrollments(userId: string, schoolId: string) {
  return db
    .select({ e: enrollments, c: courses })
    .from(enrollments)
    .innerJoin(courses, eq(courses.id, enrollments.courseId))
    .where(and(eq(enrollments.userId, userId), eq(enrollments.schoolId, schoolId)))
    .orderBy(desc(enrollments.expiresAt));
}

export async function upcomingLive(courseIds: string[], from = new Date(Date.now() - 2 * 3600_000)) {
  if (courseIds.length === 0) return [];
  return db
    .select({ l: lessons, c: courses })
    .from(lessons)
    .innerJoin(modules, eq(modules.id, lessons.moduleId))
    .innerJoin(courses, eq(courses.id, modules.courseId))
    .where(and(inArray(courses.id, courseIds), eq(lessons.type, "LIVE"), gt(lessons.liveStartsAt, from)))
    .orderBy(asc(lessons.liveStartsAt));
}

export async function recentResults(userId: string, courseIds: string[]) {
  if (courseIds.length === 0) return { quizzes: [], subs: [] };
  const quizzes = await db
    .select({ a: quizAttempts, l: lessons, c: courses })
    .from(quizAttempts)
    .innerJoin(lessons, eq(lessons.id, quizAttempts.lessonId))
    .innerJoin(modules, eq(modules.id, lessons.moduleId))
    .innerJoin(courses, eq(courses.id, modules.courseId))
    .where(and(eq(quizAttempts.userId, userId), inArray(courses.id, courseIds)))
    .orderBy(desc(quizAttempts.createdAt));
  const subs = await db
    .select({ s: submissions, l: lessons, c: courses })
    .from(submissions)
    .innerJoin(lessons, eq(lessons.id, submissions.lessonId))
    .innerJoin(modules, eq(modules.id, lessons.moduleId))
    .innerJoin(courses, eq(courses.id, modules.courseId))
    .where(and(eq(submissions.userId, userId), inArray(courses.id, courseIds)))
    .orderBy(desc(submissions.submittedAt));
  return { quizzes, subs };
}

export const activeCourseIds = (rows: { e: { status: string; expiresAt: Date }; c: { id: string } }[]) =>
  rows.filter((r) => accessState(r.e) === "active").map((r) => r.c.id);
