"use server";

import { eq } from "drizzle-orm";
import { redirect } from "next/navigation";
import { db } from "@/db";
import { schools } from "@/db/schema";
import { displayName } from "@/lib/auth";
import { DEFAULT_NUDGE_BODY, DEFAULT_NUDGE_SUBJECT } from "@/lib/nudge-template";
import { NUDGE_BATCH_LIMIT, nudgeCandidates, sendNudges } from "@/lib/nudges";
import { parseFilters } from "@/lib/reports/filters";
import { reportScope } from "@/lib/reports/scope";
import { isAdminRole, requireSchoolRole, schoolPath } from "@/lib/tenancy";

const pair = (v: string) => {
  const [userId, courseId] = v.split(":");
  return /^[0-9a-f-]{36}$/.test(userId ?? "") && /^[0-9a-f-]{36}$/.test(courseId ?? "") ? { userId: userId!, courseId: courseId! } : null;
};

/** Staff: send nudge emails to the chosen learners (only in courses this person may see). */
export async function sendNudgesAction(formData: FormData) {
  const slug = String(formData.get("school") ?? "");
  const { school, user, role } = await requireSchoolRole(slug);
  const back = new URLSearchParams(String(formData.get("back") ?? ""));
  const { scope } = await reportScope(school.id, user, role, parseFilters(Object.fromEntries(back)));
  const pairs = formData
    .getAll("to")
    .map((v) => pair(String(v)))
    .filter((p): p is { userId: string; courseId: string } => !!p)
    .slice(0, NUDGE_BATCH_LIMIT);
  const subject = String(formData.get("subject") ?? "");
  const body = String(formData.get("body") ?? "");
  // Admins can keep this wording as the school's default (empty, or the built-in text, clears it).
  if (isAdminRole(role) && formData.get("saveDefault") === "1") {
    await db
      .update(schools)
      .set({ nudgeSubject: subject.trim() && subject.trim() !== DEFAULT_NUDGE_SUBJECT ? subject.trim().slice(0, 200) : null, nudgeBody: body.trim() && body.trim() !== DEFAULT_NUDGE_BODY ? body.trim().slice(0, 5000) : null })
      .where(eq(schools.id, school.id));
  }
  const candidates = await nudgeCandidates(school.id, scope.courseIds, pairs);
  const r = pairs.length ? await sendNudges({ school, sender: { id: user.id, email: user.email, name: displayName(user) }, candidates, subject, body }) : null;
  back.delete("ok");
  for (const k of ["sent", "recent", "optedOut", "overLimit", "failed"]) back.delete(k);
  if (r) {
    back.set("ok", "nudged");
    for (const [k, v] of Object.entries(r)) if (v) back.set(k, String(v));
  }
  redirect(`${schoolPath(slug, "/admin/reports")}?${back}#learners-at-risk`);
}
