"use server";

import { and, eq, inArray } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { db } from "@/db";
import { accessCodes, bundleCourses, bundles, codeBatches, courses, enrollments, memberships, users } from "@/db/schema";
import type { FormState } from "@/components/form";
import { audit } from "@/lib/audit";
import { displayName } from "@/lib/auth";
import { createBatch, DAY_MS } from "@/lib/codes";
import { env } from "@/lib/env";
import { fmtDate, fromLocalInput } from "@/lib/format";
import { sendMail } from "@/lib/mail";
import { ADMIN_ROLES, requireSchoolRole, schoolPath } from "@/lib/tenancy";

/* ───────── Code batches ───────── */

export async function createBatchAction(_: FormState, fd: FormData): Promise<FormState> {
  const slug = String(fd.get("school"));
  const { school, user } = await requireSchoolRole(slug, ADMIN_ROLES);
  const parsed = z
    .object({
      label: z.string().trim().min(1, "Give the batch a label, e.g. “January cohort”.").max(80),
      target: z.string().regex(/^(course|bundle):[0-9a-f-]{36}$/, "Choose what the codes unlock."),
      quantity: z.coerce.number().int().min(1, "Create at least one code.").max(1000, "Create at most 1,000 codes at a time."),
      usesPerCode: z.coerce.number().int().min(1).max(10000),
      accessDays: z.coerce.number().int().min(1).max(3650),
      redeemBy: z.string().optional(),
    })
    .safeParse(Object.fromEntries(fd));
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const d = parsed.data;
  const [kind, id] = d.target.split(":");
  if (kind === "course") {
    const [c] = await db.select().from(courses).where(and(eq(courses.id, id), eq(courses.schoolId, school.id)));
    if (!c) return { error: "Course not found." };
  } else {
    const [b] = await db.select().from(bundles).where(and(eq(bundles.id, id), eq(bundles.schoolId, school.id)));
    if (!b) return { error: "Bundle not found." };
  }
  const redeemBy = d.redeemBy ? fromLocalInput(`${d.redeemBy}T23:59`) : null;
  const batch = await createBatch({
    schoolId: school.id,
    label: d.label,
    courseId: kind === "course" ? id : null,
    bundleId: kind === "bundle" ? id : null,
    quantity: d.quantity,
    usesPerCode: d.usesPerCode,
    accessDays: d.accessDays,
    redeemBy,
    createdById: user.id,
  });
  await audit({ schoolId: school.id, actorId: user.id, action: "codes.created", summary: `created ${d.quantity} codes in “${d.label}”` });
  redirect(schoolPath(slug, `/admin/codes/${batch.id}`));
}

async function codeInSchool(slug: string, codeId: string) {
  const ctx = await requireSchoolRole(slug, ADMIN_ROLES);
  const [code] = await db.select().from(accessCodes).where(and(eq(accessCodes.id, codeId), eq(accessCodes.schoolId, ctx.school.id)));
  return { ...ctx, code };
}

export async function setCodeStatusAction(fd: FormData) {
  const slug = String(fd.get("school"));
  const status = fd.get("status") === "VOID" ? "VOID" : "ACTIVE";
  const { code, school, user } = await codeInSchool(slug, String(fd.get("codeId")));
  if (!code) return;
  await db.update(accessCodes).set({ status }).where(eq(accessCodes.id, code.id));
  await audit({ schoolId: school.id, actorId: user.id, action: status === "VOID" ? "code.voided" : "code.restored", summary: `${status === "VOID" ? "voided" : "restored"} ${code.code}` });
  revalidatePath(schoolPath(slug, `/admin/codes/${code.batchId}`));
}

export async function deleteBatchAction(fd: FormData) {
  const slug = String(fd.get("school"));
  const { school, user } = await requireSchoolRole(slug, ADMIN_ROLES);
  const id = String(fd.get("batchId"));
  const [b] = await db.select().from(codeBatches).where(and(eq(codeBatches.id, id), eq(codeBatches.schoolId, school.id)));
  if (!b) return;
  // Void rather than delete so redemptions and history stay intact.
  await db.update(accessCodes).set({ status: "VOID" }).where(eq(accessCodes.batchId, id));
  await audit({ schoolId: school.id, actorId: user.id, action: "codes.voided", summary: `voided all unused codes in “${b.label}”` });
  revalidatePath(schoolPath(slug, `/admin/codes/${id}`));
}

/* ───────── Enrollments: extend, revoke, restore, grant ───────── */

async function enrollmentInSchool(slug: string, id: string) {
  const ctx = await requireSchoolRole(slug, ADMIN_ROLES);
  const [row] = await db
    .select({ e: enrollments, u: users, c: courses })
    .from(enrollments)
    .innerJoin(users, eq(users.id, enrollments.userId))
    .innerJoin(courses, eq(courses.id, enrollments.courseId))
    .where(and(eq(enrollments.id, id), eq(enrollments.schoolId, ctx.school.id)));
  return { ...ctx, row };
}

export async function extendEnrollmentAction(fd: FormData) {
  const slug = String(fd.get("school"));
  const days = Math.min(3650, Math.max(1, Number(fd.get("days") ?? 30) || 30));
  const { row, school, user } = await enrollmentInSchool(slug, String(fd.get("enrollmentId")));
  if (!row) return;
  const now = new Date();
  const base = row.e.status === "ACTIVE" && row.e.expiresAt > now ? row.e.expiresAt : now;
  const expiresAt = new Date(base.getTime() + days * DAY_MS);
  await db
    .update(enrollments)
    .set({ status: "ACTIVE", expiresAt, revokedReason: null, reminderSentAt: null, ...(base === now ? { startsAt: now } : {}) })
    .where(eq(enrollments.id, row.e.id));
  await audit({ schoolId: school.id, actorId: user.id, action: "access.extended", summary: `extended ${displayName(row.u)}'s access to ${row.c.title} by ${days} days` });
  await sendMail({
    to: row.u.email,
    subject: `Your access to ${row.c.title} was extended`,
    lines: [`Hi ${row.u.firstName},`, `${school.name} extended your access to ${row.c.title}. It now runs until ${fmtDate(expiresAt)}.`],
    action: { label: "Continue learning", url: `${env.appUrl}${schoolPath(slug, `/learn/${row.c.slug}`)}` },
  });
  revalidatePath(schoolPath(slug, "/admin"), "layout");
}

export async function revokeEnrollmentAction(fd: FormData) {
  const slug = String(fd.get("school"));
  const reason = String(fd.get("reason") ?? "").trim().slice(0, 200) || null;
  const { row, school, user } = await enrollmentInSchool(slug, String(fd.get("enrollmentId")));
  if (!row) return;
  await db.update(enrollments).set({ status: "REVOKED", revokedReason: reason }).where(eq(enrollments.id, row.e.id));
  await audit({ schoolId: school.id, actorId: user.id, action: "access.revoked", summary: `revoked ${displayName(row.u)}'s access to ${row.c.title}${reason ? ` (reason: ${reason})` : ""}` });
  revalidatePath(schoolPath(slug, "/admin"), "layout");
}

export async function restoreEnrollmentAction(fd: FormData) {
  const slug = String(fd.get("school"));
  const { row, school, user } = await enrollmentInSchool(slug, String(fd.get("enrollmentId")));
  if (!row) return;
  await db.update(enrollments).set({ status: "ACTIVE", revokedReason: null }).where(eq(enrollments.id, row.e.id));
  await audit({ schoolId: school.id, actorId: user.id, action: "access.restored", summary: `restored ${displayName(row.u)}'s access to ${row.c.title}` });
  revalidatePath(schoolPath(slug, "/admin"), "layout");
}

/** Give a student access without a code (e.g. a scholarship or a fix). */
export async function grantAccessAction(_: FormState, fd: FormData): Promise<FormState> {
  const slug = String(fd.get("school"));
  const { school, user } = await requireSchoolRole(slug, ADMIN_ROLES);
  const email = String(fd.get("email") ?? "").trim().toLowerCase();
  const target = String(fd.get("target") ?? "");
  const days = Math.min(3650, Math.max(1, Number(fd.get("days") ?? 30) || 30));
  const [student] = await db.select().from(users).where(eq(users.email, email)).limit(1);
  if (!student) return { error: "No account uses that email. Ask the student to create a free account first." };
  const [kind, id] = target.split(":");
  let courseIds: string[] = [];
  if (kind === "course") courseIds = [id];
  else if (kind === "bundle") courseIds = (await db.select().from(bundleCourses).where(eq(bundleCourses.bundleId, id))).map((b) => b.courseId);
  const list = courseIds.length
    ? await db.select().from(courses).where(and(inArray(courses.id, courseIds), eq(courses.schoolId, school.id)))
    : [];
  if (list.length === 0) return { error: "Choose a course or bundle." };
  const now = new Date();
  for (const c of list) {
    const expiresAt = new Date(now.getTime() + days * DAY_MS);
    await db
      .insert(enrollments)
      .values({ userId: student.id, courseId: c.id, schoolId: school.id, startsAt: now, expiresAt, source: "MANUAL" })
      .onConflictDoUpdate({
        target: [enrollments.userId, enrollments.courseId],
        set: { status: "ACTIVE", startsAt: now, expiresAt, source: "MANUAL", revokedReason: null, reminderSentAt: null },
      });
  }
  await db.insert(memberships).values({ schoolId: school.id, userId: student.id, role: "STUDENT" }).onConflictDoNothing();
  await audit({ schoolId: school.id, actorId: user.id, action: "access.granted", summary: `gave ${displayName(student)} ${days} days of ${list.map((c) => c.title).join(", ")}` });
  await sendMail({
    to: student.email,
    subject: `You now have access at ${school.name}`,
    lines: [`Hi ${student.firstName},`, `${school.name} gave you ${days} days of access to ${list.map((c) => c.title).join(", ")}.`],
    action: { label: "Start learning", url: `${env.appUrl}${schoolPath(slug, "/learn")}` },
  });
  revalidatePath(schoolPath(slug, "/admin/students"));
  return { ok: `Access granted to ${displayName(student)} for ${days} days.` };
}

/* ───────── Bundles ───────── */

export async function saveBundleAction(_: FormState, fd: FormData): Promise<FormState> {
  const slug = String(fd.get("school"));
  const { school, user } = await requireSchoolRole(slug, ADMIN_ROLES);
  const title = String(fd.get("title") ?? "").trim();
  if (title.length < 2) return { error: "Give the bundle a title." };
  const description = String(fd.get("description") ?? "").trim().slice(0, 300) || null;
  const coverColor = /^#[0-9a-fA-F]{6}$/.test(String(fd.get("coverColor"))) ? String(fd.get("coverColor")) : "#9A3412";
  const ids = fd.getAll("courseIds").map(String);
  const valid = ids.length
    ? (await db.select({ id: courses.id }).from(courses).where(and(inArray(courses.id, ids), eq(courses.schoolId, school.id)))).map((c) => c.id)
    : [];
  if (valid.length === 0) return { error: "Pick at least one course for the bundle." };
  const published = fd.get("published") === "on";
  const bundleId = String(fd.get("bundleId") ?? "");
  await db.transaction(async (tx) => {
    let id = bundleId;
    if (id) {
      const [b] = await tx.update(bundles).set({ title, description, coverColor, published }).where(and(eq(bundles.id, id), eq(bundles.schoolId, school.id))).returning();
      if (!b) return;
      await tx.delete(bundleCourses).where(eq(bundleCourses.bundleId, id));
    } else {
      const [b] = await tx.insert(bundles).values({ schoolId: school.id, title, description, coverColor, published }).returning();
      id = b.id;
    }
    await tx.insert(bundleCourses).values(valid.map((courseId) => ({ bundleId: id, courseId })));
  });
  await audit({ schoolId: school.id, actorId: user.id, action: "bundle.saved", summary: `saved bundle ${title}` });
  revalidatePath(schoolPath(slug), "layout");
  return { ok: "Bundle saved." };
}

export async function deleteBundleAction(fd: FormData) {
  const slug = String(fd.get("school"));
  const { school, user } = await requireSchoolRole(slug, ADMIN_ROLES);
  const id = String(fd.get("bundleId"));
  const [b] = await db.delete(bundles).where(and(eq(bundles.id, id), eq(bundles.schoolId, school.id))).returning();
  if (b) await audit({ schoolId: school.id, actorId: user.id, action: "bundle.deleted", summary: `deleted bundle ${b.title}` });
  redirect(schoolPath(slug, "/admin/bundles"));
}
