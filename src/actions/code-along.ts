"use server";

import { and, eq } from "drizzle-orm";
import { redirect } from "next/navigation";
import { db } from "@/db";
import { codeAlongs, courses } from "@/db/schema";
import { isAdminRole, requireSchoolRole, schoolPath } from "@/lib/tenancy";

/** Staff: show or hide a code-along's saved code from students on the lesson. */
export async function setCodeAlongSharedAction(formData: FormData) {
  const slug = String(formData.get("school") ?? "");
  const id = String(formData.get("id") ?? "");
  const shared = formData.get("shared") === "1";
  const back = String(formData.get("back") ?? "");
  const { school, user, role } = await requireSchoolRole(slug);
  const [row] = await db
    .select({ a: codeAlongs, c: courses })
    .from(codeAlongs)
    .innerJoin(courses, eq(courses.id, codeAlongs.courseId))
    .where(and(eq(codeAlongs.id, /^[0-9a-f-]{36}$/.test(id) ? id : "00000000-0000-0000-0000-000000000000"), eq(codeAlongs.schoolId, school.id)))
    .limit(1);
  if (!row || !(isAdminRole(role) || row.c.instructorId === user.id)) redirect(schoolPath(slug));
  await db.update(codeAlongs).set({ shared }).where(eq(codeAlongs.id, row.a.id));
  // Only go back to this school's own pages.
  const prefix = schoolPath(slug, "/");
  const target = back.startsWith(prefix) ? back.split("?")[0] : schoolPath(slug, "/learn");
  redirect(`${target}?ok=${shared ? "codealong-shared" : "codealong-hidden"}#code-along`);
}
