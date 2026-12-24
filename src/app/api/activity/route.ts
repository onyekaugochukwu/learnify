import { getCurrentUser } from "@/lib/auth";
import { recordHeartbeat } from "@/lib/activity";
import { loadLessonContext } from "@/lib/lesson-context";

/** Heartbeat from an open lesson: counts time spent for learners with active access (not staff). */
export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user) return new Response(null, { status: 204 });
  const body = (await req.json().catch(() => null)) as { lessonId?: unknown } | null;
  const lessonId = typeof body?.lessonId === "string" && /^[0-9a-f-]{36}$/.test(body.lessonId) ? body.lessonId : null;
  if (!lessonId) return new Response(null, { status: 400 });
  const ctx = await loadLessonContext(lessonId, user);
  if (ctx && !ctx.staff && ctx.canParticipate) {
    await recordHeartbeat({ userId: user.id, lessonId, courseId: ctx.course.id, schoolId: ctx.school.id });
  }
  return new Response(null, { status: 204 });
}
