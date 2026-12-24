import { and, eq } from "drizzle-orm";
import { notFound, redirect } from "next/navigation";
import { db } from "@/db";
import { courses } from "@/db/schema";
import { getCurrentUser } from "@/lib/auth";
import { completedLessonIds, getCourseOutline } from "@/lib/learning";
import { loadVisibleSchool, schoolPath } from "@/lib/tenancy";

/** /learn/<course> jumps to the first lesson the student hasn't finished. */
export default async function CourseEntry({ params, searchParams }: { params: Promise<{ school: string; course: string }>; searchParams: Promise<{ huddle?: string; codealong?: string }> }) {
  const { school: slug, course: cslug } = await params;
  const { school } = await loadVisibleSchool(slug);
  const [c] = await db.select().from(courses).where(and(eq(courses.schoolId, school.id), eq(courses.slug, cslug))).limit(1);
  if (!c) notFound();
  const all = (await getCourseOutline(c.id)).flatMap((m) => m.lessons);
  if (all.length === 0) redirect(schoolPath(slug, `/courses/${cslug}`));
  const user = await getCurrentUser();
  const done = user ? await completedLessonIds(user.id, all.map((l) => l.id)) : new Set<string>();
  const next = all.find((l) => !done.has(l.id)) ?? all[0];
  const { huddle, codealong } = await searchParams;
  redirect(schoolPath(slug, `/learn/${cslug}/${next.id}${huddle === "1" ? "?huddle=1" : codealong === "1" ? "?codealong=1" : ""}`));
}
