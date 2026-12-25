import "katex/dist/katex.min.css";
import Link from "next/link";
import { and, asc, desc, eq, inArray } from "drizzle-orm";
import { notFound } from "next/navigation";
import {
  deleteCommentAction,
  markCompleteAction,
  postCommentAction,
  submitAssignmentAction,
  submitQuizAction,
} from "@/actions/learn";
import { db } from "@/db";
import { attachments, comments, courses, memberships, quizAttempts, quizQuestions, submissions, users } from "@/db/schema";
import { ActionForm, SubmitButton } from "@/components/form";
import { Alert, Avatar, Badge, Card, LESSON_TYPE_LABEL, LinkButton, ProgressBar, btn, cx, inputCls } from "@/components/ui";
import { displayName, getCurrentUser } from "@/lib/auth";
import { fmtDate, fmtDateTime, relative } from "@/lib/format";
import { accessState, completedLessonIds, daysLeft, getCourseOutline, getEnrollment } from "@/lib/learning";
import { renderMarkdown } from "@/lib/markdown";
import { fileUrl } from "@/lib/storage";
import { isAdminRole, isStaffRole, loadVisibleSchool, schoolPath } from "@/lib/tenancy";
import { embedUrl } from "@/lib/video";
import { TutorPanel } from "@/components/tutor-panel";
import { HuddleDock } from "@/components/huddle-dock";
import { huddlesEnabled, liveHuddle, realtimeProps } from "@/lib/huddle/server";
import { CodeAlong } from "@/components/pair/code-along";
import { ActivityBeacon } from "@/components/activity-beacon";
import { CourseOutline } from "@/components/course-outline";
import { recordLessonView } from "@/lib/activity";
import { after } from "next/server";
import { CopyCode } from "@/components/pair/copy-code";
import { codeAlongsEnabled, liveCodeAlong, savedCodeAlong } from "@/lib/pair/server";
import { LANG_NAME, type PairLang } from "@/lib/pair/config";
import { setCodeAlongSharedAction } from "@/actions/code-along";
import { chatHistory, tutorStatus } from "@/lib/ai/tutor";
import { citationHref, toView } from "@/lib/ai/tutor-view";
import { markCitations, renderRich } from "@/lib/ai/render";
import type { Lesson } from "@/db/schema";

type Params = { school: string; course: string; lesson: string };
type Search = { tab?: string; attempt?: string; error?: string; retake?: string; tutor?: string; huddle?: string; codealong?: string; ok?: string };

export default async function LessonPage({ params, searchParams }: { params: Promise<Params>; searchParams: Promise<Search> }) {
  const { school: slug, course: cslug, lesson: lessonId } = await params;
  const sp = await searchParams;
  const { school, user, role } = await loadVisibleSchool(slug);
  const staff = isStaffRole(role);
  const [course] = await db.select().from(courses).where(and(eq(courses.schoolId, school.id), eq(courses.slug, cslug))).limit(1);
  if (!course || (course.status !== "PUBLISHED" && !staff)) notFound();

  const outline = await getCourseOutline(course.id);
  const flat = outline.flatMap((m) => m.lessons.map((l) => ({ ...l, moduleTitle: m.title, modulePos: m.position })));
  const idx = flat.findIndex((l) => l.id === lessonId);
  if (idx < 0) notFound();
  const lesson = flat[idx];
  const mod = outline.find((m) => m.id === lesson.moduleId)!;
  const modIdx = outline.indexOf(mod);
  const lessonNo = mod.lessons.findIndex((l) => l.id === lesson.id) + 1;
  const prev = flat[idx - 1];
  const next = flat[idx + 1];

  const enrollment = user ? await getEnrollment(user.id, course.id) : null;
  const state = accessState(enrollment);
  const canView = staff || state === "active" || lesson.isPreview;
  const canParticipate = !!user && (staff || state === "active");
  const done = user ? await completedLessonIds(user.id, flat.map((l) => l.id)) : new Set<string>();
  const pctDone = flat.length ? Math.round((done.size / flat.length) * 100) : 0;
  const tutor = user && canParticipate ? await tutorStatus(school.id, user.id) : null;
  const canLead = isAdminRole(role) || (role === "INSTRUCTOR" && course.instructorId === user?.id);
  const huddle = user && canParticipate && huddlesEnabled() ? { ...realtimeProps(user), live: !!(await liveHuddle(course.id)), canLead } : null;
  const codeAlong = user && canParticipate && codeAlongsEnabled() ? { ...realtimeProps(user), live: !!(await liveCodeAlong(course.id)), canLead } : null;
  const savedCode = canView && codeAlongsEnabled() ? await savedCodeAlong(lesson.id, canLead) : null;
  // Learner activity for reports (staff browsing isn't counted).
  const tracked = !!user && !staff && canParticipate;
  if (tracked) after(() => recordLessonView({ userId: user.id, lessonId: lesson.id, courseId: course.id, schoolId: school.id }).catch(() => undefined));
  const tutorHistory = tutor?.enabled ? (await chatHistory(user!.id, course.id)).map((m) => toView(m, slug, cslug)) : [];
  const p = (x = "") => schoolPath(slug, x);
  const lessonHref = (id: string, q = "") => p(`/learn/${cslug}/${id}${q}`);

  return (
    <div className="min-h-screen">
      <header className="border-b border-line bg-white">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2.5 px-4 py-3 sm:px-6 sm:py-3.5">
          <Link href={user ? p("/learn") : p(`/courses/${cslug}`)} className="text-sm font-semibold text-[var(--accent)]">
            ← {user ? "My courses" : "Course page"}
          </Link>
          <span className="grow font-display text-[17px] font-semibold">{course.title}</span>
          {user && (
            <div className="flex items-center gap-2.5 text-[13px] text-muted">
              <span>{pctDone}% complete</span>
              <div className="w-[140px]"><ProgressBar value={pctDone} /></div>
            </div>
          )}
          {enrollment && state === "active" && (
            <Badge tone={daysLeft(enrollment.expiresAt) <= 5 ? "amber" : "green"}>{daysLeft(enrollment.expiresAt)} days of access left</Badge>
          )}
          {huddle && (
            <HuddleDock
              url={huddle.url}
              token={huddle.token}
              me={huddle.me}
              courseId={course.id}
              lessonId={lesson.id}
              canLead={huddle.canLead}
              initialLive={huddle.live}
              autoJoin={sp.huddle === "1"}
            />
          )}
          {tracked && <ActivityBeacon lessonId={lesson.id} />}
          {codeAlong && (
            <CodeAlong
              url={codeAlong.url}
              token={codeAlong.token}
              me={codeAlong.me}
              courseId={course.id}
              lessonId={lesson.id}
              canLead={codeAlong.canLead}
              initialActive={codeAlong.live}
              autoJoin={sp.codealong === "1"}
            />
          )}
          {tutor?.enabled && (
            <TutorPanel
              courseId={course.id}
              lessonId={lesson.id}
              name={tutor.name}
              initial={tutorHistory}
              remaining={tutor.remaining}
              dailyLimit={tutor.dailyLimit}
              startOpen={sp.tutor === "1"}
            />
          )}
          {staff && <LinkButton href={p(`/admin/courses/${course.id}`)} variant="outline" size="sm">Edit course</LinkButton>}
        </div>
      </header>

      <div className="flex min-h-[calc(100vh-4rem)] flex-col lg:flex-row">
        <CourseOutline position={`Lesson ${idx + 1} of ${flat.length} · ${lesson.title}`}>
          {outline.map((m) => (
            <div key={m.id} className="px-5 pb-4">
              <p className="mb-2 text-xs font-semibold tracking-[0.06em] text-muted uppercase">{m.title}</p>
              {m.lessons.map((l) => {
                const isNow = l.id === lesson.id;
                const isDone = done.has(l.id);
                const locked = !(staff || state === "active" || l.isPreview);
                return (
                  <Link
                    key={l.id}
                    href={lessonHref(l.id)}
                    aria-current={isNow ? "page" : undefined}
                    className={cx("flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm", isNow ? "bg-brand-soft font-semibold" : "hover:bg-paper")}
                  >
                    <span
                      aria-hidden="true"
                      className={cx(
                        "flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-full border-[1.5px] text-[11px] text-white",
                        isDone ? "border-[var(--accent)] bg-[var(--accent)]" : isNow ? "border-[var(--accent)] bg-white" : "border-[#B9B6AC] bg-white",
                      )}
                    >
                      {isDone ? "✓" : ""}
                    </span>
                    <span className="grow">{l.title}</span>
                    <span className="text-xs text-muted">{locked ? "Locked" : LESSON_TYPE_LABEL[l.type]}</span>
                    {isDone && <span className="sr-only">(completed)</span>}
                  </Link>
                );
              })}
            </div>
          ))}
        </CourseOutline>

        <main className="min-w-0 flex-[999_1_560px] px-4 py-5 sm:p-7">
          <div className="mx-auto flex max-w-[860px] flex-col gap-6">
            {!canView ? (
              <Locked slug={slug} courseSlug={cslug} state={state} expiresAt={enrollment?.expiresAt} signedIn={!!user} lessonPath={lessonHref(lesson.id)} />
            ) : (
              <>
                {lesson.type === "VIDEO" && <VideoBlock lesson={lesson} />}

                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div>
                    <p className="mb-1 text-[13px] text-muted">Module {modIdx + 1} · Lesson {lessonNo} · {LESSON_TYPE_LABEL[lesson.type]}</p>
                    <h1 className="text-[28px] leading-tight font-semibold">{lesson.title}</h1>
                  </div>
                  <div className="flex gap-2">
                    {prev && <LinkButton href={lessonHref(prev.id)} variant="outline">Previous</LinkButton>}
                    {canParticipate && !["QUIZ", "ASSIGNMENT"].includes(lesson.type) && !done.has(lesson.id) ? (
                      <form action={markCompleteAction}>
                        <input type="hidden" name="lessonId" value={lesson.id} />
                        <input type="hidden" name="next" value={next ? lessonHref(next.id) : lessonHref(lesson.id)} />
                        <SubmitButton>{next ? "Mark complete & next" : "Mark complete"}</SubmitButton>
                      </form>
                    ) : (
                      next && <LinkButton href={lessonHref(next.id)}>Next lesson</LinkButton>
                    )}
                  </div>
                </div>

                {!user && lesson.isPreview && (
                  <Alert tone="info">
                    This is a free preview. <Link href={p("/redeem")} className="font-semibold underline">Redeem a code</Link> to unlock the whole course.
                  </Alert>
                )}

                {lesson.type === "TEXT" && <Markdown md={lesson.body} />}
                {(lesson.type === "PDF" || lesson.type === "FILE") && <FileBlock lesson={lesson} />}
                {lesson.type === "LIVE" && <LiveBlock lesson={lesson} canJoin={canParticipate} />}
                {lesson.type === "QUIZ" && (
                  <QuizBlock lesson={lesson} userId={user?.id ?? null} canParticipate={canParticipate} staff={staff} sp={sp} hrefBase={lessonHref(lesson.id)} />
                )}
                {lesson.type === "ASSIGNMENT" && <AssignmentBlock lesson={lesson} userId={user?.id ?? null} canParticipate={canParticipate} />}

                {savedCode && (
                  <Card className="flex flex-col gap-3 p-5" id="code-along">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="grow font-display text-[17px] font-semibold">Code from the code-along</h2>
                      <Badge tone="grey">{LANG_NAME[savedCode.lang as PairLang] ?? savedCode.lang}</Badge>
                      <span className="text-xs text-muted">{fmtDate(savedCode.startedAt)}</span>
                      {canLead && !savedCode.shared && <Badge tone="amber">Hidden from students</Badge>}
                    </div>
                    {sp.ok === "codealong-shared" && <Alert tone="ok">Students can see this code again.</Alert>}
                    {sp.ok === "codealong-hidden" && <Alert tone="ok">Hidden from students. Only staff see it now.</Alert>}
                    <pre className="max-h-[420px] overflow-auto rounded-lg border border-line bg-paper p-3.5 font-mono text-[13px] leading-relaxed" data-testid="saved-code">{savedCode.code}</pre>
                    <div className="flex flex-wrap gap-2">
                      <CopyCode code={savedCode.code} />
                      {canLead && (
                        <form action={setCodeAlongSharedAction}>
                          <input type="hidden" name="school" value={slug} />
                          <input type="hidden" name="id" value={savedCode.id} />
                          <input type="hidden" name="shared" value={savedCode.shared ? "0" : "1"} />
                          <input type="hidden" name="back" value={lessonHref(lesson.id)} />
                          <SubmitButton variant="ghost" size="sm">{savedCode.shared ? "Hide from students" : "Show to students"}</SubmitButton>
                        </form>
                      )}
                    </div>
                  </Card>
                )}

                <Tabs lesson={lesson} tab={sp.tab} hrefBase={lessonHref(lesson.id)} canParticipate={canParticipate} userId={user?.id ?? null} schoolId={school.id} staff={staff} slug={slug} courseSlug={cslug} />

                {!next && done.size === flat.length && flat.length > 0 && course.certificateEnabled && user && (
                  <Alert tone="ok">
                    You&apos;ve finished the course. <Link href={p("/learn/certificates")} className="font-semibold underline">Get your certificate</Link>.
                  </Alert>
                )}
              </>
            )}
          </div>
        </main>
      </div>
    </div>
  );
}

function Markdown({ md }: { md: string | null }) {
  if (!md) return null;
  return <div className="prose-lesson" dangerouslySetInnerHTML={{ __html: renderMarkdown(md) }} />;
}

function Locked({ slug, courseSlug, state, expiresAt, signedIn, lessonPath }: { slug: string; courseSlug: string; state: string; expiresAt?: Date; signedIn: boolean; lessonPath: string }) {
  return (
    <Card className="flex flex-col items-center gap-3 p-12 text-center">
      <p className="font-display text-xl font-semibold">This lesson is locked</p>
      <p className="max-w-md text-[15px] text-muted">
        {state === "expired" && expiresAt
          ? `Your access ended on ${fmtDate(expiresAt)}. Your progress is saved: renew to carry on where you left off.`
          : state === "revoked"
            ? "Your access to this course was removed by the school. Contact them if you think this is a mistake."
            : "Redeem an access code from the school to unlock this course for 30 days."}
      </p>
      <div className="mt-2 flex flex-wrap justify-center gap-2">
        {state === "expired" && <LinkButton href={schoolPath(slug, `/renew/${courseSlug}`)}>Renew my access</LinkButton>}
        <LinkButton href={schoolPath(slug, "/redeem")} variant={state === "expired" ? "outline" : "primary"}>Redeem a code</LinkButton>
        {!signedIn && <LinkButton href={`/login?next=${encodeURIComponent(lessonPath)}`} variant="outline">Sign in</LinkButton>}
      </div>
    </Card>
  );
}

function VideoBlock({ lesson }: { lesson: Lesson }) {
  if (lesson.videoProvider === "UPLOAD" && lesson.fileKey)
    return (
      <video controls preload="metadata" className="aspect-video w-full rounded-[14px] bg-[#1C1F26]" src={fileUrl(lesson.fileKey)!}>
        Your browser can&apos;t play this video.
      </video>
    );
  const src = embedUrl(lesson.videoProvider, lesson.videoUrl);
  if (!src)
    return <div className="flex aspect-video items-center justify-center rounded-[14px] bg-[#1C1F26] text-[#C9C7C0]">The video hasn&apos;t been added yet.</div>;
  return (
    <div className="aspect-video overflow-hidden rounded-[14px] bg-[#1C1F26]">
      <iframe
        src={src}
        title={lesson.title}
        className="h-full w-full"
        allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; fullscreen"
        allowFullScreen
        referrerPolicy="strict-origin-when-cross-origin"
      />
    </div>
  );
}

function FileBlock({ lesson }: { lesson: Lesson }) {
  if (!lesson.fileKey) return <Alert tone="warn">The file for this lesson hasn&apos;t been uploaded yet.</Alert>;
  const url = fileUrl(lesson.fileKey)!;
  return (
    <div className="flex flex-col gap-3">
      {lesson.type === "PDF" && <iframe src={url} title={lesson.fileName ?? lesson.title} className="h-[75vh] w-full rounded-[14px] border border-line bg-white" />}
      <Card className="flex flex-wrap items-center justify-between gap-3 p-4">
        <span className="text-sm font-medium">{lesson.fileName}</span>
        <a href={url} download className={btn("outline", "sm")}>Download</a>
      </Card>
    </div>
  );
}

function LiveBlock({ lesson, canJoin }: { lesson: Lesson; canJoin: boolean }) {
  const start = lesson.liveStartsAt;
  const end = start ? new Date(start.getTime() + (lesson.liveDurationMin ?? 60) * 60_000) : null;
  const now = new Date();
  const status = !start ? "unscheduled" : now > end! ? "ended" : now >= new Date(start.getTime() - 15 * 60_000) ? "open" : "upcoming";
  return (
    <Card className="flex flex-wrap items-center gap-5 p-6">
      <div className="min-w-0 grow">
        <p className="text-sm text-muted">Live class</p>
        <p className="font-display text-xl font-semibold">{start ? fmtDateTime(start) : "Time to be announced"}</p>
        {lesson.liveDurationMin && <p className="text-sm text-muted">{lesson.liveDurationMin} minutes</p>}
      </div>
      {start && status !== "ended" && <a href={`/api/ics/${lesson.id}`} className={btn("outline")}>Add to calendar</a>}
      {canJoin && lesson.liveUrl && status !== "ended" && (
        <a href={lesson.liveUrl} target="_blank" rel="noopener noreferrer" className={btn(status === "open" ? "primary" : "dark")}>
          {status === "open" ? "Join now" : "Meeting link"}
        </a>
      )}
      {status === "ended" && <Badge tone="grey">This session has ended</Badge>}
    </Card>
  );
}

async function QuizBlock({
  lesson,
  userId,
  canParticipate,
  staff,
  sp,
  hrefBase,
}: {
  lesson: Lesson;
  userId: string | null;
  canParticipate: boolean;
  staff: boolean;
  sp: Search;
  hrefBase: string;
}) {
  const qs = await db.select().from(quizQuestions).where(eq(quizQuestions.lessonId, lesson.id)).orderBy(asc(quizQuestions.position));
  if (qs.length === 0) return <Alert tone="warn">This quiz has no questions yet.</Alert>;
  const attempts = userId
    ? await db
        .select()
        .from(quizAttempts)
        .where(and(eq(quizAttempts.userId, userId), eq(quizAttempts.lessonId, lesson.id)))
        .orderBy(desc(quizAttempts.createdAt))
    : [];
  const best = attempts.reduce<(typeof attempts)[number] | null>((b, a) => (!b || a.score > b.score ? a : b), null);
  const left = lesson.maxAttempts ? Math.max(0, lesson.maxAttempts - attempts.length) : null;
  const review = sp.attempt ? attempts.find((a) => a.id === sp.attempt) : null;
  const showForm = canParticipate && !review && (staff || left === null || left > 0) && (sp.retake === "1" || !attempts.some((a) => a.passed));

  return (
    <div className="flex flex-col gap-5">
      <Card className="flex flex-wrap items-center gap-x-8 gap-y-2 p-5 text-sm">
        <span><strong>{qs.length}</strong> questions</span>
        <span>Pass mark <strong>{lesson.passMark}%</strong></span>
        <span>{lesson.maxAttempts ? <><strong>{left}</strong> of {lesson.maxAttempts} attempts left</> : "Unlimited attempts"}</span>
        {best && <span>Best score <strong>{best.score}/{best.total}</strong> {best.passed ? "· Passed" : ""}</span>}
      </Card>
      {lesson.body && <Markdown md={lesson.body} />}
      {sp.error === "no-attempts" && <Alert tone="error">You&apos;ve used all your attempts for this quiz.</Alert>}

      {review && (
        <>
          <Alert tone={review.passed ? "ok" : "warn"}>
            You scored <strong>{review.score} out of {review.total}</strong> ({Math.round((review.score / review.total) * 100)}%).{" "}
            {review.passed ? "Passed. This lesson is complete." : `You need ${lesson.passMark}% to pass.`}
          </Alert>
          <ol className="flex flex-col gap-4">
            {qs.map((q, i) => {
              const chosen = review.answers[q.id];
              const right = q.options.find((o) => o.correct);
              const ok = chosen === right?.id;
              return (
                <Card key={q.id} className="p-5">
                  <p className="mb-3 font-semibold">{i + 1}. {q.prompt}</p>
                  <ul className="flex flex-col gap-1.5 text-sm">
                    {q.options.map((o) => (
                      <li
                        key={o.id}
                        className={cx(
                          "rounded-lg border px-3 py-2",
                          o.id === chosen && ok && "border-[#9CCBBE] bg-brand-soft",
                          o.id === chosen && !ok && "border-[#F3C9A6] bg-[#FDF0E7]",
                          o.id !== chosen && "border-line-soft",
                        )}
                      >
                        {o.text}
                        {o.id === chosen && <span className="ml-2 text-xs font-semibold">{ok ? "✓ Your answer" : "✗ Your answer"}</span>}
                      </li>
                    ))}
                  </ul>
                </Card>
              );
            })}
          </ol>
          {canParticipate && (staff || left === null || left > 0) && (
            <div><LinkButton href={`${hrefBase}?retake=1`} variant="outline">Try again</LinkButton></div>
          )}
        </>
      )}

      {!review && attempts.some((a) => a.passed) && sp.retake !== "1" && (
        <div className="flex flex-wrap items-center gap-3">
          <Alert tone="ok">You passed this quiz.</Alert>
          <LinkButton href={`${hrefBase}?attempt=${attempts.find((a) => a.passed)!.id}`} variant="outline" size="sm">Review answers</LinkButton>
          {(staff || left === null || left > 0) && <LinkButton href={`${hrefBase}?retake=1`} variant="ghost" size="sm">Retake</LinkButton>}
        </div>
      )}

      {showForm && (
        <form action={submitQuizAction} className="flex flex-col gap-4">
          <input type="hidden" name="lessonId" value={lesson.id} />
          {qs.map((q, i) => (
            <fieldset key={q.id} className="rounded-[14px] border border-line bg-white p-5">
              <legend className="sr-only">Question {i + 1}</legend>
              <p className="mb-3 font-semibold">{i + 1}. {q.prompt}</p>
              <div className="flex flex-col gap-2">
                {q.options.map((o) => (
                  <label key={o.id} className="flex cursor-pointer items-center gap-3 rounded-lg border border-line-soft px-3 py-2.5 text-sm has-[:checked]:border-[var(--accent)] has-[:checked]:bg-brand-soft">
                    <input type="radio" name={`q_${q.id}`} value={o.id} required className="accent-[var(--accent)]" />
                    {o.text}
                  </label>
                ))}
              </div>
            </fieldset>
          ))}
          <div><SubmitButton size="lg" pendingText="Marking…">Submit answers</SubmitButton></div>
        </form>
      )}
      {!canParticipate && !review && <Alert tone="info">Redeem an access code to take this quiz.</Alert>}
      {canParticipate && !showForm && !review && left === 0 && !attempts.some((a) => a.passed) && (
        <Alert tone="warn">You&apos;ve used all your attempts. Contact your instructor if you need another try.</Alert>
      )}
    </div>
  );
}

async function AssignmentBlock({ lesson, userId, canParticipate }: { lesson: Lesson; userId: string | null; canParticipate: boolean }) {
  const [sub] = userId
    ? await db.select().from(submissions).where(and(eq(submissions.lessonId, lesson.id), eq(submissions.userId, userId))).limit(1)
    : [];
  return (
    <div className="flex flex-col gap-5">
      <Markdown md={lesson.body} />
      <p className="text-sm text-muted">Marked out of {lesson.maxPoints}.</p>
      {sub && (
        <Card className="flex flex-col gap-2 p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="font-semibold">Your submission</p>
            {sub.gradedAt ? <Badge tone="green">Grade: {sub.grade} / {lesson.maxPoints}</Badge> : <Badge tone="yellow">Awaiting grade</Badge>}
          </div>
          <p className="text-sm text-muted">Submitted {fmtDateTime(sub.submittedAt)}</p>
          {sub.fileKey && <a href={fileUrl(sub.fileKey)!} className="text-sm font-semibold text-[var(--accent)]">{sub.fileName}</a>}
          {sub.note && <p className="text-sm whitespace-pre-line">{sub.note}</p>}
          {sub.feedback && <p className="mt-2 rounded-lg bg-paper p-3 text-sm whitespace-pre-line"><strong>Feedback:</strong> {sub.feedback}</p>}
        </Card>
      )}
      {canParticipate && !sub?.gradedAt && (
        <Card className="p-5">
          <h2 className="mb-3 text-lg font-semibold">{sub ? "Update your submission" : "Submit your work"}</h2>
          <ActionForm action={submitAssignmentAction} className="flex flex-col gap-3">
            <input type="hidden" name="lessonId" value={lesson.id} />
            <label htmlFor="file" className="text-sm font-semibold">File</label>
            <input id="file" type="file" name="file" className="text-sm" />
            <label htmlFor="note" className="text-sm font-semibold">Note to your instructor (optional)</label>
            <textarea id="note" name="note" rows={3} className={inputCls} defaultValue={sub?.note ?? ""} />
            <div><SubmitButton pendingText="Uploading…">{sub ? "Update submission" : "Submit"}</SubmitButton></div>
          </ActionForm>
        </Card>
      )}
      {!canParticipate && <Alert tone="info">Redeem an access code to submit this assignment.</Alert>}
    </div>
  );
}

async function Tabs({
  lesson,
  tab,
  hrefBase,
  canParticipate,
  userId,
  schoolId,
  staff,
  slug,
  courseSlug,
}: {
  lesson: Lesson;
  tab?: string;
  hrefBase: string;
  canParticipate: boolean;
  userId: string | null;
  schoolId: string;
  staff: boolean;
  slug: string;
  courseSlug: string;
}) {
  const files = await db.select().from(attachments).where(eq(attachments.lessonId, lesson.id)).orderBy(asc(attachments.createdAt));
  const posts = lesson.discussionEnabled
    ? await db
        .select({ c: comments, u: users })
        .from(comments)
        .innerJoin(users, eq(users.id, comments.userId))
        .where(eq(comments.lessonId, lesson.id))
        .orderBy(asc(comments.createdAt))
    : [];
  const authorIds = [...new Set(posts.map((x) => x.u.id))];
  const staffIds = new Set(
    authorIds.length
      ? (
          await db
            .select({ userId: memberships.userId, role: memberships.role })
            .from(memberships)
            .where(and(eq(memberships.schoolId, schoolId), inArray(memberships.userId, authorIds)))
        )
          .filter((m) => isStaffRole(m.role))
          .map((m) => m.userId)
      : [],
  );
  const visible = posts.filter((x) => !x.c.deletedAt || posts.some((r) => r.c.parentId === x.c.id));
  const notesShown = !["TEXT", "QUIZ", "ASSIGNMENT"].includes(lesson.type) && !!lesson.body;
  const tabs = [
    notesShown && { id: "notes", label: "Notes" },
    files.length > 0 && { id: "resources", label: `Resources (${files.length})` },
    lesson.discussionEnabled && { id: "discussion", label: `Discussion (${visible.filter((x) => !x.c.deletedAt).length})` },
  ].filter(Boolean) as { id: string; label: string }[];
  if (tabs.length === 0) return null;
  const active = tabs.find((t) => t.id === tab)?.id ?? tabs[0].id;
  const top = visible.filter((x) => !x.c.parentId);

  const Post = ({ x, reply }: { x: (typeof posts)[number]; reply?: boolean }) => (
    <article className={cx("flex gap-3", reply && "pl-12")}>
      <Avatar name={displayName(x.u)} color={staffIds.has(x.u.id) ? "#9A3412" : "#1E3A5F"} />
      <div className="min-w-0 grow rounded-[10px] border border-line bg-white px-4 py-3.5">
        <div className="mb-1.5 flex flex-wrap items-center gap-2">
          <span className="text-sm font-semibold">{displayName(x.u)}</span>
          {staffIds.has(x.u.id) && <Badge tone="green" className="!px-2 !py-0.5 !text-[11px]">Instructor</Badge>}
          {x.c.aiAssisted && <Badge tone="purple" className="!px-2 !py-0.5 !text-[11px]">Drafted with AI · checked by {x.u.firstName}</Badge>}
          <span className="text-xs text-muted">{relative(x.c.createdAt)}</span>
          {!x.c.deletedAt && (x.u.id === userId || staff) && (
            <form action={deleteCommentAction} className="ml-auto">
              <input type="hidden" name="commentId" value={x.c.id} />
              <button className="text-xs text-muted hover:text-danger">Delete</button>
            </form>
          )}
        </div>
        {x.c.aiAssisted && !x.c.deletedAt ? (
          <>
            <div
              className="prose-lesson text-sm [&_.cite]:ml-0.5 [&_.cite]:rounded [&_.cite]:bg-line-soft [&_.cite]:px-1 [&_.cite]:text-[10px] [&_.cite]:text-muted"
              dangerouslySetInnerHTML={{ __html: markCitations(renderRich(x.c.body)) }}
            />
            {x.c.citations.length > 0 && (
              <details className="mt-2 text-xs">
                <summary className="cursor-pointer text-muted">Sources ({x.c.citations.length})</summary>
                <ul className="mt-1.5 flex flex-col gap-1">
                  {x.c.citations.map((c) => {
                    const href = citationHref(c, slug, courseSlug);
                    return (
                      <li key={c.label}>
                        <strong>{c.label}</strong> {href ? <a href={href} className="text-[var(--accent)] hover:underline">{c.title.replace(/^.*? › /, "")}</a> : c.title}
                        {c.page ? ` · page ${c.page}` : ""}
                      </li>
                    );
                  })}
                </ul>
              </details>
            )}
          </>
        ) : (
          <p className={cx("text-sm leading-relaxed whitespace-pre-line", x.c.deletedAt ? "text-muted italic" : "text-body")}>
            {x.c.deletedAt ? "This comment was deleted." : x.c.body}
          </p>
        )}
        {!reply && canParticipate && !x.c.deletedAt && (
          <details className="mt-2">
            <summary className="cursor-pointer text-xs font-semibold text-[var(--accent)]">Reply</summary>
            <ActionForm action={postCommentAction} resetOnSuccess className="mt-2 flex flex-col gap-2">
              <input type="hidden" name="lessonId" value={lesson.id} />
              <input type="hidden" name="parentId" value={x.c.id} />
              <label htmlFor={`r-${x.c.id}`} className="sr-only">Reply</label>
              <textarea id={`r-${x.c.id}`} name="body" rows={2} required className={inputCls} />
              <div><SubmitButton size="sm" variant="dark">Reply</SubmitButton></div>
            </ActionForm>
          </details>
        )}
      </div>
    </article>
  );

  return (
    <section className="flex flex-col gap-5">
      <div role="tablist" className="flex flex-wrap gap-1 border-b border-line">
        {tabs.map((t) => (
          <Link
            key={t.id}
            role="tab"
            aria-selected={active === t.id}
            href={`${hrefBase}?tab=${t.id}`}
            scroll={false}
            className={cx("px-3.5 py-2.5 text-sm", active === t.id ? "border-b-2 border-[var(--accent)] font-semibold" : "text-muted")}
          >
            {t.label}
          </Link>
        ))}
      </div>
      {active === "notes" && <Markdown md={lesson.body} />}
      {active === "resources" && (
        <div className="flex flex-col gap-2">
          {files.map((f) => (
            <Card key={f.id} className="flex items-center justify-between gap-3 px-4 py-3 text-sm">
              <span>{f.name}</span>
              <a href={fileUrl(f.key)!} download className="font-semibold text-[var(--accent)]">Download</a>
            </Card>
          ))}
        </div>
      )}
      {active === "discussion" && (
        <div className="flex flex-col gap-4">
          {canParticipate ? (
            <ActionForm action={postCommentAction} resetOnSuccess className="flex flex-col gap-2">
              <input type="hidden" name="lessonId" value={lesson.id} />
              <label htmlFor="new-comment" className="sr-only">Ask a question</label>
              <textarea id="new-comment" name="body" rows={2} required placeholder="Ask a question about this lesson…" className={inputCls} />
              <div className="flex justify-end"><SubmitButton variant="dark" size="sm">Post</SubmitButton></div>
            </ActionForm>
          ) : (
            <p className="text-sm text-muted">Redeem an access code to join the discussion.</p>
          )}
          {top.length === 0 && <p className="text-sm text-muted">No questions yet.</p>}
          {top.map((x) => (
            <div key={x.c.id} className="flex flex-col gap-3">
              <Post x={x} />
              {visible.filter((r) => r.c.parentId === x.c.id).map((r) => <Post key={r.c.id} x={r} reply />)}
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
