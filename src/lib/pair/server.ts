import "server-only";
import { and, desc, eq, inArray, isNotNull, isNull, ne } from "drizzle-orm";
import { db } from "@/db";
import { codeAlongs, courses } from "@/db/schema";
import { huddlesEnabled } from "../huddle/server";
import { pairConfig } from "./config";

/** Code-alongs need the realtime service (as huddles do) and at least one language runner. */
export const codeAlongsEnabled = () => huddlesEnabled() && process.env.CODE_ALONGS_ENABLED !== "false" && Object.keys(pairConfig().runners).length > 0;

export async function liveCodeAlong(courseId: string) {
  const [row] = await db.select().from(codeAlongs).where(and(eq(codeAlongs.courseId, courseId), isNull(codeAlongs.endedAt))).limit(1);
  return row ?? null;
}

/** Live code-alongs in these courses, for dashboards. */
export async function liveCodeAlongs(courseIds: string[]) {
  if (!courseIds.length) return [];
  return db
    .select({ a: codeAlongs, c: courses })
    .from(codeAlongs)
    .innerJoin(courses, eq(courses.id, codeAlongs.courseId))
    .where(and(inArray(codeAlongs.courseId, courseIds), isNull(codeAlongs.endedAt)));
}

/** The code from a lesson's last finished code-along. Students see it only while staff leave it shared. */
export async function savedCodeAlong(lessonId: string, staff: boolean) {
  const [row] = await db
    .select()
    .from(codeAlongs)
    .where(and(eq(codeAlongs.lessonId, lessonId), isNotNull(codeAlongs.endedAt), ne(codeAlongs.code, "")))
    .orderBy(desc(codeAlongs.startedAt))
    .limit(1);
  // Hiding the latest doesn't bring back an older session's code.
  if (!row || (!staff && !row.shared)) return null;
  return row;
}
