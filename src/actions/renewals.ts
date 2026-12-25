"use server";

import { and, eq } from "drizzle-orm";
import { redirect } from "next/navigation";
import { db } from "@/db";
import { accessCodes, courses, enrollments, renewalRequests, users } from "@/db/schema";
import { audit } from "@/lib/audit";
import { displayName, requireUser } from "@/lib/auth";
import { createBatch } from "@/lib/codes";
import { env } from "@/lib/env";
import { sendMail } from "@/lib/mail";
import { askRenewal } from "@/lib/renewals";
import { ADMIN_ROLES, loadVisibleSchool, requireSchoolRole, schoolPath } from "@/lib/tenancy";

/** Learner: "Let the school know I want to renew". */
export async function askRenewalAction(formData: FormData) {
  const slug = String(formData.get("school") ?? "");
  const courseSlug = String(formData.get("course") ?? "");
  const user = await requireUser(schoolPath(slug, `/renew/${courseSlug}`));
  const { school } = await loadVisibleSchool(slug);
  const [course] = await db.select().from(courses).where(and(eq(courses.schoolId, school.id), eq(courses.slug, courseSlug))).limit(1);
  if (!course) redirect(schoolPath(slug, "/learn"));
  const [enrollment] = await db.select().from(enrollments).where(and(eq(enrollments.userId, user.id), eq(enrollments.courseId, course.id))).limit(1);
  if (!enrollment) redirect(schoolPath(slug, `/courses/${course.slug}`));
  const r = await askRenewal({ school, course, learner: user, message: String(formData.get("message") ?? ""), accessEnds: enrollment.expiresAt });
  redirect(`${schoolPath(slug, `/renew/${course.slug}`)}?${r.again ? "again=1" : "sent=1"}`);
}

async function requestForAdmin(formData: FormData) {
  const slug = String(formData.get("school") ?? "");
  const ctx = await requireSchoolRole(slug, ADMIN_ROLES);
  const id = String(formData.get("id") ?? "");
  const [row] = /^[0-9a-f-]{36}$/.test(id)
    ? await db
        .select({ r: renewalRequests, learner: users, course: courses })
        .from(renewalRequests)
        .innerJoin(users, eq(users.id, renewalRequests.userId))
        .innerJoin(courses, eq(courses.id, renewalRequests.courseId))
        .where(and(eq(renewalRequests.id, id), eq(renewalRequests.schoolId, ctx.school.id)))
        .limit(1)
    : [];
  return { ...ctx, slug, row };
}

/** Admin: the learner has paid. Create one code for the course and email it to them. */
export async function sendRenewalCodeAction(formData: FormData) {
  const { school, user, slug, row } = await requestForAdmin(formData);
  const back = schoolPath(slug, "/admin/renewals");
  if (!row || row.r.status !== "OPEN") redirect(`${back}?error=handled`);
  const days = Math.min(3650, Math.max(1, Math.round(Number(formData.get("days")) || 30)));
  // Claim the request first, so two admins can't both send a code.
  const claimed = await db
    .update(renewalRequests)
    .set({ status: "DONE", handledById: user.id, handledAt: new Date() })
    .where(and(eq(renewalRequests.id, row.r.id), eq(renewalRequests.status, "OPEN")))
    .returning({ id: renewalRequests.id });
  if (!claimed.length) redirect(`${back}?error=handled`);
  const who = displayName(row.learner);
  const batch = await createBatch({
    schoolId: school.id,
    label: `Renewal · ${who}`.slice(0, 80),
    courseId: row.course.id,
    quantity: 1,
    usesPerCode: 1,
    accessDays: days,
    redeemBy: null,
    createdById: user.id,
  });
  const [code] = await db.select().from(accessCodes).where(eq(accessCodes.batchId, batch.id)).limit(1);
  await db.update(renewalRequests).set({ codeId: code?.id ?? null }).where(eq(renewalRequests.id, row.r.id));
  if (code) {
    await sendMail({
      to: row.learner.email,
      subject: `Your new access code for ${row.course.title}`,
      lines: [
        `Hi ${row.learner.firstName},`,
        `Thanks! Here’s your code for ${days} days of ${row.course.title} at ${school.name}:`,
        code.code,
        "It adds the days on top of any time you have left, and your progress is kept.",
      ],
      action: { label: "Redeem my code", url: `${env.appUrl}${schoolPath(slug, `/redeem?code=${encodeURIComponent(code.code)}`)}` },
      replyTo: user.email,
    });
  }
  await audit({ schoolId: school.id, actorId: user.id, action: "renewal.code_sent", summary: `sent ${who} a ${days}-day code for ${row.course.title}` });
  redirect(`${back}?ok=sent&name=${encodeURIComponent(who)}`);
}

/** Admin: close a request without sending a code (handled another way, or not going ahead). */
export async function closeRenewalAction(formData: FormData) {
  const { school, user, slug, row } = await requestForAdmin(formData);
  const back = schoolPath(slug, "/admin/renewals");
  if (!row || row.r.status !== "OPEN") redirect(`${back}?error=handled`);
  const done = formData.get("as") === "done";
  await db
    .update(renewalRequests)
    .set({ status: done ? "DONE" : "DISMISSED", handledById: user.id, handledAt: new Date() })
    .where(and(eq(renewalRequests.id, row.r.id), eq(renewalRequests.status, "OPEN")));
  await audit({ schoolId: school.id, actorId: user.id, action: done ? "renewal.done" : "renewal.dismissed", summary: `${done ? "marked as done" : "dismissed"} ${displayName(row.learner)}’s renewal request for ${row.course.title}` });
  redirect(`${back}?ok=${done ? "done" : "dismissed"}`);
}
