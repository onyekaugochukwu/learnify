"use server";

import { and, count, eq, inArray, isNull } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { generateDraft, queueDraft } from "@/lib/ai/drafts";
import { redirect } from "next/navigation";
import { db } from "@/db";
import { comments, discussionDrafts, quizAttempts, quizQuestions, submissions, users } from "@/db/schema";
import type { FormState } from "@/components/form";
import { displayName, requireUser } from "@/lib/auth";
import { env } from "@/lib/env";
import { markLessonComplete } from "@/lib/learning";
import { loadLessonContext } from "@/lib/lesson-context";
import { sendMail } from "@/lib/mail";
import { rateLimit } from "@/lib/ratelimit";
import { saveUpload } from "@/lib/storage";
import { schoolPath } from "@/lib/tenancy";

async function ctxOrFail(lessonId: string) {
  const user = await requireUser();
  const ctx = await loadLessonContext(lessonId, user);
  if (!ctx || !ctx.canParticipate) throw new Error("You don't have access to this lesson.");
  return { user, ctx };
}

const lessonUrl = (ctx: NonNullable<Awaited<ReturnType<typeof loadLessonContext>>>, extra = "") =>
  schoolPath(ctx.school.slug, `/learn/${ctx.course.slug}/${ctx.lesson.id}${extra}`);

export async function markCompleteAction(fd: FormData) {
  const lessonId = String(fd.get("lessonId"));
  const { user, ctx } = await ctxOrFail(lessonId);
  if (ctx.lesson.type === "QUIZ" || ctx.lesson.type === "ASSIGNMENT") return; // completed by passing / submitting
  await markLessonComplete(user.id, lessonId);
  const next = String(fd.get("next") ?? "");
  revalidatePath(schoolPath(ctx.school.slug, "/learn"), "layout");
  redirect(next.startsWith("/") ? next : lessonUrl(ctx));
}

export async function submitQuizAction(fd: FormData) {
  const lessonId = String(fd.get("lessonId"));
  const { user, ctx } = await ctxOrFail(lessonId);
  if (ctx.lesson.type !== "QUIZ") return;
  const [{ n }] = await db
    .select({ n: count() })
    .from(quizAttempts)
    .where(and(eq(quizAttempts.userId, user.id), eq(quizAttempts.lessonId, lessonId)));
  if (!ctx.staff && ctx.lesson.maxAttempts && Number(n) >= ctx.lesson.maxAttempts) redirect(lessonUrl(ctx, "?error=no-attempts"));

  const qs = await db.select().from(quizQuestions).where(eq(quizQuestions.lessonId, lessonId));
  if (qs.length === 0) return;
  const answers: Record<string, string> = {};
  let score = 0;
  for (const q of qs) {
    const a = String(fd.get(`q_${q.id}`) ?? "");
    answers[q.id] = a;
    if (q.options.find((o) => o.id === a)?.correct) score++;
  }
  const passed = Math.round((score / qs.length) * 100) >= ctx.lesson.passMark;
  const [attempt] = await db
    .insert(quizAttempts)
    .values({ userId: user.id, lessonId, score, total: qs.length, passed, answers })
    .returning();
  if (passed) await markLessonComplete(user.id, lessonId);
  revalidatePath(schoolPath(ctx.school.slug, "/learn"), "layout");
  redirect(lessonUrl(ctx, `?attempt=${attempt.id}`));
}

export async function submitAssignmentAction(_: FormState, fd: FormData): Promise<FormState> {
  const lessonId = String(fd.get("lessonId"));
  let user, ctx;
  try {
    ({ user, ctx } = await ctxOrFail(lessonId));
  } catch (e) {
    return { error: (e as Error).message };
  }
  if (ctx.lesson.type !== "ASSIGNMENT") return { error: "This lesson doesn't take submissions." };
  const [existing] = await db
    .select()
    .from(submissions)
    .where(and(eq(submissions.lessonId, lessonId), eq(submissions.userId, user.id)))
    .limit(1);
  if (existing?.gradedAt) return { error: "This assignment has already been graded." };
  const note = String(fd.get("note") ?? "").trim().slice(0, 4000) || null;
  let up;
  try {
    up = await saveUpload(fd.get("file") as File | null, `submission/${ctx.school.id}/${lessonId}/${user.id}`);
  } catch (e) {
    return { error: (e as Error).message };
  }
  if (!up && !note && !existing) return { error: "Attach a file or write a note to submit." };

  const values = {
    note,
    fileKey: up?.key ?? existing?.fileKey ?? null,
    fileName: up?.name ?? existing?.fileName ?? null,
    submittedAt: new Date(),
  };
  if (existing) await db.update(submissions).set(values).where(eq(submissions.id, existing.id));
  else await db.insert(submissions).values({ lessonId, userId: user.id, ...values });
  await markLessonComplete(user.id, lessonId);

  // Let the course instructor know there's something to grade.
  if (ctx.course.instructorId && ctx.course.instructorId !== user.id) {
    const [inst] = await db.select().from(users).where(eq(users.id, ctx.course.instructorId));
    if (inst)
      await sendMail({
        to: inst.email,
        subject: `New submission: ${ctx.lesson.title}`,
        lines: [`${displayName(user)} submitted “${ctx.lesson.title}” in ${ctx.course.title}.`],
        action: { label: "Open grading", url: `${env.appUrl}${schoolPath(ctx.school.slug, "/admin/grading")}` },
      });
  }
  revalidatePath(lessonUrl(ctx));
  return { ok: existing ? "Submission updated. You can change it until it's graded." : "Submitted. You can change it until it's graded." };
}

export async function postCommentAction(_: FormState, fd: FormData): Promise<FormState> {
  const lessonId = String(fd.get("lessonId"));
  let user, ctx;
  try {
    ({ user, ctx } = await ctxOrFail(lessonId));
  } catch (e) {
    return { error: (e as Error).message };
  }
  if (!ctx.lesson.discussionEnabled) return { error: "Discussion is closed for this lesson." };
  if (!(await rateLimit(`comment:${user.id}`, 20, 600))) return { error: "You're posting very quickly. Wait a few minutes." };
  const body = String(fd.get("body") ?? "").trim();
  if (body.length < 2) return { error: "Write something first." };
  if (body.length > 4000) return { error: "Keep comments under 4,000 characters." };
  let parentId = String(fd.get("parentId") ?? "") || null;
  if (parentId) {
    const [parent] = await db.select().from(comments).where(and(eq(comments.id, parentId), eq(comments.lessonId, lessonId)));
    if (!parent) parentId = null;
    else if (parent.parentId) parentId = parent.parentId; // keep threads one level deep
  }
  const [posted] = await db.insert(comments).values({ lessonId, userId: user.id, parentId, body }).returning();

  // A student's new thread gets an AI-drafted reply for staff to review, if the school has it on.
  const draftId = !ctx.staff && !parentId ? await queueDraft({ schoolId: ctx.school.id, courseId: ctx.course.id, lessonId, questionId: posted.id }) : null;
  if (draftId) after(() => generateDraft(draftId));

  // Notify staff about new questions from students.
  if (!ctx.staff && !parentId && ctx.course.instructorId) {
    const [inst] = await db.select().from(users).where(eq(users.id, ctx.course.instructorId));
    if (inst)
      await sendMail({
        to: inst.email,
        subject: `New question on “${ctx.lesson.title}”`,
        lines: [`${displayName(user)} asked:`, body.slice(0, 600), ...(draftId ? ["An AI-drafted reply is waiting for you to review."] : [])],
        action: draftId
          ? { label: "Review the draft", url: `${env.appUrl}${schoolPath(ctx.school.slug, "/admin/review")}` }
          : { label: "Reply", url: `${env.appUrl}${lessonUrl(ctx, "?tab=discussion")}` },
      });
  }
  revalidatePath(lessonUrl(ctx));
  return { ok: "Posted." };
}

export async function deleteCommentAction(fd: FormData) {
  const id = String(fd.get("commentId"));
  const user = await requireUser();
  const [c] = await db.select().from(comments).where(and(eq(comments.id, id), isNull(comments.deletedAt)));
  if (!c) return;
  const ctx = await loadLessonContext(c.lessonId, user);
  if (!ctx || (c.userId !== user.id && !ctx.staff)) return;
  await db.update(comments).set({ deletedAt: new Date() }).where(eq(comments.id, id));
  // A question that's gone doesn't need its draft any more.
  await db
    .update(discussionDrafts)
    .set({ status: "REJECTED", decidedById: user.id, decidedAt: new Date(), updatedAt: new Date() })
    .where(and(eq(discussionDrafts.questionId, id), inArray(discussionDrafts.status, ["DRAFTING", "READY", "CLAIMED", "FAILED"])));
  revalidatePath(lessonUrl(ctx));
}
