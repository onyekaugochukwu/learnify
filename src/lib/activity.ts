import "server-only";
import { and, eq, isNull, lt, or, sql } from "drizzle-orm";
import { db } from "@/db";
import { lessonActivity, memberships } from "@/db/schema";

/** Most seconds one heartbeat can add (beats come every 30 s), and the most per lesson per day. */
export const BEAT_MAX_SECONDS = 60;
export const DAY_MAX_SECONDS = 4 * 3600;

type Where = { userId: string; lessonId: string; courseId: string; schoolId: string };
const today = sql`(now() at time zone 'utc')::date`;

/** A learner opened a lesson. */
export async function recordLessonView(w: Where) {
  await db
    .insert(lessonActivity)
    .values({ ...w, day: today as unknown as string, views: 1 })
    .onConflictDoUpdate({
      target: [lessonActivity.userId, lessonActivity.lessonId, lessonActivity.day],
      set: { views: sql`${lessonActivity.views} + 1`, lastAt: sql`now()` },
    });
  await touchLastSeen(w.schoolId, w.userId);
}

/**
 * The lesson is still open in a visible tab and the learner is active. Time is credited from the
 * last beat, capped, so a script can't add more than a minute per beat or four hours a day.
 */
export async function recordHeartbeat(w: Where) {
  const gap = sql`least(${BEAT_MAX_SECONDS}, greatest(0, floor(extract(epoch from now() - ${lessonActivity.lastAt}))))::int`;
  await db
    .insert(lessonActivity)
    .values({ ...w, day: today as unknown as string, views: 0 })
    .onConflictDoUpdate({
      target: [lessonActivity.userId, lessonActivity.lessonId, lessonActivity.day],
      set: { seconds: sql`least(${DAY_MAX_SECONDS}, ${lessonActivity.seconds} + ${gap})`, lastAt: sql`now()` },
    });
  await touchLastSeen(w.schoolId, w.userId);
}

/** Remembers when someone last used a school, writing at most every five minutes. */
export async function touchLastSeen(schoolId: string, userId: string) {
  await db
    .update(memberships)
    .set({ lastSeenAt: sql`now()` })
    .where(and(eq(memberships.schoolId, schoolId), eq(memberships.userId, userId), or(isNull(memberships.lastSeenAt), lt(memberships.lastSeenAt, sql`now() - interval '5 minutes'`))));
}
