import "katex/dist/katex.min.css";
import Link from "next/link";
import { and, count, desc, eq, inArray, max, sql } from "drizzle-orm";
import { closeEscalationAction, replyEscalationAction } from "@/actions/tutor";
import { db } from "@/db";
import { courses, tutorMessages, users } from "@/db/schema";
import { LinkLikeSubmit, SubmitButton } from "@/components/form";
import { Alert, Card, Empty, PageTitle, cx, inputCls } from "@/components/ui";
import { displayName } from "@/lib/auth";
import { fmtDateTime, relative } from "@/lib/format";
import { chatHistory, openEscalations } from "@/lib/ai/tutor";
import { toView } from "@/lib/ai/tutor-view";
import { Drafts } from "./drafts";
import { isAdminRole, requireSchoolRole, schoolPath } from "@/lib/tenancy";

export const metadata = { title: "AI review" };

export default async function TutorAdmin({ params, searchParams }: { params: Promise<{ school: string }>; searchParams: Promise<{ tab?: string; chat?: string; ok?: string; error?: string; open?: string; show?: string }> }) {
  const { school: slug } = await params;
  const { tab, chat, ok, error, open, show } = await searchParams;
  const { school, role, user } = await requireSchoolRole(slug);
  const courseIds = isAdminRole(role) ? null : (await db.select({ id: courses.id }).from(courses).where(and(eq(courses.schoolId, school.id), eq(courses.instructorId, user.id)))).map((c) => c.id);
  const base = schoolPath(slug, "/admin/review");
  const tabLink = (id: string | undefined, label: string) => (
    <Link href={id ? `${base}?tab=${id}` : base} className={cx("px-3.5 py-2.5 text-sm", (tab ?? "") === (id ?? "") ? "border-b-2 border-[var(--accent)] font-semibold" : "text-muted")}>{label}</Link>
  );

  return (
    <>
      <PageTitle title="AI review" subtitle="Nothing the AI writes in a discussion reaches students until someone here approves it." />
      {ok && <Alert tone="ok">{ok}</Alert>}
      {error && <Alert tone="error">{error}</Alert>}
      <div className="flex flex-wrap gap-1 border-b border-line">
        {tabLink(undefined, "Drafted replies")}
        {tabLink("tutor", "Tutor questions")}
        {tabLink("chats", "Tutor chats")}
      </div>
      {tab === "chats" ? (
        <Chats slug={slug} schoolId={school.id} courseIds={courseIds} chat={chat} base={base} />
      ) : tab === "tutor" ? (
        <Queue slug={slug} schoolId={school.id} courseIds={courseIds} />
      ) : (
        <Drafts slug={slug} schoolId={school.id} courseIds={courseIds} userId={user.id} open={open} show={show} base={base} />
      )}
    </>
  );
}

async function Queue({ slug, schoolId, courseIds }: { slug: string; schoolId: string; courseIds: string[] | null }) {
  const rows = await openEscalations(schoolId, courseIds);
  if (rows.length === 0) return <Empty title="Nothing waiting">Questions students send from the AI tutor appear here.</Empty>;
  const msgIds = rows.flatMap((r) => [r.e.questionId, r.e.answerId]);
  const msgs = await db.select().from(tutorMessages).where(inArray(tutorMessages.id, msgIds));
  return (
    <div className="flex flex-col gap-5">
      {rows.map(({ e, student, course }) => {
        const q = msgs.find((m) => m.id === e.questionId);
        const a = msgs.find((m) => m.id === e.answerId);
        const view = a ? toView({ ...a, authorName: null, escalation: "OPEN" }, slug, course.slug) : null;
        return (
          <Card key={e.id} className="flex flex-col gap-3 p-5">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <p className="font-semibold">{displayName(student)} <span className="font-normal text-muted">· {course.title}</span></p>
              <span className="text-xs text-muted">{relative(e.createdAt)}</span>
            </div>
            <div className="rounded-lg bg-paper p-3 text-sm"><span className="text-xs font-semibold text-muted">Question</span><p className="mt-1 whitespace-pre-line">{q?.body}</p></div>
            {e.note && <div className="rounded-lg border border-[#F3C9A6] bg-warn-soft p-3 text-sm text-warn-ink"><span className="text-xs font-semibold">Still unclear</span><p className="mt-1 whitespace-pre-line">{e.note}</p></div>}
            {view && (
              <details className="rounded-lg border border-line-soft p-3 text-sm">
                <summary className="cursor-pointer text-xs font-semibold text-muted">The AI tutor&apos;s answer ({view.citations.length} source{view.citations.length === 1 ? "" : "s"})</summary>
                <div className="prose-lesson mt-2 text-sm [&_.cite]:text-[10px] [&_.cite]:text-muted" dangerouslySetInnerHTML={{ __html: view.html }} />
                <ul className="mt-2 flex flex-col gap-1 text-xs text-muted">
                  {view.citations.map((c) => <li key={c.label}><strong>{c.label}</strong> {c.href ? <a href={c.href} className="text-[var(--accent)]">{c.title}</a> : c.title}{c.where && ` · ${c.where}`}</li>)}
                </ul>
              </details>
            )}
            <form action={replyEscalationAction} className="flex flex-col gap-2">
              <input type="hidden" name="school" value={slug} />
              <input type="hidden" name="escalationId" value={e.id} />
              <label htmlFor={`r-${e.id}`} className="text-sm font-semibold">Your reply</label>
              <textarea id={`r-${e.id}`} name="body" rows={3} required className={inputCls} placeholder="Shown in the student's tutor chat and emailed to them. Markdown works." />
              <div className="flex flex-wrap items-center gap-3">
                <SubmitButton>Send reply</SubmitButton>
              </div>
            </form>
            <form action={closeEscalationAction}>
              <input type="hidden" name="school" value={slug} />
              <input type="hidden" name="escalationId" value={e.id} />
              <LinkLikeSubmit className="text-sm">Close without replying (the AI answer was fine)</LinkLikeSubmit>
            </form>
          </Card>
        );
      })}
    </div>
  );
}

async function Chats({ slug, schoolId, courseIds, chat, base }: { slug: string; schoolId: string; courseIds: string[] | null; chat?: string; base: string }) {
  if (chat) {
    const [studentId, courseId] = chat.split(":");
    const [course] = await db.select().from(courses).where(and(eq(courses.id, courseId), eq(courses.schoolId, schoolId)));
    const [student] = await db.select().from(users).where(eq(users.id, studentId));
    if (!course || !student || (courseIds && !courseIds.includes(course.id))) return <Empty title="Chat not found" />;
    const history = (await chatHistory(student.id, course.id, 200)).map((m) => toView(m, slug, course.slug));
    return (
      <>
        <p className="text-sm"><Link href={`${base}?tab=chats`} className="text-[var(--accent)]">← All chats</Link> · <strong>{displayName(student)}</strong> · {course.title}</p>
        <Card className="flex flex-col gap-4 p-5">
          {history.map((m) => (
            <div key={m.id} className={cx("flex flex-col gap-1", m.role === "student" && "items-end")}>
              <span className="text-xs text-muted">{m.role === "student" ? displayName(student) : m.role === "tutor" ? "AI tutor" : m.authorName} · {fmtDateTime(new Date(m.createdAt))}{m.escalation ? ` · sent to staff (${m.escalation.toLowerCase()})` : ""}</span>
              <div className={cx("prose-lesson max-w-[85%] rounded-2xl px-4 py-2.5 text-sm [&_.cite]:text-[10px] [&_.cite]:text-muted", m.role === "student" ? "bg-[var(--accent)] text-white" : m.role === "staff" ? "border border-[#BFDDD5] bg-brand-soft" : "bg-paper")} dangerouslySetInnerHTML={{ __html: m.html }} />
            </div>
          ))}
        </Card>
      </>
    );
  }
  const rows = await db
    .select({ studentId: tutorMessages.studentId, courseId: tutorMessages.courseId, n: count(), last: max(tutorMessages.createdAt), name: sql<string>`${users.firstName} || ' ' || ${users.lastName}`, course: courses.title })
    .from(tutorMessages)
    .innerJoin(users, eq(users.id, tutorMessages.studentId))
    .innerJoin(courses, eq(courses.id, tutorMessages.courseId))
    .where(and(eq(tutorMessages.schoolId, schoolId), ...(courseIds ? [inArray(tutorMessages.courseId, courseIds.length ? courseIds : ["00000000-0000-0000-0000-000000000000"])] : [])))
    .groupBy(tutorMessages.studentId, tutorMessages.courseId, users.firstName, users.lastName, courses.title)
    .orderBy(desc(max(tutorMessages.createdAt)))
    .limit(200);
  if (rows.length === 0) return <Empty title="No tutor chats yet" />;
  return (
    <Card className="px-5">
      {rows.map((r) => (
        <Link key={`${r.studentId}:${r.courseId}`} href={`${base}?tab=chats&chat=${r.studentId}:${r.courseId}`} className="flex flex-wrap items-center justify-between gap-3 border-b border-line-soft py-3 text-sm last:border-0 hover:bg-paper">
          <span><strong>{r.name}</strong> · {r.course}</span>
          <span className="text-muted">{Number(r.n)} messages · {r.last ? relative(r.last) : ""}</span>
        </Link>
      ))}
    </Card>
  );
}
