import "server-only";
import { sql } from "drizzle-orm";
import { db } from "@/db";
import { env } from "../env";
import { beforeTracking, type ReportFilters } from "./filters";

const rows = async <T>(q: ReturnType<typeof sql>) => (await db.execute(q)).rows as T[];
const num = (v: unknown) => Number(v ?? 0) || 0;

/** Platform-wide figures for the super-admin, and one row per school. */
export async function platformReport(f: ReportFilters) {
  const tz = env.timezone;
  const b = sql.raw(`'${f.bucket}'`);
  const step = sql.raw(`'1 ${f.bucket}'::interval`);
  const [[totals], series, schools, [first]] = await Promise.all([
    rows<Record<string, unknown>>(sql`
      select
        (select count(*) from schools where status = 'ACTIVE') as active_schools,
        (select count(*) from schools where status = 'PENDING') as pending_schools,
        (select count(distinct user_id) from enrollments where status = 'ACTIVE' and expires_at > now()) as learners_with_access,
        (select count(*) from redemptions where redeemed_at >= ${f.from} and redeemed_at <= ${f.to}) as redemptions,
        (select count(distinct user_id) from lesson_activity where day >= ${f.from}::date and day <= ${f.to}::date) as active_learners,
        (select count(*) from lesson_progress where completed_at >= ${f.from} and completed_at <= ${f.to}) as lessons,
        (select count(*) from users where created_at >= ${f.from} and created_at <= ${f.to}) as new_accounts,
        (select coalesce(sum(tokens_in + tokens_out), 0) from ai_usage where created_at >= ${f.from} and created_at <= ${f.to}) as ai_tokens`),
    rows<Record<string, unknown>>(sql`
      with buckets as (select generate_series(date_trunc(${b}, ${f.from}::timestamptz at time zone ${tz}), date_trunc(${b}, ${f.to}::timestamptz at time zone ${tz}), ${step}) as bucket),
      red as (select date_trunc(${b}, redeemed_at at time zone ${tz}) as bucket, count(*) as n from redemptions where redeemed_at >= ${f.from} and redeemed_at <= ${f.to} group by 1),
      act as (select date_trunc(${b}, day::timestamp) as bucket, count(distinct user_id) as n from lesson_activity where day >= ${f.from}::date and day <= ${f.to}::date group by 1)
      select to_char(buckets.bucket, 'YYYY-MM-DD') as bucket, coalesce(red.n, 0) as redemptions, coalesce(act.n, 0) as active
      from buckets left join red using (bucket) left join act using (bucket) order by buckets.bucket`),
    rows<Record<string, unknown>>(sql`
      select s.id, s.name, s.slug, s.status, s.created_at,
        (select count(*) from courses c where c.school_id = s.id and c.status = 'PUBLISHED') as courses,
        (select count(distinct e.user_id) from enrollments e where e.school_id = s.id and e.status = 'ACTIVE' and e.expires_at > now()) as with_access,
        (select count(*) from redemptions r join access_codes ac on ac.id = r.code_id where ac.school_id = s.id and r.redeemed_at >= ${f.from} and r.redeemed_at <= ${f.to}) as redemptions,
        (select count(distinct a.user_id) from lesson_activity a where a.school_id = s.id and a.day >= ${f.from}::date and a.day <= ${f.to}::date) as active,
        (select count(*) from certificates ct where ct.school_id = s.id and ct.revoked_at is null and ct.issued_at >= ${f.from} and ct.issued_at <= ${f.to}) as certificates,
        (select coalesce(sum(tokens_in + tokens_out), 0) from ai_usage u where u.school_id = s.id and u.created_at >= ${f.from} and u.created_at <= ${f.to}) as ai_tokens,
        (select max(m.last_seen_at) from memberships m where m.school_id = s.id and m.role = 'STUDENT') as last_learner
      from schools s where s.status in ('ACTIVE', 'SUSPENDED')
      order by with_access desc, s.name`),
    rows<{ since: string | null }>(sql`select min(first_at) as since from lesson_activity`),
  ]);
  const since = first?.since ? new Date(first.since) : null;
  return {
    totals: Object.fromEntries(Object.entries(totals ?? {}).map(([k, v]) => [k, num(v)])) as Record<string, number>,
    // Active learners are blank for periods before activity tracking began.
    series: series.map((r) => ({ bucket: String(r.bucket), redemptions: num(r.redemptions), active: beforeTracking(String(r.bucket), f.bucket, since) ? null : num(r.active) })),
    schools: schools.map((r) => ({
      id: String(r.id),
      name: String(r.name),
      slug: String(r.slug),
      status: String(r.status),
      createdAt: new Date(String(r.created_at)),
      courses: num(r.courses),
      withAccess: num(r.with_access),
      redemptions: num(r.redemptions),
      active: num(r.active),
      certificates: num(r.certificates),
      aiTokens: num(r.ai_tokens),
      lastLearner: r.last_learner ? new Date(String(r.last_learner)) : null,
    })),
  };
}
