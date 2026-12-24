import Link from "next/link";
import { asc, eq, inArray } from "drizzle-orm";
import { redeemAction } from "@/actions/account";
import { db } from "@/db";
import { lessons, modules } from "@/db/schema";
import { ActionForm, SubmitButton } from "@/components/form";
import { Alert, Badge, Card, LinkButton, ProgressBar, inputCls, LESSON_TYPE_LABEL } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { fmtDate, fmtTime, monthDay } from "@/lib/format";
import { accessState, completedLessonIds, daysLeft, pct, progressForCourses } from "@/lib/learning";
import { activeCourseIds, recentResults, studentEnrollments, upcomingLive } from "@/lib/student";
import { loadVisibleSchool, schoolPath } from "@/lib/tenancy";
import { liveHuddles } from "@/lib/huddle/server";
import { liveCodeAlongs } from "@/lib/pair/server";
import { touchLastSeen } from "@/lib/activity";
import { after } from "next/server";

export const metadata = { title: "My courses" };

export default async function LearnHome({ params, searchParams }: { params: Promise<{ school: string }>; searchParams: Promise<{ redeemed?: string }> }) {
  const { school: slug } = await params;
  const { redeemed } = await searchParams;
  const user = await requireUser();
  const { school } = await loadVisibleSchool(slug);
  after(() => touchLastSeen(school.id, user.id).catch(() => undefined));
  const p = (x = "") => schoolPath(slug, x);

  const rows = await studentEnrollments(user.id, school.id);
  const ids = rows.map((r) => r.c.id);
  const progress = await progressForCourses(user.id, ids);
  const allLessons = ids.length
    ? await db
        .select({ id: lessons.id, title: lessons.title, type: lessons.type, courseId: modules.courseId })
        .from(lessons)
        .innerJoin(modules, eq(modules.id, lessons.moduleId))
        .where(inArray(modules.courseId, ids))
        .orderBy(asc(modules.position), asc(lessons.position), asc(lessons.createdAt))
    : [];
  const done = await completedLessonIds(user.id, allLessons.map((l) => l.id));
  const active = activeCourseIds(rows);
  const live = (await upcomingLive(active)).slice(0, 4);
  const { quizzes, subs } = await recentResults(user.id, ids);
  const liveNow = await liveHuddles(active);
  const codingNow = await liveCodeAlongs(active);

  const activeCount = rows.filter((r) => accessState(r.e) === "active").length;
  const soon = rows.filter((r) => accessState(r.e) === "active" && daysLeft(r.e.expiresAt) <= 5).length;

  return (
    <>
      {redeemed && <Alert tone="ok">Code {redeemed} redeemed. Your access is ready below.</Alert>}
      {liveNow.map(({ h, c }) => (
        <Link key={h.id} href={p(`/learn/${c.slug}?huddle=1`)} className="flex flex-wrap items-center gap-3 rounded-xl bg-[#B42318] px-4 py-3 text-sm font-semibold text-white hover:bg-[#912018]">
          <span className="h-2.5 w-2.5 animate-pulse rounded-full bg-white" aria-hidden="true" />
          Live now: a huddle in {c.title}
          <span className="ml-auto underline">Join</span>
        </Link>
      ))}
      {codingNow.map(({ a, c }) => (
        <Link key={a.id} href={p(`/learn/${c.slug}${a.lessonId ? `/${a.lessonId}` : ""}?codealong=1`)} className="flex flex-wrap items-center gap-3 rounded-xl bg-ink px-4 py-3 text-sm font-semibold text-white hover:bg-black" data-testid="codealong-banner">
          <span className="h-2.5 w-2.5 animate-pulse rounded-full bg-mint" aria-hidden="true" />
          Live now: a code-along in {c.title}
          <span className="ml-auto underline">Join</span>
        </Link>
      ))}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-[30px] font-semibold">Welcome back, {user.firstName}</h1>
          <p className="mt-1.5 text-[15px] text-muted">
            {activeCount === 0 ? "No active courses yet." : `${activeCount} course${activeCount === 1 ? "" : "s"} active.`}
            {soon > 0 && ` ${soon} expire${soon === 1 ? "s" : ""} soon.`}
          </p>
        </div>
        <ActionForm action={redeemAction} className="flex flex-col gap-2">
          <input type="hidden" name="school" value={slug} />
          <div className="flex flex-wrap gap-2">
            <label htmlFor="rc" className="sr-only">Access code</label>
            <input id="rc" name="code" required placeholder="Enter access code" className={`${inputCls} !w-[210px] font-display tracking-wide`} />
            <SubmitButton variant="dark">Redeem</SubmitButton>
          </div>
        </ActionForm>
      </div>

      {rows.length === 0 ? (
        <Card className="p-10 text-center">
          <p className="font-display text-lg font-semibold">No courses yet</p>
          <p className="mt-2 text-sm text-muted">Redeem an access code from {school.name} to unlock a course.</p>
          <LinkButton href={p()} variant="outline" className="mt-5">Browse courses</LinkButton>
        </Card>
      ) : (
        <div className="grid grid-cols-[repeat(auto-fill,minmax(290px,1fr))] gap-5">
          {rows.map(({ e, c }) => {
            const st = accessState(e);
            const dl = daysLeft(e.expiresAt);
            const pr = progress[c.id];
            const v = pct(pr);
            const next = allLessons.find((l) => l.courseId === c.id && !done.has(l.id));
            const first = allLessons.find((l) => l.courseId === c.id);
            const ending = st === "active" && dl <= 5;
            return (
              <Card key={e.id} className="flex flex-col gap-3.5 p-5">
                <div className="flex items-center justify-between gap-2">
                  {st === "active" ? (
                    ending ? <Badge tone="amber">Expires in {dl} day{dl === 1 ? "" : "s"}</Badge> : <Badge tone="green">Active</Badge>
                  ) : st === "revoked" ? (
                    <Badge tone="red">Access removed</Badge>
                  ) : (
                    <Badge tone="grey">Access ended</Badge>
                  )}
                  <span className="text-[13px] text-muted">
                    {st === "active" ? (ending ? `Ends ${fmtDate(e.expiresAt)}` : `${dl} days left`) : `Ended ${fmtDate(e.expiresAt)}`}
                  </span>
                </div>
                <h2 className="text-[19px] leading-snug font-semibold">{c.title}</h2>
                <div>
                  <div className="mb-1.5 flex justify-between text-[13px] text-muted">
                    <span>{pr?.done ?? 0} of {pr?.total ?? 0} lessons</span>
                    <span>{v}%</span>
                  </div>
                  <ProgressBar value={v} color={st !== "active" ? "#8C8F97" : ending ? "#C2410C" : undefined} />
                </div>
                <p className="text-sm leading-snug text-[#4A4D55]">
                  {st === "active"
                    ? next
                      ? `Next: ${LESSON_TYPE_LABEL[next.type]} · ${next.title}`
                      : "All lessons complete."
                    : "Your progress is saved. Redeem a new code to pick up where you left off."}
                  {ending && " Ask the school for a new code to keep going."}
                </p>
                {st === "active" ? (
                  <LinkButton href={p(`/learn/${c.slug}/${(next ?? first)?.id ?? ""}`)} variant={ending ? "dark" : "primary"} className="mt-auto">
                    {v === 0 ? "Start" : next ? "Continue" : "Review"}
                  </LinkButton>
                ) : (
                  <LinkButton href={p("/redeem")} variant="soft" className="mt-auto">Redeem a code</LinkButton>
                )}
              </Card>
            );
          })}
        </div>
      )}

      <div className="flex flex-wrap gap-5">
        <Card className="min-w-0 flex-[1_1_340px] p-5">
          <div className="mb-2 flex items-center justify-between">
            <h2 className="text-lg font-semibold">Upcoming live classes</h2>
            <Link href={p("/learn/live")} className="text-sm font-semibold text-[var(--accent)]">All</Link>
          </div>
          {live.length === 0 && <p className="py-3 text-sm text-muted">Nothing scheduled.</p>}
          {live.map(({ l, c }) => {
            const md = monthDay(l.liveStartsAt!);
            return (
              <div key={l.id} className="flex items-center gap-3.5 border-b border-line-soft py-3 last:border-0">
                <div className="w-12 text-center font-display"><div className="text-xs text-muted">{md.month}</div><div className="text-[22px] font-bold">{md.day}</div></div>
                <div className="min-w-0 grow">
                  <Link href={p(`/learn/${c.slug}/${l.id}`)} className="text-[15px] font-semibold">{l.title}</Link>
                  <div className="text-[13px] text-muted">{fmtTime(l.liveStartsAt!)} · {c.title}</div>
                </div>
                <a href={`/api/ics/${l.id}`} className="text-sm font-semibold whitespace-nowrap text-[var(--accent)]">Add to calendar</a>
              </div>
            );
          })}
        </Card>
        <Card className="min-w-0 flex-[1_1_340px] p-5">
          <div className="mb-2 flex items-center justify-between">
            <h2 className="text-lg font-semibold">Recent results</h2>
            <Link href={p("/learn/results")} className="text-sm font-semibold text-[var(--accent)]">All</Link>
          </div>
          {quizzes.length + subs.length === 0 && <p className="py-3 text-sm text-muted">No quiz or assignment results yet.</p>}
          {[
            ...quizzes.slice(0, 3).map(({ a, l }) => ({ k: a.id, t: `Quiz · ${l.title}`, r: `${a.score}/${a.total} · ${a.passed ? "Passed" : "Not passed"}`, ok: a.passed, at: a.createdAt })),
            ...subs.slice(0, 3).map(({ s, l }) => ({ k: s.id, t: `Assignment · ${l.title}`, r: s.gradedAt ? `${s.grade} / ${l.maxPoints}` : "Awaiting grade", ok: !!s.gradedAt, at: s.submittedAt })),
          ]
            .sort((a, b) => +b.at - +a.at)
            .slice(0, 4)
            .map((x) => (
              <div key={x.k} className="flex justify-between gap-3 border-b border-line-soft py-3 text-[15px] last:border-0">
                <span className="min-w-0 truncate">{x.t}</span>
                <span className={`font-semibold whitespace-nowrap ${x.ok ? "text-[#0B5A4D]" : "text-[#8A5A00]"}`}>{x.r}</span>
              </div>
            ))}
        </Card>
      </div>
    </>
  );
}
