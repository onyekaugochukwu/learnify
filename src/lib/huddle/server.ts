import "server-only";
import { and, eq, inArray, isNull } from "drizzle-orm";
import { db } from "@/db";
import { courses, huddles } from "@/db/schema";
import { realtimeToken } from "../realtime/token";

/** Where browsers reach the realtime service: REALTIME_PUBLIC_URL, or this site (behind a reverse proxy). */
export const realtimeUrl = () => (process.env.REALTIME_PUBLIC_URL ?? "").replace(/\/$/, "");
export const huddlesEnabled = () => process.env.HUDDLES_ENABLED !== "false" && (process.env.APP_SECRET ?? "").length >= 16;

export function realtimeProps(user: { id: string; firstName: string; lastName: string }) {
  return { url: realtimeUrl(), token: realtimeToken(user.id), me: { id: user.id, name: `${user.firstName} ${user.lastName}`.trim() } };
}

export async function liveHuddle(courseId: string) {
  const [h] = await db.select().from(huddles).where(and(eq(huddles.courseId, courseId), isNull(huddles.endedAt))).limit(1);
  return h ?? null;
}

/** Live huddles in these courses, for dashboards. */
export async function liveHuddles(courseIds: string[]) {
  if (!courseIds.length) return [];
  return db
    .select({ h: huddles, c: courses })
    .from(huddles)
    .innerJoin(courses, eq(courses.id, huddles.courseId))
    .where(and(inArray(huddles.courseId, courseIds), isNull(huddles.endedAt)));
}
