"use server";

import { and, eq } from "drizzle-orm";
import { redirect } from "next/navigation";
import { db } from "@/db";
import { memberships } from "@/db/schema";
import { getCurrentUser } from "@/lib/auth";
import { verifyPrefToken } from "@/lib/email-prefs";

/** From the link in an email: stop (or restart) one kind of email for one school, no sign-in needed. */
export async function setEmailPrefFromLinkAction(formData: FormData) {
  const m = String(formData.get("m") ?? "");
  const k = String(formData.get("k") ?? "");
  const t = String(formData.get("t") ?? "");
  const on = formData.get("on") === "1";
  if (!verifyPrefToken(m, k, t)) redirect("/unsubscribe?bad=1");
  await db.update(memberships).set(k === "nudges" ? { emailNudges: on } : { emailDigest: on }).where(eq(memberships.id, m));
  redirect(`/unsubscribe?${new URLSearchParams({ m, k, t, done: on ? "on" : "off" })}`);
}

/** From the account page: the signed-in person's own choices for one school. */
export async function setEmailPrefAction(formData: FormData) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  const m = String(formData.get("m") ?? "");
  if (!/^[0-9a-f-]{36}$/.test(m)) redirect("/account");
  await db
    .update(memberships)
    .set({ emailNudges: formData.get("nudges") === "on", emailDigest: formData.get("digest") === "on" })
    .where(and(eq(memberships.id, m), eq(memberships.userId, user.id)));
  redirect("/account?ok=emails#emails");
}
