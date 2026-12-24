import Link from "next/link";
import { and, asc, desc, eq, gt, ilike, inArray, lte, max, or, sum, type SQL } from "drizzle-orm";
import { extendEnrollmentAction, grantAccessAction, restoreEnrollmentAction, revokeEnrollmentAction } from "@/actions/access";
import { db } from "@/db";
import { bundles, courses, enrollments, lessonActivity, users } from "@/db/schema";
import { ActionForm, ConfirmButton, LinkLikeSubmit, SubmitButton } from "@/components/form";
import { Badge, Card, Field, PageTitle, Select, btn, cx, inputCls } from "@/components/ui";
import { displayName } from "@/lib/auth";
import { fmtDate } from "@/lib/format";
import { fmtDuration } from "@/lib/reports/filters";
import { accessState, daysLeft, pct, progressForCourses } from "@/lib/learning";
import { ADMIN_ROLES, requireSchoolRole, schoolPath } from "@/lib/tenancy";

export const metadata = { title: "Students" };

type Search = { q?: string; status?: string; course?: string };

export default async function StudentsPage({ params, searchParams }: { params: Promise<{ school: string }>; searchParams: Promise<Search> }) {
  const { school: slug } = await params;
  const sp = await searchParams;
  const { school } = await requireSchoolRole(slug, ADMIN_ROLES);
  const now = new Date();
  const soon = new Date(now.getTime() + 5 * 86_400_000);
  const where: SQL[] = [eq(enrollments.schoolId, school.id)];
  if (sp.q) where.push(or(ilike(users.email, `%${sp.q}%`), ilike(users.firstName, `%${sp.q}%`), ilike(users.lastName, `%${sp.q}%`))!);
  if (sp.course) where.push(eq(enrollments.courseId, sp.course));
  if (sp.status === "active") where.push(eq(enrollments.status, "ACTIVE"), gt(enrollments.expiresAt, now));
  if (sp.status === "ending") where.push(eq(enrollments.status, "ACTIVE"), gt(enrollments.expiresAt, now), lte(enrollments.expiresAt, soon));
  if (sp.status === "ended") where.push(eq(enrollments.status, "ACTIVE"), lte(enrollments.expiresAt, now));
  if (sp.status === "revoked") where.push(eq(enrollments.status, "REVOKED"));

  const rows = await db
    .select({ e: enrollments, u: users, c: courses })
    .from(enrollments)
    .innerJoin(users, eq(users.id, enrollments.userId))
    .innerJoin(courses, eq(courses.id, enrollments.courseId))
    .where(and(...where))
    .orderBy(desc(enrollments.expiresAt))
    .limit(500);
  const cs = await db.select().from(courses).where(eq(courses.schoolId, school.id)).orderBy(asc(courses.title));
  const bs = await db.select().from(bundles).where(eq(bundles.schoolId, school.id)).orderBy(asc(bundles.title));

  // Progress per (user, course)
  const progress = new Map<string, number>();
  const byUser = new Map<string, string[]>();
  rows.forEach((r) => byUser.set(r.u.id, [...(byUser.get(r.u.id) ?? []), r.c.id]));
  await Promise.all(
    [...byUser].map(async ([uid, cids]) => {
      const pr = await progressForCourses(uid, cids);
      for (const cid of cids) progress.set(`${uid}:${cid}`, pct(pr[cid]));
    }),
  );

  // Last time each learner opened a lesson in each course, and time spent (from activity tracking).
  const seen = new Map<string, { last: Date; seconds: number }>();
  if (rows.length) {
    const activity = await db
      .select({ userId: lessonActivity.userId, courseId: lessonActivity.courseId, last: max(lessonActivity.lastAt), seconds: sum(lessonActivity.seconds) })
      .from(lessonActivity)
      .where(and(eq(lessonActivity.schoolId, school.id), inArray(lessonActivity.userId, [...byUser.keys()])))
      .groupBy(lessonActivity.userId, lessonActivity.courseId);
    for (const a of activity) if (a.last) seen.set(`${a.userId}:${a.courseId}`, { last: a.last, seconds: Number(a.seconds ?? 0) });
  }

  const filter = (status: string | undefined, label: string) => {
    const qs = new URLSearchParams({ ...(sp.q ? { q: sp.q } : {}), ...(sp.course ? { course: sp.course } : {}), ...(status ? { status } : {}) });
    return (
      <Link href={`${schoolPath(slug, "/admin/students")}?${qs}`} className={cx("rounded-full border px-3 py-1.5 text-[13px]", sp.status === status ? "border-ink bg-ink text-white" : "border-[#D4D1C7] bg-white")}>
        {label}
      </Link>
    );
  };

  return (
    <>
      <PageTitle title="Students" subtitle="Everyone with access to a course in this school." />
      <Card className="p-5">
        <h2 className="mb-3 text-[17px] font-semibold">Give access without a code</h2>
        <ActionForm action={grantAccessAction} resetOnSuccess className="flex flex-col gap-3">
          <input type="hidden" name="school" value={slug} />
          <div className="grid grid-cols-[repeat(auto-fit,minmax(180px,1fr))] items-end gap-3">
            <Field label="Student's email" name="email" type="email" required />
            <Select label="Course or bundle" name="target" options={[...bs.map((b) => ({ value: `bundle:${b.id}`, label: `Bundle · ${b.title}` })), ...cs.map((c) => ({ value: `course:${c.id}`, label: c.title }))]} />
            <Field label="Days" name="days" type="number" min={1} defaultValue={30} />
            <SubmitButton>Give access</SubmitButton>
          </div>
        </ActionForm>
      </Card>

      <form className="flex flex-wrap items-end gap-2">
        <label htmlFor="q" className="sr-only">Search</label>
        <input id="q" name="q" defaultValue={sp.q} placeholder="Search name or email" className={`${inputCls} !w-[240px]`} />
        <label htmlFor="course" className="sr-only">Course</label>
        <select id="course" name="course" defaultValue={sp.course ?? ""} className={`${inputCls} !w-[220px]`}>
          <option value="">All courses</option>
          {cs.map((c) => <option key={c.id} value={c.id}>{c.title}</option>)}
        </select>
        {sp.status && <input type="hidden" name="status" value={sp.status} />}
        <button className={btn("dark")}>Search</button>
      </form>
      <div className="flex flex-wrap gap-2">
        {filter(undefined, "All")}{filter("active", "Active")}{filter("ending", "Ending in 5 days")}{filter("ended", "Access ended")}{filter("revoked", "Revoked")}
      </div>

      <div className="overflow-x-auto">
        <table className="w-full min-w-[860px] border-separate border-spacing-0 overflow-clip rounded-xl border border-line bg-white text-sm">
          <thead>
            <tr className="text-left text-xs font-semibold tracking-wide text-muted uppercase">
              {["Student", "Course", "Progress", "Status", "Access ends", ""].map((h, i) => (
                <th key={i} scope="col" className={cx("border-b border-line-soft bg-[#FAF9F6] px-3.5 py-3", i === 5 && "text-right")}>{h || <span className="sr-only">Actions</span>}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 && (
              <tr><td colSpan={6} className="px-4 py-8 text-center text-muted">No students match.</td></tr>
            )}
            {rows.map(({ e, u, c }) => {
              const st = accessState(e);
              const dl = daysLeft(e.expiresAt);
              const h = <><input type="hidden" name="school" value={slug} /><input type="hidden" name="enrollmentId" value={e.id} /></>;
              return (
                <tr key={e.id}>
                  <th scope="row" className="border-b border-line-soft px-3.5 py-3 text-left font-normal"><div className="font-semibold">{displayName(u)}</div><div className="text-xs text-muted">{u.email}</div></th>
                  <td className="border-b border-line-soft px-3.5 py-3">{c.title}<div className="text-xs text-muted">{e.source === "MANUAL" ? "Given by admin" : "Access code"}</div></td>
                  <td className="border-b border-line-soft px-3.5 py-3">
                    {progress.get(`${u.id}:${c.id}`) ?? 0}%
                    <div className="text-xs text-muted">{seen.get(`${u.id}:${c.id}`) ? `Last active ${fmtDate(seen.get(`${u.id}:${c.id}`)!.last)} · ${fmtDuration(seen.get(`${u.id}:${c.id}`)!.seconds)}` : "No activity recorded yet"}</div>
                  </td>
                  <td className="border-b border-line-soft px-3.5 py-3">
                    {st === "active" ? (dl <= 5 ? <Badge tone="amber">Ends soon</Badge> : <Badge tone="green">Active</Badge>) : st === "revoked" ? <Badge tone="red">Revoked</Badge> : <Badge tone="grey">Ended</Badge>}
                    {e.revokedReason && <div className="mt-1 text-xs text-muted">{e.revokedReason}</div>}
                  </td>
                  <td className="border-b border-line-soft px-3.5 py-3">{fmtDate(e.expiresAt)}{st === "active" && <span className="text-muted"> · {dl} days</span>}</td>
                  <td className="border-b border-line-soft px-3.5 py-3 text-right whitespace-nowrap">
                    <div className="inline-flex gap-3">
                      <form action={extendEnrollmentAction}>{h}<input type="hidden" name="days" value="30" /><LinkLikeSubmit>+30 days</LinkLikeSubmit></form>
                      {st === "revoked" ? (
                        <form action={restoreEnrollmentAction}>{h}<LinkLikeSubmit>Restore</LinkLikeSubmit></form>
                      ) : (
                        <form action={revokeEnrollmentAction}>{h}<ConfirmButton variant="ghost" className="!p-0 !font-normal !text-danger hover:!bg-transparent" message={`Revoke ${displayName(u)}'s access to ${c.title}? Their progress is kept.`}>Revoke</ConfirmButton></form>
                      )}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </>
  );
}
