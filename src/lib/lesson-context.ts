import "server-only";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { courses, lessons, modules, schools } from "@/db/schema";
import type { SafeUser } from "./auth";
import { canViewContent, getEnrollment } from "./learning";
import { effectiveRole, isStaffRole } from "./tenancy";

/** Everything needed to authorize an action on a lesson. */
export async function loadLessonContext(lessonId: string, user: SafeUser | null) {
  const [row] = await db
    .select({ lesson: lessons, module: modules, course: courses, school: schools })
    .from(lessons)
    .innerJoin(modules, eq(modules.id, lessons.moduleId))
    .innerJoin(courses, eq(courses.id, modules.courseId))
    .innerJoin(schools, eq(schools.id, courses.schoolId))
    .where(eq(lessons.id, lessonId))
    .limit(1);
  if (!row) return null;
  const role = await effectiveRole(row.school, user);
  const staff = isStaffRole(role);
  if (!staff && (row.school.status !== "ACTIVE" || row.course.status !== "PUBLISHED")) return null;
  const enrollment = user ? await getEnrollment(user.id, row.course.id) : null;
  const canView = row.lesson.isPreview || canViewContent(role, enrollment);
  // Students need active access to take part (quizzes, submissions, discussion).
  const canParticipate = !!user && canViewContent(role, enrollment);
  return { ...row, role, staff, enrollment, canView, canParticipate };
}
