import { and, eq } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import * as s from "../src/db/schema";

/** Who may do what in a course's huddle. Mirrors the app's rules (lib/tenancy, lib/learning). */
export async function courseAccess(db: NodePgDatabase<typeof s>, userId: string, courseId: string) {
  if (!/^[0-9a-f-]{36}$/.test(courseId)) return null;
  const [user] = await db.select().from(s.users).where(eq(s.users.id, userId)).limit(1);
  const [row] = await db.select({ course: s.courses, school: s.schools }).from(s.courses).innerJoin(s.schools, eq(s.schools.id, s.courses.schoolId)).where(eq(s.courses.id, courseId)).limit(1);
  if (!user || !row) return null;
  const [m] = await db.select().from(s.memberships).where(and(eq(s.memberships.schoolId, row.school.id), eq(s.memberships.userId, userId))).limit(1);
  const role = user.isSuperAdmin ? "OWNER" : m?.role ?? null;
  const admin = role === "OWNER" || role === "ADMIN";
  // Staff-led: the school's admins and the course's instructor start and end huddles.
  const canLead = admin || (role === "INSTRUCTOR" && row.course.instructorId === userId);
  let canJoin = canLead || admin || role === "INSTRUCTOR";
  if (!canJoin && row.school.status === "ACTIVE" && row.course.status === "PUBLISHED") {
    const [e] = await db.select().from(s.enrollments).where(and(eq(s.enrollments.userId, userId), eq(s.enrollments.courseId, courseId))).limit(1);
    canJoin = !!e && e.status === "ACTIVE" && e.expiresAt > new Date();
  }
  return { user, course: row.course, school: row.school, canLead, canJoin, name: `${user.firstName} ${user.lastName}`.trim() };
}
