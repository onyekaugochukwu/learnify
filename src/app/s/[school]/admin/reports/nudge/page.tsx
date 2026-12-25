import Link from "next/link";
import { sendNudgesAction } from "@/actions/nudges";
import { NudgeComposer, type Recipient } from "@/components/reports/nudge-composer";
import { Alert, PageTitle } from "@/components/ui";
import { relative } from "@/lib/format";
import { DEFAULT_NUDGE_BODY, DEFAULT_NUDGE_SUBJECT } from "@/lib/nudge-template";
import { NUDGE_BATCH_LIMIT, NUDGE_DAILY_LIMIT, nudgeCandidates, nudgeVars, nudgesSentToday, recentlyNudged } from "@/lib/nudges";
import { filterQuery, parseFilters } from "@/lib/reports/filters";
import { atRisk } from "@/lib/reports/queries";
import { reportScope } from "@/lib/reports/scope";
import { isAdminRole, requireSchoolRole, schoolPath } from "@/lib/tenancy";

export const metadata = { title: "Nudge learners" };

/** Compose nudges: ?to=userId:courseId (repeatable) for chosen learners, or ?all=1 for everyone at risk. */
export default async function NudgePage({ params, searchParams }: { params: Promise<{ school: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { school: slug } = await params;
  const sp = await searchParams;
  const { school, user, role } = await requireSchoolRole(slug);
  const { scope } = await reportScope(school.id, user, role, parseFilters(sp));
  const to = (Array.isArray(sp.to) ? sp.to : sp.to ? [sp.to] : []).map((v) => v.split(":")).filter((p) => p.length === 2).map(([userId, courseId]) => ({ userId: userId!, courseId: courseId! }));
  const pairs = sp.all === "1" ? (await atRisk(scope, NUDGE_BATCH_LIMIT)).map((r) => ({ userId: r.userId, courseId: r.courseId })) : to.filter((p) => /^[0-9a-f-]{36}$/.test(p.userId) && /^[0-9a-f-]{36}$/.test(p.courseId));
  const candidates = await nudgeCandidates(school.id, scope.courseIds, pairs);
  const left = Math.max(0, NUDGE_DAILY_LIMIT - (await nudgesSentToday(user.id)));
  const recipients: Recipient[] = candidates.map((c) => ({
    key: `${c.userId}:${c.courseId}`,
    name: c.name,
    email: c.email,
    course: c.course,
    selectable: !c.optedOut,
    preselected: !c.optedOut && !recentlyNudged(c),
    note: c.optedOut ? "has turned these emails off" : c.lastNudgedAt ? `nudged ${relative(c.lastNudgedAt)}${recentlyNudged(c) ? ": will be skipped" : ""}` : `${Math.round(c.progress * 100)}% done`,
    vars: nudgeVars(c, school),
  }));
  const back = filterQuery({ ...scope, courseId: scope.courseId, batchId: scope.batchId });
  return (
    <>
      <PageTitle
        title="Nudge learners"
        subtitle="A short, personal email to learners who may not finish. Each one is filled in for that learner, and replies come to you."
        actions={<Link href={`${schoolPath(slug, "/admin/reports")}?${back}#learners-at-risk`} className="text-sm font-semibold text-[var(--accent)]">← Back to reports</Link>}
      />
      {!recipients.length ? (
        <Alert tone="info">Nobody to nudge here: they may no longer have access, or not be in your courses.</Alert>
      ) : (
        <form action={sendNudgesAction} className="flex flex-col gap-4">
          <input type="hidden" name="school" value={slug} />
          <input type="hidden" name="back" value={back} />
          {left < recipients.length && <Alert tone="warn">You can send {left} more {left === 1 ? "nudge" : "nudges"} today (the limit is {NUDGE_DAILY_LIMIT} a day).</Alert>}
          <NudgeComposer recipients={recipients} subject={school.nudgeSubject ?? DEFAULT_NUDGE_SUBJECT} body={school.nudgeBody ?? DEFAULT_NUDGE_BODY} canSaveDefault={isAdminRole(role)} />
        </form>
      )}
    </>
  );
}
