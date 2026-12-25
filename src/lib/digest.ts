import "server-only";
import { and, eq, inArray, isNull, lt, or, sql } from "drizzle-orm";
import { db } from "@/db";
import { memberships, schools, users } from "@/db/schema";
import { isDigestTime } from "./digest-time";
import { unsubscribeUrl } from "./email-prefs";
import { env } from "./env";
import { fmtDate } from "./format";
import { sendMail } from "./mail";
import { fmtDuration, parseFilters } from "./reports/filters";
import { atRisk, summary } from "./reports/queries";
import { reportScope } from "./reports/scope";
import { STAFF_ROLES, schoolPath } from "./tenancy";

const STAFF = STAFF_ROLES;

const count = async (q: ReturnType<typeof sql>) => Number(((await db.execute(q)).rows[0] as { n?: unknown } | undefined)?.n ?? 0);
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/**
 * Sends the weekly digest to staff who haven't had one in the last 6 days. Each person sees their own
 * scope (all courses for admins, their own for instructors). Nothing to say: nothing is sent.
 */
export async function sendDigests(opts: { force?: boolean } = {}) {
  if (!opts.force && !isDigestTime(new Date(), env.timezone)) return { sent: 0, skipped: 0, notTime: true };
  const due = await db
    .select({ m: memberships, u: users, s: schools })
    .from(memberships)
    .innerJoin(users, eq(users.id, memberships.userId))
    .innerJoin(schools, eq(schools.id, memberships.schoolId))
    .where(and(inArray(memberships.role, STAFF), eq(memberships.emailDigest, true), eq(schools.status, "ACTIVE"), or(isNull(memberships.digestSentAt), lt(memberships.digestSentAt, sql`now() - interval '6 days'`))))
    .limit(500);
  let sent = 0;
  let skipped = 0;
  for (const { m, u, s } of due) {
    const { scope } = await reportScope(s.id, u, m.role, parseFilters({ range: "7d" }));
    await db.update(memberships).set({ digestSentAt: new Date() }).where(eq(memberships.id, m.id));
    if (!scope.courseIds.length) {
      skipped++;
      continue;
    }
    const ids = sql.join(scope.courseIds.map((id) => sql`${id}::uuid`), sql`, `);
    const [sum, risk, drafts, questions, ending, renewals] = await Promise.all([
      summary(scope),
      atRisk(scope, 5),
      count(sql`select count(*) as n from discussion_drafts where course_id in (${ids}) and status = 'READY'`),
      count(sql`select count(*) as n from tutor_escalations where course_id in (${ids}) and status = 'OPEN'`),
      count(sql`select count(distinct user_id) as n from enrollments where course_id in (${ids}) and status = 'ACTIVE' and expires_at > now() and expires_at < now() + interval '7 days'`),
      m.role === "INSTRUCTOR" ? Promise.resolve(0) : count(sql`select count(*) as n from renewal_requests where school_id = ${s.id}::uuid and status = 'OPEN'`),
    ]);
    const nothing = !sum.newLearners && !sum.renewals && !sum.activeLearners && !sum.lessonsCompleted && !sum.certificates && !sum.atRisk && !sum.waitingToGrade && !drafts && !questions && !renewals;
    if (nothing) {
      skipped++;
      continue;
    }
    const lines = [
      `Hi ${u.firstName},`,
      `Here’s last week at ${s.name}${m.role === "INSTRUCTOR" ? " in your courses" : ""}:`,
      [
        `• ${plural(sum.newLearners, "new learner")} and ${plural(sum.renewals, "renewal")}`,
        `• ${plural(sum.activeLearners, "active learner")}, ${plural(sum.lessonsCompleted, "lesson")} completed, ${fmtDuration(sum.seconds)} of learning`,
        sum.certificates ? `• ${plural(sum.certificates, "certificate")} earned` : null,
        sum.avgQuizScore !== null ? `• Average quiz score ${Math.round(sum.avgQuizScore)}%` : null,
      ]
        .filter(Boolean)
        .join("\n"),
    ];
    const waiting = [
      renewals ? `• ${plural(renewals, "renewal request")}: send a code once they’ve paid` : null,
      sum.waitingToGrade ? `• ${plural(sum.waitingToGrade, "assignment")} to grade` : null,
      questions ? `• ${plural(questions, "tutor question")} sent to staff, waiting for an answer` : null,
      drafts ? `• ${plural(drafts, "AI-drafted reply", "AI-drafted replies")} to review` : null,
      ending ? `• ${plural(ending, "learner")} whose access ends this week` : null,
    ].filter(Boolean);
    if (waiting.length) lines.push(`Waiting for you:\n${waiting.join("\n")}`);
    if (sum.atRisk) {
      lines.push(
        `${plural(sum.atRisk, "learner")} may not finish:\n${risk.map((r) => `• ${r.name}, ${r.course}: ${Math.round(r.progress * 100)}% done, access ends ${fmtDate(r.expiresAt)}`).join("\n")}${sum.atRisk > risk.length ? `\n…and ${sum.atRisk - risk.length} more` : ""}\nA short nudge often helps: you can send one from Reports.`,
      );
    }
    const ok = await sendMail({
      to: u.email,
      subject: `${s.name}: your week in numbers`,
      lines,
      action: { label: "Open reports", url: `${env.appUrl}${schoolPath(s.slug, "/admin/reports")}${sum.atRisk ? "#learners-at-risk" : ""}` },
      footer: { text: `You get this weekly summary because you’re ${m.role === "INSTRUCTOR" ? "an instructor" : "an admin"} at ${s.name}.`, link: { label: "Stop the weekly summary", url: unsubscribeUrl(env.appUrl, m.id, "digest") } },
    });
    if (ok) sent++;
  }
  return { sent, skipped, notTime: false };
}
