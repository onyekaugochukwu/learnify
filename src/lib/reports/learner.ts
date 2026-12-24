import "server-only";
import { sql } from "drizzle-orm";
import { db } from "@/db";
import { env } from "../env";

const rows = async <T>(q: ReturnType<typeof sql>) => (await db.execute(q)).rows as T[];
const num = (v: unknown) => Number(v ?? 0) || 0;
const DAY = 86_400_000;

/** Consecutive days with learning, ending today or yesterday (a streak survives until the day is over). */
export function streakFrom(days: string[], today: string): number {
  const set = new Set(days);
  const back = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) - n * DAY).toISOString().slice(0, 10);
  let start = set.has(today) ? today : set.has(back(today, 1)) ? back(today, 1) : null;
  let n = 0;
  while (start && set.has(start)) {
    n++;
    start = back(start, 1);
  }
  return n;
}

/**
 * Lessons a week needed to finish before access ends, and whether the recent pace gets there.
 * Pace is lessons completed in the last 28 days, per week.
 */
export function paceFor(left: number, daysLeft: number, recentPerWeek: number) {
  if (left <= 0) return { needed: 0, onTrack: true };
  const weeks = Math.max(daysLeft, 1) / 7;
  const needed = Math.ceil((left / weeks) * 10) / 10;
  return { needed, onTrack: recentPerWeek >= needed };
}

/** A learner's own progress at one school: weekly lessons, time, streak, and pace per course. */
export async function learnerProgress(userId: string, schoolId: string) {
  const tz = env.timezone;
  const [weeks, [totals], days, courses] = await Promise.all([
    rows<Record<string, unknown>>(sql`
      with w as (select generate_series(date_trunc('week', now() at time zone ${tz}) - interval '7 weeks', date_trunc('week', now() at time zone ${tz}), interval '1 week') as week)
      select to_char(w.week, 'YYYY-MM-DD') as week,
        (select count(*) from lesson_progress lp join lessons l on l.id = lp.lesson_id join modules m on m.id = l.module_id join courses c on c.id = m.course_id
          where lp.user_id = ${userId}::uuid and c.school_id = ${schoolId}::uuid and date_trunc('week', lp.completed_at at time zone ${tz}) = w.week) as lessons
      from w order by w.week`),
    rows<Record<string, unknown>>(sql`
      select
        (select coalesce(sum(seconds), 0) from lesson_activity where user_id = ${userId}::uuid and school_id = ${schoolId}::uuid and day >= (now() - interval '7 days')::date) as seconds_7d,
        (select avg(q.score * 100.0 / nullif(q.total, 0)) from quiz_attempts q join lessons l on l.id = q.lesson_id join modules m on m.id = l.module_id join courses c on c.id = m.course_id
          where q.user_id = ${userId}::uuid and c.school_id = ${schoolId}::uuid) as quiz_avg,
        (select count(*) from certificates where user_id = ${userId}::uuid and school_id = ${schoolId}::uuid and revoked_at is null) as certificates`),
    rows<{ day: string }>(sql`
      select distinct to_char(d, 'YYYY-MM-DD') as day from (
        select day::timestamp as d from lesson_activity where user_id = ${userId}::uuid and school_id = ${schoolId}::uuid and day >= (now() - interval '400 days')::date
        union all
        select (lp.completed_at at time zone ${tz})::date::timestamp from lesson_progress lp join lessons l on l.id = lp.lesson_id join modules m on m.id = l.module_id join courses c on c.id = m.course_id
          where lp.user_id = ${userId}::uuid and c.school_id = ${schoolId}::uuid and lp.completed_at > now() - interval '400 days'
      ) x`),
    rows<Record<string, unknown>>(sql`
      select c.id, c.title, c.slug, e.expires_at,
        (select count(*) from lessons l join modules m on m.id = l.module_id where m.course_id = c.id) as lessons,
        (select count(*) from lesson_progress lp join lessons l on l.id = lp.lesson_id join modules m on m.id = l.module_id where m.course_id = c.id and lp.user_id = e.user_id) as done,
        (select count(*) from lesson_progress lp join lessons l on l.id = lp.lesson_id join modules m on m.id = l.module_id where m.course_id = c.id and lp.user_id = e.user_id and lp.completed_at > now() - interval '28 days') as recent
      from enrollments e join courses c on c.id = e.course_id
      where e.user_id = ${userId}::uuid and c.school_id = ${schoolId}::uuid and e.status = 'ACTIVE' and e.expires_at > now()
      order by e.expires_at`),
  ]);
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
  return {
    weeks: weeks.map((w) => ({ week: String(w.week), lessons: num(w.lessons) })),
    seconds7d: num(totals?.seconds_7d),
    quizAvg: totals?.quiz_avg === null || totals?.quiz_avg === undefined ? null : Number(totals.quiz_avg),
    certificates: num(totals?.certificates),
    streak: streakFrom(days.map((d) => d.day), today),
    courses: courses.map((c) => {
      const lessons = num(c.lessons);
      const done = Math.min(num(c.done), lessons);
      const expiresAt = new Date(String(c.expires_at));
      const daysLeft = Math.max(0, Math.ceil((expiresAt.getTime() - Date.now()) / DAY));
      const perWeek = num(c.recent) / 4;
      return { id: String(c.id), title: String(c.title), slug: String(c.slug), lessons, done, left: lessons - done, expiresAt, daysLeft, perWeek, ...paceFor(lessons - done, daysLeft, perWeek) };
    }),
  };
}
