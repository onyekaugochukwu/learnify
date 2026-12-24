"use server";

import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { db } from "@/db";
import { courses, lessons, modules, submissions, users, certificates } from "@/db/schema";
import { audit } from "@/lib/audit";
import { displayName } from "@/lib/auth";
import { env } from "@/lib/env";
import { sendMail } from "@/lib/mail";
import { isAdminRole, requireSchoolRole, schoolPath } from "@/lib/tenancy";

export async function gradeSubmissionAction(fd: FormData) {
  const slug = String(fd.get("school"));
  const { school, user, role } = await requireSchoolRole(slug);
  const fail = (msg: string): never => redirect(schoolPath(slug, `/admin/grading?error=${encodeURIComponent(msg)}`));
  const id = String(fd.get("submissionId"));
  const [row] = await db
    .select({ s: submissions, l: lessons, c: courses, u: users })
    .from(submissions)
    .innerJoin(lessons, eq(lessons.id, submissions.lessonId))
    .innerJoin(modules, eq(modules.id, lessons.moduleId))
    .innerJoin(courses, eq(courses.id, modules.courseId))
    .innerJoin(users, eq(users.id, submissions.userId))
    .where(eq(submissions.id, id))
    .limit(1);
  if (!row || row.c.schoolId !== school.id) return fail("Submission not found.");
  if (!isAdminRole(role) && row.c.instructorId !== user.id) return fail("Only this course's instructor or an admin can grade it.");
  const grade = Number(fd.get("grade"));
  if (!Number.isFinite(grade) || grade < 0 || grade > row.l.maxPoints) return fail(`Enter a grade between 0 and ${row.l.maxPoints}.`);
  const feedback = String(fd.get("feedback") ?? "").trim().slice(0, 4000) || null;
  await db
    .update(submissions)
    .set({ grade: Math.round(grade), feedback, gradedAt: new Date(), gradedById: user.id })
    .where(eq(submissions.id, id));
  await audit({ schoolId: school.id, actorId: user.id, action: "submission.graded", summary: `graded ${displayName(row.u)}'s “${row.l.title}” ${Math.round(grade)}/${row.l.maxPoints}` });
  await sendMail({
    to: row.u.email,
    subject: `Your assignment was graded: ${row.l.title}`,
    lines: [`Hi ${row.u.firstName},`, `You scored ${Math.round(grade)} / ${row.l.maxPoints} on “${row.l.title}”.`, ...(feedback ? [`Feedback: ${feedback}`] : [])],
    action: { label: "View feedback", url: `${env.appUrl}${schoolPath(slug, `/learn/${row.c.slug}/${row.l.id}`)}` },
  });
  redirect(schoolPath(slug, `/admin/grading?ok=${encodeURIComponent(`Graded ${displayName(row.u)}'s “${row.l.title}”. They've been emailed.`)}`));
}

export async function reopenSubmissionAction(fd: FormData) {
  const slug = String(fd.get("school"));
  const { school, user } = await requireSchoolRole(slug);
  const id = String(fd.get("submissionId"));
  await db.update(submissions).set({ gradedAt: null, grade: null }).where(eq(submissions.id, id));
  await audit({ schoolId: school.id, actorId: user.id, action: "submission.reopened", summary: "reopened a graded submission" });
  revalidatePath(schoolPath(slug, "/admin/grading"));
}

export async function revokeCertificateAction(fd: FormData) {
  const slug = String(fd.get("school"));
  const { school, user } = await requireSchoolRole(slug, ["OWNER", "ADMIN"]);
  const id = String(fd.get("certificateId"));
  const restore = fd.get("restore") === "1";
  const [c] = await db.select().from(certificates).where(eq(certificates.id, id));
  if (!c || c.schoolId !== school.id) return;
  await db.update(certificates).set({ revokedAt: restore ? null : new Date() }).where(eq(certificates.id, id));
  await audit({ schoolId: school.id, actorId: user.id, action: restore ? "certificate.restored" : "certificate.revoked", summary: `${restore ? "restored" : "revoked"} certificate ${c.code} (${c.learnerName})` });
  revalidatePath(schoolPath(slug, "/admin/certificates"));
}
