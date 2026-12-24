/** Who was in each huddle and code-along, and for how long (for reports). */
import { and, eq, isNull } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import * as s from "../src/db/schema";

type DB = NodePgDatabase<typeof s>;
type Kind = "huddle" | "codealong";
const quiet = (e: unknown) => console.error("[realtime] attendance", e);

/** Someone joined. Joining again from another tab keeps their open row. */
export async function attendJoin(db: DB, a: { kind: Kind; sessionId: string; schoolId: string; courseId: string; userId: string; staff: boolean }) {
  try {
    const [open] = await db
      .select({ id: s.liveAttendance.id })
      .from(s.liveAttendance)
      .where(and(eq(s.liveAttendance.sessionId, a.sessionId), eq(s.liveAttendance.userId, a.userId), isNull(s.liveAttendance.leftAt)))
      .limit(1);
    if (!open) await db.insert(s.liveAttendance).values(a);
  } catch (e) {
    quiet(e);
  }
}

export async function attendLeave(db: DB, sessionId: string, userId: string) {
  await db
    .update(s.liveAttendance)
    .set({ leftAt: new Date() })
    .where(and(eq(s.liveAttendance.sessionId, sessionId), eq(s.liveAttendance.userId, userId), isNull(s.liveAttendance.leftAt)))
    .catch(quiet);
}

/** The session ended (or the service restarted): everyone still in it has left. */
export async function attendEndAll(db: DB, sessionId?: string) {
  await db
    .update(s.liveAttendance)
    .set({ leftAt: new Date() })
    .where(sessionId ? and(eq(s.liveAttendance.sessionId, sessionId), isNull(s.liveAttendance.leftAt)) : isNull(s.liveAttendance.leftAt))
    .catch(quiet);
}
