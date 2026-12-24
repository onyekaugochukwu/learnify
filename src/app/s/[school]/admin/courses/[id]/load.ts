import "server-only";
import { and, eq } from "drizzle-orm";
import { notFound, redirect } from "next/navigation";
import { db } from "@/db";
import { courses } from "@/db/schema";
import { isAdminRole, requireSchoolRole, schoolPath } from "@/lib/tenancy";

export async function loadEditableCourse(slug: string, id: string) {
  const ctx = await requireSchoolRole(slug);
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const [course] = await db.select().from(courses).where(and(eq(courses.id, id), eq(courses.schoolId, ctx.school.id))).limit(1);
  if (!course) notFound();
  if (!isAdminRole(ctx.role) && course.instructorId !== ctx.user.id) redirect(schoolPath(slug, "/admin/courses"));
  return { ...ctx, course };
}
