import Link from "next/link";
import { openRenewalCount } from "@/lib/renewals";
import { and, count, desc, eq, gt, gte, isNull, lte, inArray } from "drizzle-orm";
import { db } from "@/db";
import { auditLogs, courses, enrollments, lessons, modules, redemptions, accessCodes, submissions, users } from "@/db/schema";
import { Card, LinkButton, PageTitle } from "@/components/ui";
import { displayName } from "@/lib/auth";
import { fmtDate, relative } from "@/lib/format";
import { isAdminRole, requireSchoolRole, schoolPath } from "@/lib/tenancy";

export const metadata = { title: "Overview" };

export default async function AdminHome({ params }: { params: Promise<{ school: string }> }) {
  const { school: slug } = await params;
  const { school, role, user } = await requireSchoolRole(slug);
  const now = new Date();
  const in5 = new Date(now.getTime() + 5 * 86_400_000);
  const ago30 = new Date(now.getTime() - 30 * 86_400_000);
  const p = (x = "") => schoolPath(slug, `/admin${x}`);
  const admin = isAdminRole(role);

  const myCourseIds = admin
    ? null
    : (await db.select({ id: courses.id }).from(courses).where(and(eq(courses.schoolId, school.id), eq(courses.instructorId, user.id)))).map((c) => c.id);

  const [[active], [redeemed], [courseCount], [toGrade], expiring, activity] = await Promise.all([
    db.select({ n: count() }).from(enrollments).where(and(eq(enrollments.schoolId, school.id), eq(enrollments.status, "ACTIVE"), gt(enrollments.expiresAt, now))),
    db.select({ n: count() }).from(redemptions).innerJoin(accessCodes, eq(accessCodes.id, redemptions.codeId)).where(and(eq(accessCodes.schoolId, school.id), gte(redemptions.redeemedAt, ago30))),
    db.select({ n: count() }).from(courses).where(eq(courses.schoolId, school.id)),
    db
      .select({ n: count() })
      .from(submissions)
      .innerJoin(lessons, eq(lessons.id, submissions.lessonId))
      .innerJoin(modules, eq(modules.id, lessons.moduleId))
      .innerJoin(courses, eq(courses.id, modules.courseId))
      .where(and(eq(courses.schoolId, school.id), isNull(submissions.gradedAt), ...(myCourseIds ? [inArray(courses.id, myCourseIds.length ? myCourseIds : ["00000000-0000-0000-0000-000000000000"])] : []))),
    admin
      ? db
          .select({ e: enrollments, u: users, c: courses })
          .from(enrollments)
          .innerJoin(users, eq(users.id, enrollments.userId))
          .innerJoin(courses, eq(courses.id, enrollments.courseId))
          .where(and(eq(enrollments.schoolId, school.id), eq(enrollments.status, "ACTIVE"), gt(enrollments.expiresAt, now), lte(enrollments.expiresAt, in5)))
          .orderBy(enrollments.expiresAt)
          .limit(8)
      : Promise.resolve([]),
    admin
      ? db
          .select({ a: auditLogs, u: users })
          .from(auditLogs)
          .leftJoin(users, eq(users.id, auditLogs.actorId))
          .where(eq(auditLogs.schoolId, school.id))
          .orderBy(desc(auditLogs.createdAt))
          .limit(8)
      : Promise.resolve([]),
  ]);

  const renewals = admin ? await openRenewalCount(school.id) : 0;
  const stats = [
    ...(admin ? [["Students with active access", active.n, p("/students")], ["Codes redeemed (30 days)", redeemed.n, p("/codes")]] : []),
    ["Courses", courseCount.n, p("/courses")],
    ["Submissions to grade", toGrade.n, p("/grading")],
  ] as [string, number, string][];

  return (
    <>
      <PageTitle title="Overview" subtitle={`Welcome, ${user.firstName}.`} actions={<div className="flex gap-2"><LinkButton variant="outline" href={p("/reports")}>View reports</LinkButton><LinkButton href={p("/courses")}>Manage courses</LinkButton></div>} />
      {renewals > 0 && (
        <Link href={p("/renewals")} className="flex items-center justify-between gap-3 rounded-xl border border-[#BFDDD5] bg-brand-soft px-4 py-3 text-sm font-semibold text-[#0B5A4D]" data-testid="renewals-banner">
          {renewals} {renewals === 1 ? "learner wants" : "learners want"} to renew. Send a code once they’ve paid.
          <span className="underline">Open</span>
        </Link>
      )}
      <div className="grid grid-cols-[repeat(auto-fit,minmax(200px,1fr))] gap-4">
        {stats.map(([label, n, href]) => (
          <Link key={label} href={href}>
            <Card className="p-5 transition hover:border-[var(--accent)]">
              <p className="font-display text-[32px] font-semibold">{Number(n)}</p>
              <p className="text-sm text-muted">{label}</p>
            </Card>
          </Link>
        ))}
      </div>
      {admin && (
        <div className="flex flex-wrap gap-5">
          <Card className="min-w-0 flex-[1_1_380px] p-5">
            <h2 className="mb-2 text-lg font-semibold">Access ending in the next 5 days</h2>
            {expiring.length === 0 && <p className="py-2 text-sm text-muted">Nobody&apos;s access is ending soon.</p>}
            {expiring.map(({ e, u, c }) => (
              <div key={e.id} className="flex flex-wrap justify-between gap-2 border-b border-line-soft py-2.5 text-sm last:border-0">
                <span><strong>{displayName(u)}</strong> · {c.title}</span>
                <span className="text-warn-ink">ends {fmtDate(e.expiresAt)}</span>
              </div>
            ))}
          </Card>
          <Card className="min-w-0 flex-[1_1_380px] p-5">
            <div className="mb-2 flex items-center justify-between">
              <h2 className="text-lg font-semibold">Recent activity</h2>
              <Link href={p("/activity")} className="text-sm font-semibold text-[var(--accent)]">All</Link>
            </div>
            {activity.map(({ a, u }) => (
              <p key={a.id} className="border-b border-line-soft py-2.5 text-sm text-[#4A4D55] last:border-0">
                <strong className="text-ink">{u ? (u.id === user.id ? "You" : displayName(u)) : "System"}</strong> {a.summary} · {relative(a.createdAt)}
              </p>
            ))}
            {activity.length === 0 && <p className="py-2 text-sm text-muted">Nothing yet.</p>}
          </Card>
        </div>
      )}
    </>
  );
}
