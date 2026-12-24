import "server-only";
import { and, asc, eq } from "drizzle-orm";
import { db } from "@/db";
import { codeBatches, courses } from "@/db/schema";
import type { SafeUser } from "../auth";
import { isAdminRole } from "../tenancy";
import type { ReportFilters } from "./filters";
import type { Scope } from "./queries";

/** The courses (and code batches) a member of staff may report on: all for admins, their own for instructors. */
export async function reportScope(schoolId: string, user: SafeUser, role: Parameters<typeof isAdminRole>[0], f: ReportFilters) {
  const all = await db
    .select({ id: courses.id, title: courses.title, slug: courses.slug })
    .from(courses)
    .where(isAdminRole(role) ? eq(courses.schoolId, schoolId) : and(eq(courses.schoolId, schoolId), eq(courses.instructorId, user.id)))
    .orderBy(asc(courses.title));
  const batches = isAdminRole(role)
    ? await db.select({ id: codeBatches.id, label: codeBatches.label }).from(codeBatches).where(eq(codeBatches.schoolId, schoolId)).orderBy(asc(codeBatches.label))
    : [];
  const courseId = f.courseId && all.some((c) => c.id === f.courseId) ? f.courseId : null;
  const batchId = f.batchId && batches.some((b) => b.id === f.batchId) ? f.batchId : null;
  const scope: Scope = { ...f, courseId, batchId, schoolId, courseIds: courseId ? [courseId] : all.map((c) => c.id) };
  return { scope, courses: all, batches };
}
