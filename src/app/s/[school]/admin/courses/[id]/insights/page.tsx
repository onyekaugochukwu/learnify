import Link from "next/link";
import { FilterBar } from "@/components/reports/filter-bar";
import { Badge, Card, LESSON_TYPE_LABEL } from "@/components/ui";
import { fmtDate } from "@/lib/format";
import { RANGES, filterQuery, fmtDuration, parseFilters, pctText } from "@/lib/reports/filters";
import { assignmentStats, biggestDrop, lessonFunnel, questionStats, tutorTopics } from "@/lib/reports/insights";
import { schoolPath } from "@/lib/tenancy";
import { CourseHeader } from "../course-tabs";
import { loadEditableCourse } from "../load";

export const metadata = { title: "Course insights" };

const th = "border-b border-line-soft bg-[#FAF9F6] px-3 py-2.5 text-left text-xs font-semibold tracking-[0.04em] text-muted uppercase";
const td = "border-b border-line-soft px-3 py-2.5 align-top";
const num = `${td} text-right tabular-nums`;
const BAR = "#257de0";

function Meter({ value, label }: { value: number; label: string }) {
  return (
    <div className="flex items-center gap-2">
      <div className="h-2.5 w-full min-w-[80px] overflow-hidden rounded-full bg-[#EEF0F3]" aria-hidden="true">
        <div className="h-full rounded-full" style={{ width: `${Math.max(0, Math.min(100, value))}%`, background: BAR }} />
      </div>
      <span className="w-10 shrink-0 text-right text-[13px] tabular-nums">{label}</span>
    </div>
  );
}

export default async function InsightsPage({ params, searchParams }: { params: Promise<{ school: string; id: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { school: slug, id } = await params;
  const sp = await searchParams;
  const { course } = await loadEditableCourse(slug, id);
  const f = parseFilters({ range: "90d", ...sp });
  const r = { from: f.from, to: f.to };
  const [funnel, questions, tutor, assignments] = await Promise.all([lessonFunnel(course.id, r), questionStats(course.id, r), tutorTopics(course.id, r), assignmentStats(course.id, r)]);
  const drop = biggestDrop(funnel.lessons, funnel.learners);
  const anyOpened = funnel.lessons.some((l) => l.opened > 0);
  const hardest = questions.filter((q) => q.answered >= 3).sort((a, b) => a.correct / a.answered - b.correct / b.answered).slice(0, 8);
  const rangeText = f.range === "custom" ? `${fmtDate(f.from)} – ${fmtDate(f.to)}` : RANGES[f.range].toLowerCase();
  const lessonHref = (lessonId: string) => `${schoolPath(slug, `/admin/courses/${course.id}`)}?lesson=${lessonId}`;
  const reportsHref = `${schoolPath(slug, "/admin/reports")}?${filterQuery({ ...f, courseId: course.id, batchId: null })}`;

  return (
    <>
      <CourseHeader slug={slug} course={course} active="insights" />
      <div className="flex flex-wrap items-end justify-between gap-3">
        <FilterBar ranges={RANGES} range={f.range} from={f.from.toISOString().slice(0, 10)} to={f.to.toISOString().slice(0, 10)} courses={[]} course="" batches={[]} batch="" />
        <Link href={reportsHref} className="text-sm font-semibold text-[var(--accent)] underline-offset-2 hover:underline">This course in Reports</Link>
      </div>

      <section className="flex flex-col gap-3" data-testid="insights-funnel">
        <div>
          <h2 className="text-lg font-semibold">Where learners stop</h2>
          <p className="text-[13px] text-muted">
            The {funnel.learners} {funnel.learners === 1 ? "learner" : "learners"} who enrolled {rangeText}: how many completed each lesson, in course order.
            {drop && " The biggest drop is marked: worth a look at that lesson."}
          </p>
        </div>
        <Card className="overflow-x-auto">
          <table className="w-full min-w-[720px] border-collapse text-sm">
            <thead>
              <tr>
                <th scope="col" className={th}>Lesson</th>
                <th scope="col" className={`${th} w-[34%]`}>Completed</th>
                {anyOpened && <th scope="col" className={`${th} text-right`}>Opened</th>}
                <th scope="col" className={`${th} text-right`}>Avg time</th>
                <th scope="col" className={`${th} text-right`}>Comments</th>
              </tr>
            </thead>
            <tbody>
              {funnel.lessons.map((l, i) => {
                const share = funnel.learners ? (l.completed / funnel.learners) * 100 : 0;
                return (
                  <tr key={l.lessonId} className={l.lessonId === drop ? "bg-[#FFF8EA]" : undefined} data-drop={l.lessonId === drop ? "1" : undefined}>
                    <th scope="row" className={`${td} text-left font-normal`}>
                      <span className="mr-1.5 text-xs text-muted tabular-nums">{i + 1}.</span>
                      <Link href={lessonHref(l.lessonId)} className="font-semibold hover:underline">{l.title}</Link>
                      <span className="block text-xs text-muted">{l.module} · {LESSON_TYPE_LABEL[l.type as keyof typeof LESSON_TYPE_LABEL] ?? l.type}</span>
                      {l.lessonId === drop && <Badge tone="amber" className="mt-1">Biggest drop</Badge>}
                    </th>
                    <td className={td}>
                      <Meter value={share} label={funnel.learners ? `${Math.round(share)}%` : "—"} />
                      <span className="text-xs text-muted">{l.completed} of {funnel.learners}</span>
                    </td>
                    {anyOpened && <td className={num}>{l.opened}</td>}
                    <td className={num}>{fmtDuration(l.avgSeconds)}</td>
                    <td className={num}>{l.comments}</td>
                  </tr>
                );
              })}
              {!funnel.lessons.length && (
                <tr>
                  <td className={`${td} text-muted`} colSpan={5}>This course has no lessons yet.</td>
                </tr>
              )}
            </tbody>
          </table>
        </Card>
        {anyOpened && <p className="text-xs text-muted">“Opened” and time are counted from when activity tracking began, so they can be lower than “Completed” for learners who studied before then.</p>}
      </section>

      <section className="flex flex-col gap-3" data-testid="insights-questions">
        <div>
          <h2 className="text-lg font-semibold">Hardest quiz questions</h2>
          <p className="text-[13px] text-muted">From each learner’s first attempt {rangeText}, for questions at least 3 learners answered. A popular wrong answer often points to something the lesson doesn’t make clear.</p>
        </div>
        <Card className="overflow-x-auto">
          <table className="w-full min-w-[720px] border-collapse text-sm">
            <thead>
              <tr>
                <th scope="col" className={th}>Question</th>
                <th scope="col" className={`${th} w-[26%]`}>Got it right</th>
                <th scope="col" className={th}>Most chosen wrong answer</th>
              </tr>
            </thead>
            <tbody>
              {hardest.map((q) => (
                <tr key={q.id}>
                  <th scope="row" className={`${td} text-left font-normal`}>
                    {q.prompt}
                    <Link href={lessonHref(q.lessonId)} className="block text-xs text-muted hover:underline">{q.quiz}</Link>
                  </th>
                  <td className={td}>
                    <Meter value={(q.correct / q.answered) * 100} label={pctText(q.correct, q.answered)} />
                    <span className="text-xs text-muted">{q.correct} of {q.answered}</span>
                  </td>
                  <td className={td}>{q.commonWrong ? <>“{q.commonWrong.text}” <span className="text-xs text-muted">· {q.commonWrong.count} {q.commonWrong.count === 1 ? "learner" : "learners"}</span></> : <span className="text-muted">Nobody got it wrong</span>}</td>
                </tr>
              ))}
              {!hardest.length && (
                <tr>
                  <td className={`${td} text-muted`} colSpan={3}>Not enough quiz answers in this period yet.</td>
                </tr>
              )}
            </tbody>
          </table>
        </Card>
      </section>

      <section className="flex flex-col gap-3" data-testid="insights-tutor">
        <div>
          <h2 className="text-lg font-semibold">What learners ask the AI tutor</h2>
          <p className="text-[13px] text-muted">
            {tutor.total} {tutor.total === 1 ? "question" : "questions"} {rangeText}, grouped by the lesson the learner was on. Names are left out.
            {tutor.escalations > 0 && ` ${tutor.escalations} sent to staff${tutor.escalationHours !== null ? `, answered in ${tutor.escalationHours < 1 ? "under an hour" : `${Math.round(tutor.escalationHours)} h`} on average` : ""}${tutor.openEscalations ? `; ${tutor.openEscalations} still waiting` : ""}.`}
          </p>
        </div>
        {tutor.topics.length === 0 ? (
          <Card className="p-5 text-sm text-muted">No tutor questions in this period.</Card>
        ) : (
          <div className="grid gap-3 md:grid-cols-2">
            {tutor.topics.slice(0, 8).map((t) => (
              <Card key={t.lessonId ?? "none"} className="flex flex-col gap-2 p-4">
                <div className="flex items-baseline justify-between gap-2">
                  <h3 className="font-semibold">{t.lessonId ? <Link href={lessonHref(t.lessonId)} className="hover:underline">{t.title}</Link> : t.title}</h3>
                  <span className="shrink-0 text-sm text-muted tabular-nums">{t.questions} {t.questions === 1 ? "question" : "questions"}</span>
                </div>
                {t.terms.length > 0 && (
                  <p className="flex flex-wrap gap-1.5" aria-label="Frequent words">
                    {t.terms.map((term) => (
                      <span key={term} className="rounded-full bg-[#EEF0F3] px-2 py-0.5 text-xs">{term}</span>
                    ))}
                  </p>
                )}
                <ul className="flex flex-col gap-1.5 text-[13px]">
                  {t.recent.map((q, i) => (
                    <li key={i} className="rounded-lg bg-paper px-2.5 py-1.5">“{q.body}” <span className="text-xs text-muted">· {fmtDate(q.at)}</span></li>
                  ))}
                </ul>
              </Card>
            ))}
          </div>
        )}
      </section>

      {assignments.length > 0 && (
        <section className="flex flex-col gap-3" data-testid="insights-assignments">
          <h2 className="text-lg font-semibold">Assignments</h2>
          <Card className="overflow-x-auto">
            <table className="w-full min-w-[620px] border-collapse text-sm">
              <thead>
                <tr>
                  <th scope="col" className={th}>Assignment</th>
                  <th scope="col" className={`${th} text-right`}>Submitted</th>
                  <th scope="col" className={`${th} text-right`}>Graded</th>
                  <th scope="col" className={`${th} text-right`}>Average grade</th>
                  <th scope="col" className={`${th} text-right`}>Time to grade</th>
                  <th scope="col" className={`${th} text-right`}>Waiting now</th>
                </tr>
              </thead>
              <tbody>
                {assignments.map((a) => (
                  <tr key={a.lessonId}>
                    <th scope="row" className={`${td} text-left font-semibold`}><Link href={lessonHref(a.lessonId)} className="hover:underline">{a.title}</Link></th>
                    <td className={num}>{a.submitted}</td>
                    <td className={num}>{a.graded}</td>
                    <td className={num}>{a.avgGrade === null ? "—" : Math.round(a.avgGrade)}</td>
                    <td className={num}>{a.avgHours === null ? "—" : a.avgHours < 1 ? "under an hour" : a.avgHours < 48 ? `${Math.round(a.avgHours)} h` : `${Math.round(a.avgHours / 24)} days`}</td>
                    <td className={num}>{a.waiting ? <Badge tone="amber">{a.waiting}</Badge> : 0}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
        </section>
      )}
    </>
  );
}
