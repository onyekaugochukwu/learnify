"use server";

import { and, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { db } from "@/db";
import { courses, memberships, schools, tutorEscalations, tutorMessages, users } from "@/db/schema";
import type { FormState } from "@/components/form";
import { audit } from "@/lib/audit";
import { displayName, getCurrentUser } from "@/lib/auth";
import { env } from "@/lib/env";
import { canViewContent, getEnrollment } from "@/lib/learning";
import { sendMail } from "@/lib/mail";
import { rateLimit } from "@/lib/ratelimit";
import { askTutor, defaultTutorSettings, saveTutorSettings, tutorStatus } from "@/lib/ai/tutor";
import { toView, type TutorView } from "@/lib/ai/tutor-view";
import { cleanDomains } from "@/lib/ai/websearch";
import { ADMIN_ROLES, effectiveRole, isAdminRole, isStaffRole, requireSchoolRole, schoolPath } from "@/lib/tenancy";

type AskReply = { messages?: TutorView[]; notice?: string; error?: string; remaining?: number | null };

/** Students with active access (and staff, to try it out) may ask about a course. */
async function courseAccess(courseId: string) {
  const user = await getCurrentUser();
  if (!user) return null;
  const [row] = await db
    .select({ course: courses, school: schools })
    .from(courses)
    .innerJoin(schools, eq(schools.id, courses.schoolId))
    .where(eq(courses.id, courseId))
    .limit(1);
  if (!row) return null;
  const role = await effectiveRole(row.school, user);
  const enrollment = await getEnrollment(user.id, row.course.id);
  if (!canViewContent(role, enrollment)) return null;
  if (!isStaffRole(role) && (row.school.status !== "ACTIVE" || row.course.status !== "PUBLISHED")) return null;
  return { user, role, ...row };
}

export async function askTutorAction(input: { courseId: string; lessonId?: string | null; question: string }): Promise<AskReply> {
  const question = String(input.question ?? "").trim();
  if (question.length < 2) return { error: "Type your question first." };
  if (question.length > 2000) return { error: "Keep questions under 2,000 characters." };
  const ctx = await courseAccess(String(input.courseId));
  if (!ctx) return { error: "You need active access to this course to use the tutor." };
  if (!(await rateLimit(`tutor:${ctx.user.id}`, 8, 60))) return { error: "You're asking very quickly. Wait a minute and try again." };
  const lessonId = input.lessonId && /^[0-9a-f-]{36}$/.test(input.lessonId) ? input.lessonId : null;
  const r = await askTutor({ schoolId: ctx.school.id, courseId: ctx.course.id, lessonId, student: ctx.user, question });
  const status = await tutorStatus(ctx.school.id, ctx.user.id);
  const view = (m: typeof r.question) => toView({ ...m, authorName: m.role === "student" ? displayName(ctx.user) : null, escalation: null }, ctx.school.slug, ctx.course.slug);
  return { messages: [view(r.question), ...(r.answer ? [view(r.answer)] : [])], notice: r.notice, remaining: status.remaining };
}

/** "Ask my instructor" on one of the tutor's answers. */
export async function escalateAction(input: { answerId: string; note?: string }): Promise<{ ok?: boolean; error?: string }> {
  const user = await getCurrentUser();
  if (!user) return { error: "Sign in again." };
  const [answer] = await db.select().from(tutorMessages).where(eq(tutorMessages.id, String(input.answerId))).limit(1);
  if (!answer || answer.studentId !== user.id || answer.role !== "tutor" || !answer.replyToId) return { error: "That answer wasn't found." };
  if (!(await courseAccess(answer.courseId))) return { error: "You need active access to this course." };
  if (!(await rateLimit(`escalate:${user.id}`, 10, 3600))) return { error: "You've sent several questions in the last hour. Try again later." };
  const note = String(input.note ?? "").trim().slice(0, 1000) || null;
  const [created] = await db
    .insert(tutorEscalations)
    .values({ schoolId: answer.schoolId, courseId: answer.courseId, studentId: user.id, questionId: answer.replyToId, answerId: answer.id, note })
    .onConflictDoNothing()
    .returning();
  if (!created) return { ok: true };

  // Email the course's instructor, or the school's admins when it has none.
  const [course] = await db.select().from(courses).where(eq(courses.id, answer.courseId));
  const [school] = await db.select().from(schools).where(eq(schools.id, answer.schoolId));
  const [q] = await db.select().from(tutorMessages).where(eq(tutorMessages.id, answer.replyToId));
  const staff = course.instructorId
    ? await db.select().from(users).where(eq(users.id, course.instructorId))
    : (
        await db
          .select({ u: users, role: memberships.role })
          .from(memberships)
          .innerJoin(users, eq(users.id, memberships.userId))
          .where(eq(memberships.schoolId, school.id))
      )
        .filter((a) => isAdminRole(a.role))
        .map((a) => a.u);
  await Promise.all(
    staff.map((s) =>
      sendMail({
        to: s.email,
        subject: `${user.firstName} asked for help in ${course.title}`,
        lines: [`${displayName(user)} wants a person to check an AI tutor answer.`, `Question: ${q?.body.slice(0, 500) ?? ""}`, ...(note ? [`Their note: ${note}`] : [])],
        action: { label: "Answer it", url: `${env.appUrl}${schoolPath(school.slug, "/admin/review?tab=tutor")}` },
      }),
    ),
  );
  return { ok: true };
}

/* ───────── Staff ───────── */

async function escalationForStaff(slug: string, id: string) {
  const ctx = await requireSchoolRole(slug);
  const [row] = await db
    .select({ e: tutorEscalations, course: courses, student: users })
    .from(tutorEscalations)
    .innerJoin(courses, eq(courses.id, tutorEscalations.courseId))
    .innerJoin(users, eq(users.id, tutorEscalations.studentId))
    .where(and(eq(tutorEscalations.id, id), eq(tutorEscalations.schoolId, ctx.school.id)));
  if (!row) throw new Error("That question wasn't found.");
  if (!isAdminRole(ctx.role) && row.course.instructorId !== ctx.user.id) throw new Error("Only this course's instructor or an admin can answer it.");
  return { ...ctx, ...row };
}

/** A plain form with a redirect: the answered question leaves the queue, so the notice shows at the top. */
export async function replyEscalationAction(fd: FormData) {
  const slug = String(fd.get("school"));
  const back = (q: string) => redirect(schoolPath(slug, `/admin/review?tab=tutor&${q}`));
  let ctx;
  try {
    ctx = await escalationForStaff(slug, String(fd.get("escalationId")));
  } catch (e) {
    return back(`error=${encodeURIComponent((e as Error).message)}`);
  }
  const body = String(fd.get("body") ?? "").trim();
  if (body.length < 2) return back(`error=${encodeURIComponent("Write a reply first.")}`);
  if (body.length > 6000) return back(`error=${encodeURIComponent("Keep replies under 6,000 characters.")}`);
  await db.insert(tutorMessages).values({
    schoolId: ctx.school.id,
    courseId: ctx.course.id,
    studentId: ctx.student.id,
    role: "staff",
    authorId: ctx.user.id,
    body,
    replyToId: ctx.e.questionId,
  });
  await db.update(tutorEscalations).set({ status: "ANSWERED", handledById: ctx.user.id, handledAt: new Date() }).where(eq(tutorEscalations.id, ctx.e.id));
  await audit({ schoolId: ctx.school.id, actorId: ctx.user.id, action: "tutor.answered", summary: `answered ${displayName(ctx.student)}'s tutor question in ${ctx.course.title}` });
  await sendMail({
    to: ctx.student.email,
    subject: `${displayName(ctx.user)} answered your question`,
    lines: [`Hi ${ctx.student.firstName},`, `${displayName(ctx.user)} replied to the question you asked in ${ctx.course.title}:`, body.slice(0, 1500)],
    action: { label: "Open the course", url: `${env.appUrl}${schoolPath(slug, `/learn/${ctx.course.slug}`)}` },
  });
  back(`ok=${encodeURIComponent(`Sent to ${ctx.student.firstName}. It appears in their tutor chat, and they've been emailed.`)}`);
}

export async function closeEscalationAction(fd: FormData) {
  const slug = String(fd.get("school"));
  const ctx = await escalationForStaff(slug, String(fd.get("escalationId")));
  await db.update(tutorEscalations).set({ status: "CLOSED", handledById: ctx.user.id, handledAt: new Date() }).where(eq(tutorEscalations.id, ctx.e.id));
  revalidatePath(schoolPath(slug, "/admin/review"));
}

export async function saveTutorSettingsAction(_: FormState, fd: FormData): Promise<FormState> {
  const slug = String(fd.get("school"));
  const { school, user } = await requireSchoolRole(slug, ADMIN_ROLES);
  const n = (k: string, max: number) => z.coerce.number().int().min(0).max(max).catch(0).parse(fd.get(k));
  const next = {
    enabled: fd.get("enabled") === "on",
    name: String(fd.get("name") ?? "").trim().slice(0, 40) || defaultTutorSettings.name,
    personality: String(fd.get("personality") ?? "").trim().slice(0, 1000) || defaultTutorSettings.personality,
    dailyLimit: n("dailyLimit", 1000),
    schoolDailyLimit: n("schoolDailyLimit", 1_000_000),
    webSearch: fd.get("webSearch") === "on",
    webDomains: cleanDomains(String(fd.get("webDomains") ?? "")),
    webDailyLimit: n("webDailyLimit", 1000),
  };
  await saveTutorSettings(school.id, next);
  await audit({ schoolId: school.id, actorId: user.id, action: "ai.tutor", summary: `${next.enabled ? "turned on" : "turned off"} the AI tutor and updated its settings` });
  revalidatePath(schoolPath(slug), "layout");
  return { ok: next.enabled ? "Saved. Students with active access now see the tutor in their lessons." : "Saved. The tutor is off." };
}
