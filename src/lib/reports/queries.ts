import "server-only";
import { sql, type SQL } from "drizzle-orm";
import { db } from "@/db";
import { env } from "../env";
import type { Bucket, ReportFilters } from "./filters";

/**
 * School reports. Every query is limited to `courseIds`: the courses this person may see
 * (all of the school's for admins, their own for instructors), narrowed by the course filter.
 * Times are bucketed in the app's timezone.
 */
export type Scope = ReportFilters & { schoolId: string; courseIds: string[] };

const NONE = "00000000-0000-0000-0000-000000000000";
const ids = (list: string[]) => sql.join((list.length ? list : [NONE]).map((id) => sql`${id}::uuid`), sql`, `);
const rows = async <T>(q: SQL) => (await db.execute(q)).rows as T[];
const num = (v: unknown) => Number(v ?? 0) || 0;
const tz = () => env.timezone;
const step = (b: Bucket) => sql.raw(`'1 ${b}'::interval`);
const unit = (b: Bucket) => sql.raw(`'${b}'`);

/** Batches whose codes give access to one of these courses (directly or through a bundle). */
const batchCovers = (s: Scope, alias = "b") =>
  sql`(${sql.raw(alias)}.course_id in (${ids(s.courseIds)}) or ${sql.raw(alias)}.bundle_id in (select bundle_id from bundle_courses where course_id in (${ids(s.courseIds)})))`;
const batchFilter = (s: Scope, alias = "b") => (s.batchId ? sql`and ${sql.raw(alias)}.id = ${s.batchId}::uuid` : sql``);

/** Redemptions in range, each marked as a renewal when the learner had redeemed a code at this school before. */
const redemptionsCte = (s: Scope) => sql`
  r as (
    select r.user_id, r.redeemed_at,
      exists (
        select 1 from redemptions r2 join access_codes c2 on c2.id = r2.code_id
        where r2.user_id = r.user_id and c2.school_id = ${s.schoolId}::uuid and r2.redeemed_at < r.redeemed_at
      ) as renewal
    from redemptions r
    join access_codes c on c.id = r.code_id
    join code_batches b on b.id = c.batch_id
    where c.school_id = ${s.schoolId}::uuid and ${batchCovers(s)} ${batchFilter(s)}
      and r.redeemed_at >= ${s.from} and r.redeemed_at <= ${s.to}
  )`;

/** Each enrolled learner's share of lessons completed, per course. */
const progressCte = (s: Scope) => sql`
  lc as (
    select m.course_id, count(l.id)::int as n from lessons l join modules m on m.id = l.module_id
    where m.course_id in (${ids(s.courseIds)}) group by 1
  ),
  dc as (
    select m.course_id, lp.user_id, count(*)::int as d, max(lp.completed_at) as last_done
    from lesson_progress lp join lessons l on l.id = lp.lesson_id join modules m on m.id = l.module_id
    where m.course_id in (${ids(s.courseIds)}) group by 1, 2
  ),
  la as (
    select course_id, user_id, max(last_at) as last_at, sum(seconds)::int as seconds
    from lesson_activity where course_id in (${ids(s.courseIds)}) group by 1, 2
  ),
  prog as (
    select e.user_id, e.course_id, e.starts_at, e.expires_at, e.status,
      (e.status = 'ACTIVE' and e.expires_at > now()) as active,
      coalesce(dc.d, 0) as done, coalesce(lc.n, 0) as lessons,
      case when coalesce(lc.n, 0) = 0 then 0 else least(1, coalesce(dc.d, 0)::float / lc.n) end as progress,
      greatest(la.last_at, dc.last_done) as last_active, coalesce(la.seconds, 0) as seconds
    from enrollments e
    left join lc on lc.course_id = e.course_id
    left join dc on dc.course_id = e.course_id and dc.user_id = e.user_id
    left join la on la.course_id = e.course_id and la.user_id = e.user_id
    where e.course_id in (${ids(s.courseIds)})
  )`;

export async function summary(s: Scope) {
  const [[red], [act], [learn], [quiz], [asg], [cert], [risk], [ai]] = await Promise.all([
    rows<Record<string, unknown>>(sql`with ${redemptionsCte(s)}
      select count(*) as redemptions, count(*) filter (where renewal) as renewals,
        count(distinct user_id) filter (where not renewal) as new_learners from r`),
    rows<Record<string, unknown>>(sql`
      select
        (select count(distinct user_id) from enrollments where course_id in (${ids(s.courseIds)}) and status = 'ACTIVE' and expires_at > now()) as active_access,
        (select count(distinct user_id) from lesson_activity where course_id in (${ids(s.courseIds)}) and day >= ${s.from}::date and day <= ${s.to}::date) as active_learners,
        (select count(distinct user_id) from lesson_activity where course_id in (${ids(s.courseIds)}) and day >= (now() - interval '7 days')::date) as active_7d,
        (select coalesce(sum(seconds), 0) from lesson_activity where course_id in (${ids(s.courseIds)}) and day >= ${s.from}::date and day <= ${s.to}::date) as seconds`),
    rows<Record<string, unknown>>(sql`
      select count(*) as lessons_completed from lesson_progress lp join lessons l on l.id = lp.lesson_id join modules m on m.id = l.module_id
      where m.course_id in (${ids(s.courseIds)}) and lp.completed_at >= ${s.from} and lp.completed_at <= ${s.to}`),
    rows<Record<string, unknown>>(sql`
      select count(*) as attempts, avg(q.score * 100.0 / nullif(q.total, 0)) as avg_score, avg(case when q.passed then 1.0 else 0 end) as pass_rate
      from quiz_attempts q join lessons l on l.id = q.lesson_id join modules m on m.id = l.module_id
      where m.course_id in (${ids(s.courseIds)}) and q.created_at >= ${s.from} and q.created_at <= ${s.to}`),
    rows<Record<string, unknown>>(sql`
      select count(*) filter (where sb.submitted_at >= ${s.from} and sb.submitted_at <= ${s.to}) as submitted,
        avg(sb.grade) filter (where sb.graded_at >= ${s.from} and sb.graded_at <= ${s.to}) as avg_grade,
        avg(extract(epoch from sb.graded_at - sb.submitted_at) / 3600) filter (where sb.graded_at >= ${s.from} and sb.graded_at <= ${s.to}) as grading_hours,
        count(*) filter (where sb.graded_at is null) as waiting
      from submissions sb join lessons l on l.id = sb.lesson_id join modules m on m.id = l.module_id
      where m.course_id in (${ids(s.courseIds)})`),
    rows<Record<string, unknown>>(sql`
      select count(*) as certificates from certificates
      where course_id in (${ids(s.courseIds)}) and revoked_at is null and issued_at >= ${s.from} and issued_at <= ${s.to}`),
    rows<Record<string, unknown>>(sql`with ${progressCte(s)}
      select count(*) as at_risk from prog where active and progress < 1 and (
        (expires_at < now() + interval '7 days' and progress < 0.8) or coalesce(last_active, starts_at) < now() - interval '7 days')`),
    rows<Record<string, unknown>>(sql`
      select
        (select count(*) from tutor_messages where course_id in (${ids(s.courseIds)}) and role = 'student' and created_at >= ${s.from} and created_at <= ${s.to}) as tutor_questions,
        (select count(*) from tutor_escalations where course_id in (${ids(s.courseIds)}) and created_at >= ${s.from} and created_at <= ${s.to}) as escalations,
        (select avg(extract(epoch from handled_at - created_at) / 3600) from tutor_escalations where course_id in (${ids(s.courseIds)}) and handled_at >= ${s.from} and handled_at <= ${s.to}) as escalation_hours,
        (select count(*) from discussion_drafts where course_id in (${ids(s.courseIds)}) and status = 'PUBLISHED' and decided_at >= ${s.from} and decided_at <= ${s.to}) as drafts_published,
        (select count(*) from discussion_drafts where course_id in (${ids(s.courseIds)}) and status = 'REJECTED' and decided_at >= ${s.from} and decided_at <= ${s.to}) as drafts_rejected`),
  ]);
  const n = (o: Record<string, unknown> | undefined, k: string) => num(o?.[k]);
  const maybe = (o: Record<string, unknown> | undefined, k: string) => (o?.[k] === null || o?.[k] === undefined ? null : Number(o[k]));
  return {
    redemptions: n(red, "redemptions"),
    renewals: n(red, "renewals"),
    newLearners: n(red, "new_learners"),
    activeAccess: n(act, "active_access"),
    activeLearners: n(act, "active_learners"),
    active7d: n(act, "active_7d"),
    seconds: n(act, "seconds"),
    lessonsCompleted: n(learn, "lessons_completed"),
    quizAttempts: n(quiz, "attempts"),
    avgQuizScore: maybe(quiz, "avg_score"),
    quizPassRate: maybe(quiz, "pass_rate"),
    submitted: n(asg, "submitted"),
    avgGrade: maybe(asg, "avg_grade"),
    gradingHours: maybe(asg, "grading_hours"),
    waitingToGrade: n(asg, "waiting"),
    certificates: n(cert, "certificates"),
    atRisk: n(risk, "at_risk"),
    tutorQuestions: n(ai, "tutor_questions"),
    escalations: n(ai, "escalations"),
    escalationHours: maybe(ai, "escalation_hours"),
    draftsPublished: n(ai, "drafts_published"),
    draftsRejected: n(ai, "drafts_rejected"),
  };
}
export type Summary = Awaited<ReturnType<typeof summary>>;

export type SeriesPoint = { bucket: string; newLearners: number; renewals: number; activeLearners: number; lessonsCompleted: number; hours: number; certificates: number };

/** One point per day, week or month in the range, with zeros where nothing happened. */
export async function series(s: Scope): Promise<SeriesPoint[]> {
  const b = s.bucket;
  const local = (col: SQL) => sql`date_trunc(${unit(b)}, ${col} at time zone ${tz()})`;
  const list = await rows<Record<string, unknown>>(sql`
    with ${redemptionsCte(s)},
    buckets as (
      select generate_series(${local(sql`${s.from}::timestamptz`)}, ${local(sql`${s.to}::timestamptz`)}, ${step(b)}) as bucket
    ),
    red as (select ${local(sql`redeemed_at`)} as bucket, count(*) filter (where not renewal) as new_learners, count(*) filter (where renewal) as renewals from r group by 1),
    act as (
      select date_trunc(${unit(b)}, day::timestamp) as bucket, count(distinct user_id) as active_learners, sum(seconds) as seconds
      from lesson_activity where course_id in (${ids(s.courseIds)}) and day >= ${s.from}::date and day <= ${s.to}::date group by 1
    ),
    done as (
      select ${local(sql`lp.completed_at`)} as bucket, count(*) as lessons
      from lesson_progress lp join lessons l on l.id = lp.lesson_id join modules m on m.id = l.module_id
      where m.course_id in (${ids(s.courseIds)}) and lp.completed_at >= ${s.from} and lp.completed_at <= ${s.to} group by 1
    ),
    cert as (
      select ${local(sql`issued_at`)} as bucket, count(*) as n from certificates
      where course_id in (${ids(s.courseIds)}) and revoked_at is null and issued_at >= ${s.from} and issued_at <= ${s.to} group by 1
    )
    select to_char(buckets.bucket, 'YYYY-MM-DD') as bucket,
      coalesce(red.new_learners, 0) as new_learners, coalesce(red.renewals, 0) as renewals,
      coalesce(act.active_learners, 0) as active_learners, coalesce(act.seconds, 0) as seconds,
      coalesce(done.lessons, 0) as lessons, coalesce(cert.n, 0) as certificates
    from buckets
    left join red on red.bucket = buckets.bucket
    left join act on act.bucket = buckets.bucket
    left join done on done.bucket = buckets.bucket
    left join cert on cert.bucket = buckets.bucket
    order by buckets.bucket`);
  return list.map((r) => ({
    bucket: String(r.bucket),
    newLearners: num(r.new_learners),
    renewals: num(r.renewals),
    activeLearners: num(r.active_learners),
    lessonsCompleted: num(r.lessons),
    hours: Math.round((num(r.seconds) / 3600) * 10) / 10,
    certificates: num(r.certificates),
  }));
}

export type CourseRow = {
  id: string;
  title: string;
  slug: string;
  lessons: number;
  activeAccess: number;
  enrolledEver: number;
  avgProgress: number | null;
  finished: number;
  certificates: number;
  activeInRange: number;
  seconds: number;
  avgQuizScore: number | null;
  lastActivity: Date | null;
};

export async function courseTable(s: Scope): Promise<CourseRow[]> {
  const list = await rows<Record<string, unknown>>(sql`with ${progressCte(s)}
    select c.id, c.title, c.slug, coalesce(lc.n, 0) as lessons,
      (select count(distinct user_id) from prog where prog.course_id = c.id and active) as active_access,
      (select count(distinct user_id) from prog where prog.course_id = c.id) as enrolled_ever,
      (select avg(progress) from prog where prog.course_id = c.id and active) as avg_progress,
      (select count(*) from prog where prog.course_id = c.id and lessons > 0 and done >= lessons) as finished,
      (select count(*) from certificates ct where ct.course_id = c.id and ct.revoked_at is null) as certificates,
      (select count(distinct user_id) from lesson_activity a where a.course_id = c.id and a.day >= ${s.from}::date and a.day <= ${s.to}::date) as active_in_range,
      (select coalesce(sum(seconds), 0) from lesson_activity a where a.course_id = c.id and a.day >= ${s.from}::date and a.day <= ${s.to}::date) as seconds,
      (select avg(q.score * 100.0 / nullif(q.total, 0)) from quiz_attempts q join lessons l on l.id = q.lesson_id join modules m on m.id = l.module_id
        where m.course_id = c.id and q.created_at >= ${s.from} and q.created_at <= ${s.to}) as avg_quiz,
      (select max(last_active) from prog where prog.course_id = c.id) as last_activity
    from courses c left join lc on lc.course_id = c.id
    where c.id in (${ids(s.courseIds)})
    order by active_access desc, c.title`);
  return list.map((r) => ({
    id: String(r.id),
    title: String(r.title),
    slug: String(r.slug),
    lessons: num(r.lessons),
    activeAccess: num(r.active_access),
    enrolledEver: num(r.enrolled_ever),
    avgProgress: r.avg_progress === null ? null : Number(r.avg_progress),
    finished: num(r.finished),
    certificates: num(r.certificates),
    activeInRange: num(r.active_in_range),
    seconds: num(r.seconds),
    avgQuizScore: r.avg_quiz === null ? null : Number(r.avg_quiz),
    lastActivity: r.last_activity ? new Date(String(r.last_activity)) : null,
  }));
}

export type RiskRow = { userId: string; name: string; email: string; courseId: string; course: string; progress: number; expiresAt: Date; lastActive: Date | null; reason: "ending" | "inactive"; lastNudgedAt: Date | null };

/** Learners with access who may not finish: access ends within a week with under 80% done, or nothing done for a week. */
export async function atRisk(s: Scope, limit = 500): Promise<RiskRow[]> {
  const list = await rows<Record<string, unknown>>(sql`with ${progressCte(s)}
    select p.user_id, u.first_name || ' ' || u.last_name as name, u.email, c.id as course_id, c.title as course, p.progress, p.expires_at, p.last_active,
      case when p.expires_at < now() + interval '7 days' and p.progress < 0.8 then 'ending' else 'inactive' end as reason,
      (select max(n.sent_at) from nudges n where n.user_id = p.user_id and n.course_id = p.course_id) as last_nudged
    from prog p join users u on u.id = p.user_id join courses c on c.id = p.course_id
    where p.active and p.progress < 1 and (
      (p.expires_at < now() + interval '7 days' and p.progress < 0.8) or coalesce(p.last_active, p.starts_at) < now() - interval '7 days')
    order by (p.expires_at < now() + interval '7 days') desc, p.expires_at, p.progress
    limit ${limit}`);
  return list.map((r) => ({
    userId: String(r.user_id),
    name: String(r.name),
    email: String(r.email),
    courseId: String(r.course_id),
    course: String(r.course),
    progress: Number(r.progress),
    expiresAt: new Date(String(r.expires_at)),
    lastActive: r.last_active ? new Date(String(r.last_active)) : null,
    reason: r.reason === "ending" ? "ending" : "inactive",
    lastNudgedAt: r.last_nudged ? new Date(String(r.last_nudged)) : null,
  }));
}

export type BatchRow = { id: string; label: string; target: string; createdAt: Date; codes: number; codesUsed: number; redemptionsInRange: number; renewalsInRange: number; redeemBy: Date | null };

export async function batchTable(s: Scope): Promise<BatchRow[]> {
  const list = await rows<Record<string, unknown>>(sql`with ${redemptionsCte(s)}
    select b.id, b.label, coalesce(c.title, bu.title, '—') as target, b.created_at, b.redeem_by,
      (select count(*) from access_codes ac where ac.batch_id = b.id) as codes,
      (select count(*) from access_codes ac where ac.batch_id = b.id and ac.uses_count > 0) as codes_used,
      (select count(*) from redemptions rd join access_codes ac on ac.id = rd.code_id where ac.batch_id = b.id and rd.redeemed_at >= ${s.from} and rd.redeemed_at <= ${s.to}) as in_range,
      (select count(*) from redemptions rd join access_codes ac on ac.id = rd.code_id where ac.batch_id = b.id and rd.redeemed_at >= ${s.from} and rd.redeemed_at <= ${s.to}
        and exists (select 1 from redemptions r2 join access_codes c2 on c2.id = r2.code_id where r2.user_id = rd.user_id and c2.school_id = ${s.schoolId}::uuid and r2.redeemed_at < rd.redeemed_at)) as renewals
    from code_batches b
    left join courses c on c.id = b.course_id
    left join bundles bu on bu.id = b.bundle_id
    where b.school_id = ${s.schoolId}::uuid and ${batchCovers(s)} ${batchFilter(s)}
    order by b.created_at desc`);
  return list.map((r) => ({
    id: String(r.id),
    label: String(r.label),
    target: String(r.target),
    createdAt: new Date(String(r.created_at)),
    redeemBy: r.redeem_by ? new Date(String(r.redeem_by)) : null,
    codes: num(r.codes),
    codesUsed: num(r.codes_used),
    redemptionsInRange: num(r.in_range),
    renewalsInRange: num(r.renewals),
  }));
}

export type LiveRow = { id: string; kind: "huddle" | "codealong"; course: string; startedAt: Date; endedAt: Date | null; startedBy: string; learners: number; peak: number; avgMinutes: number | null };

/** Huddles and code-alongs in range, with how many learners came and for how long. */
export async function liveSessions(s: Scope): Promise<LiveRow[]> {
  const list = await rows<Record<string, unknown>>(sql`
    with sessions as (
      select id, 'huddle' as kind, course_id, started_by_id, started_at, ended_at, peak_people from huddles
      where course_id in (${ids(s.courseIds)}) and started_at >= ${s.from} and started_at <= ${s.to}
      union all
      select id, 'codealong', course_id, started_by_id, started_at, ended_at, peak_people from code_alongs
      where course_id in (${ids(s.courseIds)}) and started_at >= ${s.from} and started_at <= ${s.to}
    )
    select se.id, se.kind, c.title as course, se.started_at, se.ended_at, se.peak_people,
      coalesce(u.first_name || ' ' || u.last_name, '—') as started_by,
      (select count(distinct a.user_id) from live_attendance a where a.session_id = se.id and not a.staff) as learners,
      (select avg(extract(epoch from coalesce(a.left_at, se.ended_at, now()) - a.joined_at) / 60) from live_attendance a where a.session_id = se.id and not a.staff) as avg_minutes
    from sessions se join courses c on c.id = se.course_id left join users u on u.id = se.started_by_id
    order by se.started_at desc limit 300`);
  return list.map((r) => ({
    id: String(r.id),
    kind: r.kind === "codealong" ? "codealong" : "huddle",
    course: String(r.course),
    startedAt: new Date(String(r.started_at)),
    endedAt: r.ended_at ? new Date(String(r.ended_at)) : null,
    startedBy: String(r.started_by),
    learners: num(r.learners),
    peak: num(r.peak_people),
    avgMinutes: r.avg_minutes === null ? null : Number(r.avg_minutes),
  }));
}
