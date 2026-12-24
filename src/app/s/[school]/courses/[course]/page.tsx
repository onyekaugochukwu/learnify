import Link from "next/link";
import { and, eq } from "drizzle-orm";
import { notFound } from "next/navigation";
import { db } from "@/db";
import { bundleCourses, bundles, courses, users } from "@/db/schema";
import { SchoolHeader } from "@/components/school-header";
import { Badge, Card, LESSON_TYPE_LABEL, LinkButton } from "@/components/ui";
import { displayName } from "@/lib/auth";
import { fmtDate } from "@/lib/format";
import { accessState, daysLeft, getCourseOutline, getEnrollment } from "@/lib/learning";
import { renderMarkdown } from "@/lib/markdown";
import { isStaffRole, loadVisibleSchool, schoolPath } from "@/lib/tenancy";

export default async function CoursePage({ params }: { params: Promise<{ school: string; course: string }> }) {
  const { school: slug, course: courseSlug } = await params;
  const { school, user, role } = await loadVisibleSchool(slug);
  const [row] = await db
    .select({ c: courses, instructor: users })
    .from(courses)
    .leftJoin(users, eq(users.id, courses.instructorId))
    .where(and(eq(courses.schoolId, school.id), eq(courses.slug, courseSlug)))
    .limit(1);
  if (!row || (row.c.status !== "PUBLISHED" && !isStaffRole(role))) notFound();
  const { c, instructor } = row;
  const outline = await getCourseOutline(c.id);
  const enrollment = user ? await getEnrollment(user.id, c.id) : null;
  const state = accessState(enrollment);
  const inBundles = await db
    .select({ id: bundles.id, title: bundles.title })
    .from(bundleCourses)
    .innerJoin(bundles, eq(bundles.id, bundleCourses.bundleId))
    .where(and(eq(bundleCourses.courseId, c.id), eq(bundles.published, true)));
  const lessonCount = outline.reduce((n, m) => n + m.lessons.length, 0);
  const first = outline.flatMap((m) => m.lessons)[0];

  return (
    <>
      <SchoolHeader school={school} user={user} role={role} />
      <main className="mx-auto flex max-w-[1180px] flex-wrap items-start gap-10 px-6 py-12">
        <div className="min-w-0 flex-[3_1_560px]">
          <p className="mb-2 text-sm text-muted"><Link href={schoolPath(slug, "#courses")} className="text-[var(--accent)]">Courses</Link> / {c.title}</p>
          <h1 className="text-[40px] leading-tight font-semibold">{c.title}</h1>
          {c.summary && <p className="mt-3 text-lg text-[#4A4D55]">{c.summary}</p>}
          <p className="mt-3 text-sm text-muted">
            {[instructor && `Taught by ${displayName(instructor)}`, `${outline.length} modules`, `${lessonCount} lessons`, c.certificateEnabled && "Certificate on completion"].filter(Boolean).join(" · ")}
          </p>
          {c.description && <div className="prose-lesson mt-8" dangerouslySetInnerHTML={{ __html: renderMarkdown(c.description) }} />}

          <h2 className="mt-10 mb-4 text-2xl font-semibold">Course outline</h2>
          <div className="flex flex-col gap-3">
            {outline.map((m) => (
              <Card key={m.id} className="overflow-hidden">
                <p className="border-b border-line-soft bg-[#FAF9F6] px-4 py-3 font-display font-semibold">{m.title}</p>
                {m.lessons.map((l) => (
                  <div key={l.id} className="flex items-center gap-3 border-b border-[#F1EFEA] px-4 py-2.5 text-sm last:border-0">
                    <span className="w-20 text-xs text-muted">{LESSON_TYPE_LABEL[l.type]}</span>
                    <span className="grow">{l.title}</span>
                    {l.isPreview && (
                      <Link href={schoolPath(slug, `/learn/${c.slug}/${l.id}`)} className="text-sm font-semibold text-[var(--accent)]">Free preview</Link>
                    )}
                  </div>
                ))}
              </Card>
            ))}
          </div>
        </div>
        <aside className="sticky top-6 min-w-0 flex-[1_1_300px]">
          <Card className="flex flex-col gap-4 p-6">
            {state === "active" || isStaffRole(role) ? (
              <>
                {enrollment && state === "active" && <Badge tone="green">{daysLeft(enrollment.expiresAt)} days of access left</Badge>}
                <LinkButton href={schoolPath(slug, `/learn/${c.slug}${first ? `/${first.id}` : ""}`)} size="lg">Continue learning</LinkButton>
              </>
            ) : (
              <>
                {state === "expired" && enrollment && (
                  <p className="text-sm text-muted">Your access ended on {fmtDate(enrollment.expiresAt)}. Your progress is saved. Redeem a new code to continue.</p>
                )}
                {state === "revoked" && <p className="text-sm text-muted">Your access to this course was removed by the school.</p>}
                {state === "none" && <p className="text-[15px]">Get an access code from {school.name} to unlock this course for 30 days.</p>}
                <LinkButton href={schoolPath(slug, "/redeem")} size="lg">Redeem a code</LinkButton>
              </>
            )}
            {inBundles.length > 0 && (
              <p className="border-t border-line-soft pt-4 text-sm text-muted">Also included in: {inBundles.map((b) => b.title).join(", ")}</p>
            )}
          </Card>
        </aside>
      </main>
    </>
  );
}
