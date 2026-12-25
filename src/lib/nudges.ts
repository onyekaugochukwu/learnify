import "server-only";
import { sql } from "drizzle-orm";
import { db } from "@/db";
import { nudges } from "@/db/schema";
import { audit } from "./audit";
import { unsubscribeUrl } from "./email-prefs";
import { env } from "./env";
import { fmtDate } from "./format";
import { sendMail } from "./mail";
import { DEFAULT_NUDGE_BODY, DEFAULT_NUDGE_SUBJECT, fillTemplate, type NudgeVars } from "./nudge-template";
import { schoolPath } from "./tenancy";

import { NUDGE_BATCH_LIMIT, NUDGE_DAILY_LIMIT, daysText, recentlyNudged } from "./nudge-template";

export { NUDGE_BATCH_LIMIT, NUDGE_DAILY_LIMIT, recentlyNudged };

export type Candidate = {
  userId: string;
  courseId: string;
  membershipId: string;
  firstName: string;
  name: string;
  email: string;
  course: string;
  courseSlug: string;
  progress: number;
  expiresAt: Date;
  lastNudgedAt: Date | null;
  optedOut: boolean;
};

const rows = async <T>(q: ReturnType<typeof sql>) => (await db.execute(q)).rows as T[];

/**
 * Learners with active access to these courses, for the given learner/course pairs.
 * Only courses in `courseIds` (what this member of staff may see) are ever included.
 */
export async function nudgeCandidates(schoolId: string, courseIds: string[], pairs: { userId: string; courseId: string }[]): Promise<Candidate[]> {
  const wanted = pairs.filter((p) => courseIds.includes(p.courseId)).slice(0, NUDGE_BATCH_LIMIT);
  if (!wanted.length) return [];
  const values = sql.join(wanted.map((p) => sql`(${p.userId}::uuid, ${p.courseId}::uuid)`), sql`, `);
  const list = await rows<Record<string, unknown>>(sql`
    with wanted(user_id, course_id) as (values ${values}),
    lc as (select m.course_id, count(l.id) as n from lessons l join modules m on m.id = l.module_id group by 1)
    select e.user_id, e.course_id, ms.id as membership_id, u.first_name, u.first_name || ' ' || u.last_name as name, u.email,
      c.title as course, c.slug as course_slug, e.expires_at, ms.email_nudges,
      coalesce((select count(*) from lesson_progress lp join lessons l on l.id = lp.lesson_id join modules m on m.id = l.module_id
        where m.course_id = e.course_id and lp.user_id = e.user_id)::float / nullif(lc.n, 0), 0) as progress,
      (select max(sent_at) from nudges n where n.user_id = e.user_id and n.course_id = e.course_id) as last_nudged
    from wanted w
    join enrollments e on e.user_id = w.user_id and e.course_id = w.course_id
    join courses c on c.id = e.course_id and c.school_id = ${schoolId}::uuid
    join users u on u.id = e.user_id
    join memberships ms on ms.user_id = e.user_id and ms.school_id = ${schoolId}::uuid
    left join lc on lc.course_id = e.course_id
    where e.status = 'ACTIVE' and e.expires_at > now()
    order by e.expires_at`);
  return list.map((r) => ({
    userId: String(r.user_id),
    courseId: String(r.course_id),
    membershipId: String(r.membership_id),
    firstName: String(r.first_name),
    name: String(r.name),
    email: String(r.email),
    course: String(r.course),
    courseSlug: String(r.course_slug),
    progress: Math.min(1, Number(r.progress) || 0),
    expiresAt: new Date(String(r.expires_at)),
    lastNudgedAt: r.last_nudged ? new Date(String(r.last_nudged)) : null,
    optedOut: r.email_nudges === false,
  }));
}


export function nudgeVars(c: Candidate, school: { name: string; slug: string }): NudgeVars {
  const daysLeft = Math.max(0, Math.floor((c.expiresAt.getTime() - Date.now()) / 86_400_000));
  return {
    first_name: c.firstName,
    course: c.course,
    progress: `${Math.round(c.progress * 100)}%`,
    days_left: daysText(daysLeft),
    ends_on: fmtDate(c.expiresAt),
    school: school.name,
    link: `${env.appUrl}${schoolPath(school.slug, `/learn/${c.courseSlug}`)}`,
  };
}

export async function nudgesSentToday(senderId: string) {
  const [r] = await rows<{ n: unknown }>(sql`select count(*) as n from nudges where sent_by_id = ${senderId}::uuid and sent_at > now() - interval '1 day'`);
  return Number(r?.n ?? 0);
}

/** Sends one nudge per learner and course. Returns how many went, and why the rest didn't. */
export async function sendNudges(opts: {
  school: { id: string; name: string; slug: string };
  sender: { id: string; email: string; name: string };
  candidates: Candidate[];
  subject?: string;
  body?: string;
}) {
  const subject = (opts.subject?.trim() || DEFAULT_NUDGE_SUBJECT).slice(0, 200);
  const body = (opts.body?.trim() || DEFAULT_NUDGE_BODY).slice(0, 5000);
  let room = Math.max(0, NUDGE_DAILY_LIMIT - (await nudgesSentToday(opts.sender.id)));
  const result = { sent: 0, recent: 0, optedOut: 0, overLimit: 0, failed: 0 };
  for (const c of opts.candidates) {
    if (c.optedOut) {
      result.optedOut++;
      continue;
    }
    if (recentlyNudged(c)) {
      result.recent++;
      continue;
    }
    if (room <= 0) {
      result.overLimit++;
      continue;
    }
    const vars = nudgeVars(c, opts.school);
    const ok = await sendMail({
      to: c.email,
      replyTo: opts.sender.email,
      subject: fillTemplate(subject, vars),
      lines: fillTemplate(body, vars).split(/\n{2,}/),
      action: { label: "Continue learning", url: vars.link },
      footer: {
        text: `${opts.sender.name} at ${opts.school.name} sent this because you're learning ${c.course}. Replies go to them.`,
        link: { label: "Stop reminders like this", url: unsubscribeUrl(env.appUrl, c.membershipId, "nudges") },
      },
    });
    if (!ok) {
      result.failed++;
      continue;
    }
    await db.insert(nudges).values({ schoolId: opts.school.id, courseId: c.courseId, userId: c.userId, sentById: opts.sender.id, subject: fillTemplate(subject, vars).slice(0, 200) });
    result.sent++;
    room--;
  }
  if (result.sent) {
    await audit({ schoolId: opts.school.id, actorId: opts.sender.id, action: "nudge.sent", summary: `Sent ${result.sent} ${result.sent === 1 ? "nudge" : "nudges"} to learners`, meta: result });
  }
  return result;
}
