"use server";

import { and, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { z } from "zod";
import { db } from "@/db";
import { comments, courses, discussionDrafts, lessons, users } from "@/db/schema";
import type { FormState } from "@/components/form";
import { audit } from "@/lib/audit";
import { displayName } from "@/lib/auth";
import { env } from "@/lib/env";
import { sendMail } from "@/lib/mail";
import { claimDraft, defaultDraftSettings, DraftError, forStudents, generateDraft, getDraftSettings, heldDraft, saveDraftSettings } from "@/lib/ai/drafts";
import { ADMIN_ROLES, isAdminRole, requireSchoolRole, schoolPath } from "@/lib/tenancy";

const reviewPath = (slug: string, q = "") => schoolPath(slug, `/admin/review${q}`);

/** Staff who may review a draft: admins, or the course's instructor. */
async function draftForStaff(fd: FormData) {
  const slug = String(fd.get("school"));
  const ctx = await requireSchoolRole(slug);
  const [row] = await db
    .select({ d: discussionDrafts, course: courses })
    .from(discussionDrafts)
    .innerJoin(courses, eq(courses.id, discussionDrafts.courseId))
    .where(and(eq(discussionDrafts.id, String(fd.get("draftId"))), eq(discussionDrafts.schoolId, ctx.school.id)));
  const back = (q: string): never => redirect(reviewPath(slug, `?${q}`));
  if (!row) back(`error=${encodeURIComponent("That draft wasn't found.")}`);
  if (!isAdminRole(ctx.role) && row!.course.instructorId !== ctx.user.id) back(`error=${encodeURIComponent("Only this course's instructor or an admin can review it.")}`);
  const settings = await getDraftSettings(ctx.school.id);
  return { ...ctx, slug, draft: row!.d, course: row!.course, settings, back };
}

const fail = (back: (q: string) => never, e: unknown): never => {
  if (e instanceof DraftError) back(`error=${encodeURIComponent(e.message)}`);
  throw e;
};

export async function claimDraftAction(fd: FormData) {
  const c = await draftForStaff(fd);
  try {
    await claimDraft(c.draft.id, c.user.id, c.settings.claimMinutes);
  } catch (e) {
    fail(c.back, e);
  }
  c.back(`open=${c.draft.id}#d-${c.draft.id}`);
}

export async function releaseDraftAction(fd: FormData) {
  const c = await draftForStaff(fd);
  await db
    .update(discussionDrafts)
    .set({ status: "READY", claimedById: null, claimedAt: null, updatedAt: new Date() })
    .where(and(eq(discussionDrafts.id, c.draft.id), eq(discussionDrafts.claimedById, c.user.id), eq(discussionDrafts.status, "CLAIMED")));
  c.back("");
}

/** Posts a reply in the lesson discussion and emails the student who asked. */
async function postReply(c: Awaited<ReturnType<typeof draftForStaff>>, body: string, aiAssisted: boolean) {
  const [q] = await db.select().from(comments).where(eq(comments.id, c.draft.questionId));
  const { body: clean, citations } = aiAssisted ? forStudents(body, c.draft.citations) : { body, citations: [] };
  const [reply] = await db
    .insert(comments)
    .values({ lessonId: c.draft.lessonId, userId: c.user.id, parentId: c.draft.questionId, body: clean, aiAssisted, citations })
    .returning();
  const [asker] = await db.select().from(users).where(eq(users.id, q.userId));
  const [lesson] = await db.select().from(lessons).where(eq(lessons.id, c.draft.lessonId));
  if (asker && asker.id !== c.user.id)
    await sendMail({
      to: asker.email,
      subject: `${displayName(c.user)} answered your question`,
      lines: [`Hi ${asker.firstName},`, `${displayName(c.user)} replied to your question on “${lesson?.title}”:`, clean.slice(0, 1500)],
      action: { label: "See the reply", url: `${env.appUrl}${schoolPath(c.slug, `/learn/${c.course.slug}/${c.draft.lessonId}?tab=discussion`)}` },
    });
  return reply;
}

export async function approveDraftAction(fd: FormData) {
  const c = await draftForStaff(fd);
  try {
    await heldDraft(c.draft.id, c.user.id, c.settings.claimMinutes);
  } catch (e) {
    fail(c.back, e);
  }
  const text = String(fd.get("text") ?? "").trim();
  if (text.length < 2) c.back(`open=${c.draft.id}&error=${encodeURIComponent("The reply is empty.")}`);
  const reply = await postReply(c, text.slice(0, 8000), true);
  await db
    .update(discussionDrafts)
    .set({ status: "PUBLISHED", decidedById: c.user.id, decidedAt: new Date(), replyId: reply.id, updatedAt: new Date() })
    .where(eq(discussionDrafts.id, c.draft.id));
  await audit({ schoolId: c.school.id, actorId: c.user.id, action: "draft.approved", summary: `approved an AI-drafted reply in ${c.course.title}${text !== c.draft.draft ? " (edited)" : ""}` });
  revalidatePath(schoolPath(c.slug), "layout");
  c.back(`ok=${encodeURIComponent("Posted in the lesson discussion. The student has been emailed.")}`);
}

/** "Reject and answer myself", or reject with no reply (the text is empty). */
export async function rejectDraftAction(fd: FormData) {
  const c = await draftForStaff(fd);
  try {
    await heldDraft(c.draft.id, c.user.id, c.settings.claimMinutes);
  } catch (e) {
    fail(c.back, e);
  }
  const own = String(fd.get("own") ?? "").trim().slice(0, 8000);
  const reply = own ? await postReply(c, own, false) : null;
  await db
    .update(discussionDrafts)
    .set({ status: "REJECTED", decidedById: c.user.id, decidedAt: new Date(), replyId: reply?.id ?? null, updatedAt: new Date() })
    .where(eq(discussionDrafts.id, c.draft.id));
  await audit({ schoolId: c.school.id, actorId: c.user.id, action: "draft.rejected", summary: `rejected an AI draft in ${c.course.title}${own ? " and answered it themselves" : ""}` });
  revalidatePath(schoolPath(c.slug), "layout");
  c.back(`ok=${encodeURIComponent(own ? "Your answer is posted. The student has been emailed." : "Draft rejected. Nothing was posted.")}`);
}

export async function retryDraftAction(fd: FormData) {
  const c = await draftForStaff(fd);
  await db.update(discussionDrafts).set({ status: "DRAFTING", error: null, updatedAt: new Date() }).where(and(eq(discussionDrafts.id, c.draft.id), eq(discussionDrafts.status, "FAILED")));
  after(() => generateDraft(c.draft.id));
  c.back(`ok=${encodeURIComponent("Drafting again. Refresh in a few seconds.")}`);
}

export async function saveDraftSettingsAction(_: FormState, fd: FormData): Promise<FormState> {
  const slug = String(fd.get("school"));
  const { school, user } = await requireSchoolRole(slug, ADMIN_ROLES);
  const next = {
    enabled: fd.get("enabled") === "on",
    claimMinutes: z.coerce.number().int().min(1).max(240).catch(defaultDraftSettings.claimMinutes).parse(fd.get("claimMinutes")),
    dailyLimit: z.coerce.number().int().min(0).max(100_000).catch(0).parse(fd.get("dailyLimit")),
  };
  await saveDraftSettings(school.id, next);
  await audit({ schoolId: school.id, actorId: user.id, action: "ai.drafts", summary: `${next.enabled ? "turned on" : "turned off"} AI-drafted discussion replies` });
  revalidatePath(schoolPath(slug, "/admin/ai"));
  return { ok: next.enabled ? "Saved. New student questions in lesson discussions will get a draft for review." : "Saved. Drafted replies are off." };
}
