import Link from "next/link";
import { sql } from "drizzle-orm";
import { db } from "@/db";
import { ReportChart } from "@/components/reports/chart";
import { FilterBar } from "@/components/reports/filter-bar";
import { Alert, Badge, Card, LinkButton, PageTitle } from "@/components/ui";
import { env } from "@/lib/env";
import { fmtDate, fmtDateTime, relative } from "@/lib/format";
import { RANGES, filterQuery, fmtDuration, parseFilters, pctText, periodLabel, beforeTracking } from "@/lib/reports/filters";
import { atRisk, batchTable, courseTable, liveSessions, series, summary } from "@/lib/reports/queries";
import { reportScope } from "@/lib/reports/scope";
import { isAdminRole, requireSchoolRole, schoolPath } from "@/lib/tenancy";

export const metadata = { title: "Reports" };

function Tile({ value, label, note, testId }: { value: string | number; label: string; note?: string; testId?: string }) {
  return (
    <Card className="flex flex-col gap-0.5 p-4" data-testid={testId}>
      <p className="font-display text-[28px] leading-tight font-semibold tabular-nums">{typeof value === "number" ? value.toLocaleString("en-GB") : value}</p>
      <p className="text-sm font-semibold">{label}</p>
      {note && <p className="text-xs text-muted">{note}</p>}
    </Card>
  );
}

function Section({ title, description, csv, children, testId, id, actions }: { title: string; description?: string; csv?: string; children: React.ReactNode; testId?: string; id?: string; actions?: React.ReactNode }) {
  return (
    <section className="flex scroll-mt-20 flex-col gap-3" data-testid={testId} id={id}>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold">{title}</h2>
          {description && <p className="text-[13px] text-muted">{description}</p>}
        </div>
        <div className="flex flex-wrap items-center gap-4">
        {actions}
        {csv && (
          <a href={csv} className="text-sm font-semibold text-[var(--accent)] underline-offset-2 hover:underline" download>
            Download CSV
          </a>
        )}
        </div>
      </div>
      {children}
    </section>
  );
}

const th = "border-b border-line-soft bg-[#FAF9F6] px-3 py-2.5 text-left text-xs font-semibold tracking-[0.04em] text-muted uppercase";
const td = "border-b border-line-soft px-3 py-2.5";
const num = `${td} text-right tabular-nums`;

export default async function ReportsPage({ params, searchParams }: { params: Promise<{ school: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { school: slug } = await params;
  const { school, user, role } = await requireSchoolRole(slug);
  const admin = isAdminRole(role);
  const sp = await searchParams;
  const { scope, courses, batches } = await reportScope(school.id, user, role, parseFilters(sp));
  const p = (x = "") => schoolPath(slug, `/admin${x}`);
  const csv = (report: string) => `${p("/reports/export")}?${filterQuery(scope, { report })}`;

  const [sum, points, courseRows, risk, batchRows, live, [{ since }]] = await Promise.all([
    summary(scope),
    series(scope),
    courseTable(scope),
    atRisk(scope, 50),
    admin ? batchTable(scope) : Promise.resolve([]),
    liveSessions(scope),
    db.execute(sql`select min(first_at) as since from lesson_activity where school_id = ${school.id}::uuid`).then((r) => r.rows as { since: string | null }[]),
  ]);
  const trackedSince = since ? new Date(since) : null;
  const data = points.map((pt) => {
    const untracked = beforeTracking(pt.bucket, scope.bucket, trackedSince);
    return { ...pt, activeLearners: untracked ? null : pt.activeLearners, hours: untracked ? null : pt.hours, label: periodLabel(pt.bucket, scope.bucket) };
  });
  const partial = !trackedSince || trackedSince > scope.from;
  const per = scope.bucket === "day" ? "day" : scope.bucket === "week" ? "week" : "month";
  const rangeText = scope.range === "custom" ? `${fmtDate(scope.from)} – ${fmtDate(scope.to)}` : RANGES[scope.range].toLowerCase();

  return (
    <>
      <PageTitle
        title="Reports"
        subtitle={admin ? "How your school is doing: access, learning and live sessions." : "How learners are doing in your courses."}
        actions={<a href={csv("timeline")} className="text-sm font-semibold text-[var(--accent)] underline-offset-2 hover:underline" download>Download timeline CSV</a>}
      />
      <FilterBar
        ranges={RANGES}
        range={scope.range}
        from={scope.from.toISOString().slice(0, 10)}
        to={scope.to.toISOString().slice(0, 10)}
        courses={courses.map((c) => ({ id: c.id, label: c.title }))}
        course={scope.courseId ?? ""}
        batches={batches.map((b) => ({ id: b.id, label: b.label }))}
        batch={scope.batchId ?? ""}
      />
      {partial && (
        <p className="rounded-lg border border-[#F2D8A7] bg-[#FFF8EA] px-3.5 py-2 text-[13px]">
          Time in lessons, active learners and live attendance are counted {trackedSince ? `from ${fmtDate(trackedSince)}` : "from now on"}, when activity tracking began. Earlier figures for those are incomplete.
        </p>
      )}

      <Section title="Access" description={`Codes redeemed and learners with access, ${rangeText}.${scope.batchId ? " Filtered to one code batch." : ""}`}>
        <div className="grid grid-cols-[repeat(auto-fit,minmax(170px,1fr))] gap-3">
          <Tile value={sum.activeAccess} label="Learners with access now" testId="tile-active-access" />
          <Tile value={sum.newLearners} label="New learners" note="First code at this school" testId="tile-new" />
          <Tile value={sum.renewals} label="Renewals" note={sum.redemptions ? `${pctText(sum.renewals, sum.redemptions)} of ${sum.redemptions} codes redeemed` : "A returning learner's code"} />
          <Tile value={sum.activeLearners} label="Active learners" note="Opened a lesson in this period" />
          <Tile value={sum.atRisk} label="At risk now" note="See the list below" testId="tile-risk" />
        </div>
      </Section>

      <div className="grid gap-4 lg:grid-cols-2">
        <ReportChart
          title="New learners and renewals"
          description={`Codes redeemed per ${per}`}
          data={data}
          series={[
            { key: "newLearners", label: "New learners" },
            { key: "renewals", label: "Renewals" },
          ]}
          testId="chart-redemptions"
        />
        <ReportChart title="Active learners" description={`Learners who opened a lesson, per ${per}`} data={data} series={[{ key: "activeLearners", label: "Active learners" }]} kind="line" testId="chart-active" />
      </div>

      <Section title="Learning" description={`Lessons, quizzes, assignments and certificates, ${rangeText}.`}>
        <div className="grid grid-cols-[repeat(auto-fit,minmax(170px,1fr))] gap-3">
          <Tile value={sum.lessonsCompleted} label="Lessons completed" testId="tile-lessons" />
          <Tile value={fmtDuration(sum.seconds)} label="Time in lessons" note={sum.activeLearners ? `${fmtDuration(sum.seconds / sum.activeLearners)} per active learner` : undefined} />
          <Tile value={sum.avgQuizScore === null ? "—" : `${Math.round(sum.avgQuizScore)}%`} label="Average quiz score" note={sum.quizAttempts ? `${sum.quizAttempts} attempts · ${Math.round((sum.quizPassRate ?? 0) * 100)}% passed` : "No attempts"} />
          <Tile
            value={sum.submitted}
            label="Assignments submitted"
            note={[sum.avgGrade !== null ? `average grade ${Math.round(sum.avgGrade)}` : null, sum.gradingHours !== null ? `graded in ${sum.gradingHours < 1 ? "under an hour" : `${Math.round(sum.gradingHours)} h`} on average` : null, sum.waitingToGrade ? `${sum.waitingToGrade} waiting now` : null].filter(Boolean).join(" · ") || undefined}
          />
          <Tile value={sum.certificates} label="Certificates issued" />
        </div>
      </Section>

      <div className="grid gap-4 lg:grid-cols-2">
        <ReportChart title="Lessons completed" description={`Per ${per}`} data={data} series={[{ key: "lessonsCompleted", label: "Lessons completed" }]} testId="chart-lessons" />
        <ReportChart title="Time in lessons" description={`Hours per ${per}, while a lesson was open and the learner active`} data={data} series={[{ key: "hours", label: "Hours" }]} unit=" h" />
      </div>

      <Section title="Courses" csv={csv("courses")} testId="report-courses">
        <Card className="overflow-x-auto">
          <table className="w-full min-w-[760px] border-collapse text-sm">
            <thead>
              <tr>
                <th scope="col" className={th}>Course</th>
                <th scope="col" className={`${th} text-right`}>With access</th>
                <th scope="col" className={`${th} text-right`}>Avg progress</th>
                <th scope="col" className={`${th} text-right`}>Finished</th>
                <th scope="col" className={`${th} text-right`}>Certificates</th>
                <th scope="col" className={`${th} text-right`}>Active in period</th>
                <th scope="col" className={`${th} text-right`}>Time in period</th>
                <th scope="col" className={`${th} text-right`}>Avg quiz</th>
              </tr>
            </thead>
            <tbody>
              {courseRows.map((c) => (
                <tr key={c.id}>
                  <th scope="row" className={`${td} text-left font-semibold`}>
                    <Link href={p(`/courses/${c.id}/insights?${filterQuery({ ...scope, courseId: null, batchId: null })}`)} className="hover:underline">{c.title}</Link>
                    <span className="block text-xs font-normal text-muted">{c.lessons} lessons · {c.enrolledEver} enrolled ever</span>
                  </th>
                  <td className={num}>{c.activeAccess}</td>
                  <td className={num}>{c.avgProgress === null ? "—" : `${Math.round(c.avgProgress * 100)}%`}</td>
                  <td className={num}>{c.finished}</td>
                  <td className={num}>{c.certificates}</td>
                  <td className={num}>{c.activeInRange}</td>
                  <td className={num}>{fmtDuration(c.seconds)}</td>
                  <td className={num}>{c.avgQuizScore === null ? "—" : `${Math.round(c.avgQuizScore)}%`}</td>
                </tr>
              ))}
              {!courseRows.length && (
                <tr>
                  <td className={`${td} text-muted`} colSpan={8}>No courses yet.</td>
                </tr>
              )}
            </tbody>
          </table>
        </Card>
      </Section>

      <Section
        title="Learners at risk"
        description="Access ends within 7 days with under 80% done, or nothing opened or completed for 7 days. Worth a message."
        csv={csv("at-risk")}
        testId="report-risk"
        id="learners-at-risk"
        actions={sum.atRisk > 0 && <LinkButton href={`${p("/reports/nudge")}?${filterQuery(scope, { all: "1" })}`} size="sm" data-testid="nudge-all">Nudge all {sum.atRisk}</LinkButton>}
      >
        {sp.ok === "nudged" && (
          <Alert tone="ok">
            {[
              `Sent ${Number(sp.sent ?? 0)} ${Number(sp.sent ?? 0) === 1 ? "nudge" : "nudges"}.`,
              sp.recent && `${sp.recent} skipped: nudged in the last 3 days.`,
              sp.optedOut && `${sp.optedOut} skipped: turned these emails off.`,
              sp.overLimit && `${sp.overLimit} not sent: today’s limit was reached.`,
              sp.failed && `${sp.failed} couldn’t be sent. Check the email settings.`,
            ]
              .filter(Boolean)
              .join(" ")}
          </Alert>
        )}
        <Card className="overflow-x-auto">
          <table className="w-full min-w-[680px] border-collapse text-sm">
            <thead>
              <tr>
                <th scope="col" className={th}>Learner</th>
                <th scope="col" className={th}>Course</th>
                <th scope="col" className={`${th} text-right`}>Progress</th>
                <th scope="col" className={th}>Access ends</th>
                <th scope="col" className={th}>Last active</th>
                <th scope="col" className={th}>Why</th>
                <th scope="col" className={th}><span className="sr-only">Actions</span></th>
              </tr>
            </thead>
            <tbody>
              {risk.map((r) => (
                <tr key={`${r.userId}:${r.courseId}`}>
                  <th scope="row" className={`${td} text-left font-normal`}>
                    <span className="font-semibold">{r.name}</span>
                    <a href={`mailto:${r.email}`} className="block text-xs text-muted hover:underline">{r.email}</a>
                  </th>
                  <td className={td}>{r.course}</td>
                  <td className={num}>{Math.round(r.progress * 100)}%</td>
                  <td className={td}>{fmtDate(r.expiresAt)}</td>
                  <td className={td}>{r.lastActive ? fmtDate(r.lastActive) : "Never"}</td>
                  <td className={td}>
                    {r.reason === "ending" ? <Badge tone="amber">Access ending</Badge> : <Badge tone="grey">Inactive 7+ days</Badge>}
                    {r.lastNudgedAt && <span className="mt-1 block text-xs text-muted">Nudged {relative(r.lastNudgedAt)}</span>}
                  </td>
                  <td className={`${td} text-right`}>
                    <Link href={`${p("/reports/nudge")}?${filterQuery(scope, { to: `${r.userId}:${r.courseId}` })}`} className="text-sm font-semibold text-[var(--accent)] hover:underline" aria-label={`Nudge ${r.name} about ${r.course}`}>Nudge</Link>
                  </td>
                </tr>
              ))}
              {!risk.length && (
                <tr>
                  <td className={`${td} text-muted`} colSpan={7}>Nobody looks at risk right now.</td>
                </tr>
              )}
            </tbody>
          </table>
          {risk.length === 50 && <p className="px-3 py-2 text-xs text-muted">Showing the first 50. The CSV has everyone.</p>}
        </Card>
      </Section>

      {admin && (
        <Section title="Code batches" description={`How each batch of access codes is being used. Redemptions are counted ${rangeText}.`} csv={csv("batches")} testId="report-batches">
          <Card className="overflow-x-auto">
            <table className="w-full min-w-[680px] border-collapse text-sm">
              <thead>
                <tr>
                  <th scope="col" className={th}>Batch</th>
                  <th scope="col" className={`${th} text-right`}>Codes</th>
                  <th scope="col" className={`${th} text-right`}>Used</th>
                  <th scope="col" className={`${th} text-right`}>Redeemed in period</th>
                  <th scope="col" className={`${th} text-right`}>Of which renewals</th>
                  <th scope="col" className={th}>Redeem by</th>
                </tr>
              </thead>
              <tbody>
                {batchRows.map((b) => (
                  <tr key={b.id}>
                    <th scope="row" className={`${td} text-left font-normal`}>
                      <Link href={p(`/codes/${b.id}`)} className="font-semibold hover:underline">{b.label}</Link>
                      <span className="block text-xs text-muted">{b.target} · created {fmtDate(b.createdAt)}</span>
                    </th>
                    <td className={num}>{b.codes}</td>
                    <td className={num}>{b.codesUsed} <span className="text-xs text-muted">({pctText(b.codesUsed, b.codes)})</span></td>
                    <td className={num}>{b.redemptionsInRange}</td>
                    <td className={num}>{b.renewalsInRange}</td>
                    <td className={td}>{b.redeemBy ? fmtDate(b.redeemBy) : "No deadline"}</td>
                  </tr>
                ))}
                {!batchRows.length && (
                  <tr>
                    <td className={`${td} text-muted`} colSpan={6}>No code batches for these courses.</td>
                  </tr>
                )}
              </tbody>
            </table>
          </Card>
        </Section>
      )}

      <Section title="Live huddles and code-alongs" description={`Sessions started ${rangeText}, and how many learners came.`} csv={csv("live")} testId="report-live">
        <Card className="overflow-x-auto">
          <table className="w-full min-w-[680px] border-collapse text-sm">
            <thead>
              <tr>
                <th scope="col" className={th}>Started</th>
                <th scope="col" className={th}>Type</th>
                <th scope="col" className={th}>Course</th>
                <th scope="col" className={th}>Led by</th>
                <th scope="col" className={`${th} text-right`}>Learners</th>
                <th scope="col" className={`${th} text-right`}>Avg time each</th>
              </tr>
            </thead>
            <tbody>
              {live.map((l) => (
                <tr key={l.id}>
                  <td className={td}>{fmtDateTime(l.startedAt)}</td>
                  <td className={td}>{l.kind === "huddle" ? "Huddle" : "Code-along"}</td>
                  <td className={td}>{l.course}</td>
                  <td className={td}>{l.startedBy}</td>
                  <td className={num}>{l.learners}</td>
                  <td className={num}>{l.avgMinutes === null ? "—" : fmtDuration(l.avgMinutes * 60)}</td>
                </tr>
              ))}
              {!live.length && (
                <tr>
                  <td className={`${td} text-muted`} colSpan={6}>No huddles or code-alongs in this period.</td>
                </tr>
              )}
            </tbody>
          </table>
        </Card>
      </Section>

      {(sum.tutorQuestions > 0 || sum.draftsPublished + sum.draftsRejected > 0) && (
        <Section title="AI tutor and drafted replies" description={rangeText[0].toUpperCase() + rangeText.slice(1)}>
          <div className="grid grid-cols-[repeat(auto-fit,minmax(170px,1fr))] gap-3">
            <Tile value={sum.tutorQuestions} label="Questions to the tutor" note="See each course's Insights for the topics" />
            <Tile value={sum.escalations} label="Sent to staff" note={sum.escalationHours !== null ? `answered in ${sum.escalationHours < 1 ? "under an hour" : `${Math.round(sum.escalationHours)} h`} on average` : undefined} />
            <Tile value={sum.draftsPublished} label="AI drafts approved" note={sum.draftsPublished + sum.draftsRejected ? `${pctText(sum.draftsPublished, sum.draftsPublished + sum.draftsRejected)} of reviewed drafts` : undefined} />
          </div>
        </Section>
      )}

      <p className="text-xs text-muted">Times are in {env.timezone}. Figures update as learners use the school.</p>
    </>
  );
}
