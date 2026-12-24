import Link from "next/link";
import { and, asc, desc, eq, isNotNull, isNull } from "drizzle-orm";
import { gradeSubmissionAction, reopenSubmissionAction } from "@/actions/grading";
import { db } from "@/db";
import { courses, lessons, modules, submissions, users } from "@/db/schema";
import { LinkLikeSubmit, SubmitButton } from "@/components/form";
import { Alert, Badge, Card, Empty, PageTitle, cx, inputCls } from "@/components/ui";
import { displayName } from "@/lib/auth";
import { fmtDateTime } from "@/lib/format";
import { renderMarkdown } from "@/lib/markdown";
import { fileUrl } from "@/lib/storage";
import { isAdminRole, requireSchoolRole, schoolPath } from "@/lib/tenancy";

export const metadata = { title: "Grading" };

export default async function GradingPage({ params, searchParams }: { params: Promise<{ school: string }>; searchParams: Promise<{ show?: string; ok?: string; error?: string }> }) {
  const { school: slug } = await params;
  const { show, ok, error } = await searchParams;
  const { school, role, user } = await requireSchoolRole(slug);
  const graded = show === "graded";
  const rows = await db
    .select({ s: submissions, l: lessons, c: courses, u: users })
    .from(submissions)
    .innerJoin(lessons, eq(lessons.id, submissions.lessonId))
    .innerJoin(modules, eq(modules.id, lessons.moduleId))
    .innerJoin(courses, eq(courses.id, modules.courseId))
    .innerJoin(users, eq(users.id, submissions.userId))
    .where(
      and(
        eq(courses.schoolId, school.id),
        graded ? isNotNull(submissions.gradedAt) : isNull(submissions.gradedAt),
        ...(isAdminRole(role) ? [] : [eq(courses.instructorId, user.id)]),
      ),
    )
    .orderBy(graded ? desc(submissions.gradedAt) : asc(submissions.submittedAt))
    .limit(200);
  const tab = (v: string | undefined, label: string) => (
    <Link href={`${schoolPath(slug, "/admin/grading")}${v ? `?show=${v}` : ""}`} className={cx("px-3.5 py-2.5 text-sm", show === v ? "border-b-2 border-[var(--accent)] font-semibold" : "text-muted")}>{label}</Link>
  );
  return (
    <>
      <PageTitle title="Grading" subtitle="Assignment submissions, oldest first." />
      {ok && <Alert tone="ok">{ok}</Alert>}
      {error && <Alert tone="error">{error}</Alert>}
      <div className="flex gap-1 border-b border-line">{tab(undefined, "To grade")}{tab("graded", "Graded")}</div>
      {rows.length === 0 && <Empty title={graded ? "Nothing graded yet" : "All caught up"}>{graded ? "" : "New submissions will appear here."}</Empty>}
      {rows.map(({ s, l, c, u }) => (
        <Card key={s.id} className="flex flex-col gap-3 p-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <p className="font-semibold">{displayName(u)} <span className="font-normal text-muted">· {u.email}</span></p>
              <p className="text-sm text-muted">{c.title} · <Link href={schoolPath(slug, `/learn/${c.slug}/${l.id}`)} className="text-[var(--accent)]">{l.title}</Link> · submitted {fmtDateTime(s.submittedAt)}</p>
            </div>
            {s.gradedAt && <Badge tone="green">{s.grade} / {l.maxPoints}</Badge>}
          </div>
          {s.fileKey && <a href={fileUrl(s.fileKey)!} className="w-fit rounded-lg border border-line px-3 py-2 text-sm font-semibold text-[var(--accent)]">Open {s.fileName}</a>}
          {s.note && <div className="prose-lesson rounded-lg bg-paper p-3 text-sm" dangerouslySetInnerHTML={{ __html: renderMarkdown(s.note) }} />}
          {s.gradedAt ? (
            <div className="flex flex-wrap items-center justify-between gap-3">
              {s.feedback && <p className="text-sm whitespace-pre-line"><strong>Feedback:</strong> {s.feedback}</p>}
              <form action={reopenSubmissionAction}><input type="hidden" name="school" value={slug} /><input type="hidden" name="submissionId" value={s.id} /><LinkLikeSubmit>Reopen for regrading</LinkLikeSubmit></form>
            </div>
          ) : (
            <form action={gradeSubmissionAction} className="flex flex-col gap-2.5 border-t border-line-soft pt-3">
              <input type="hidden" name="school" value={slug} />
              <input type="hidden" name="submissionId" value={s.id} />
              <div className="flex flex-wrap items-end gap-3">
                <div className="flex flex-col gap-1.5">
                  <label htmlFor={`g-${s.id}`} className="text-sm font-semibold">Grade (out of {l.maxPoints})</label>
                  <input id={`g-${s.id}`} name="grade" type="number" min={0} max={l.maxPoints} required className={`${inputCls} !w-[140px]`} />
                </div>
                <div className="flex min-w-[240px] grow flex-col gap-1.5">
                  <label htmlFor={`f-${s.id}`} className="text-sm font-semibold">Feedback</label>
                  <textarea id={`f-${s.id}`} name="feedback" rows={2} className={inputCls} />
                </div>
                <SubmitButton>Save grade</SubmitButton>
              </div>
            </form>
          )}
        </Card>
      ))}
    </>
  );
}
