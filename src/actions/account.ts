"use server";

import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { db } from "@/db";
import { users } from "@/db/schema";
import type { FormState } from "@/components/form";
import { createSession, destroyOtherSessions, destroySession, getCurrentUser, hashPassword, requireUser, verifyPassword } from "@/lib/auth";
import { deleteAccount, deletionBlockers } from "@/lib/account-data";
import { redeemCode, RedeemError } from "@/lib/codes";
import { rateLimit } from "@/lib/ratelimit";
import { deleteObject, saveUpload } from "@/lib/storage";
import { getSchoolBySlug, schoolPath } from "@/lib/tenancy";

export async function updateProfileAction(_: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser();
  const parsed = z
    .object({ firstName: z.string().trim().min(1).max(60), lastName: z.string().trim().min(1).max(60) })
    .safeParse(Object.fromEntries(fd));
  if (!parsed.success) return { error: "Enter your first and last name." };
  await db.update(users).set(parsed.data).where(eq(users.id, user.id));
  revalidatePath("/account");
  return { ok: "Profile saved. New certificates will use this name." };
}

export async function changePasswordAction(_: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser();
  const [row] = await db.select().from(users).where(eq(users.id, user.id));
  if (!(await verifyPassword(String(fd.get("current") ?? ""), row.passwordHash))) return { error: "Your current password is wrong." };
  const next = String(fd.get("password") ?? "");
  if (next.length < 10) return { error: "Use at least 10 characters for your new password." };
  await db.update(users).set({ passwordHash: await hashPassword(next) }).where(eq(users.id, user.id));
  await destroyOtherSessions(user.id);
  await createSession(user.id);
  return { ok: "Password changed. You've been signed out on other devices." };
}

export async function uploadSignatureAction(_: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser();
  try {
    const file = fd.get("signature") as File | null;
    if (file && file.size > 0 && !["image/png", "image/jpeg"].includes(file.type))
      return { error: "Upload a PNG or JPG. A PNG with a transparent background looks best." };
    const up = await saveUpload(file, `signature/${user.id}`, { maxMb: 2, images: true });
    if (!up) return { error: "Choose an image of your signature." };
    await deleteObject(user.signatureKey);
    await db.update(users).set({ signatureKey: up.key }).where(eq(users.id, user.id));
  } catch (e) {
    return { error: (e as Error).message };
  }
  revalidatePath("/account");
  return { ok: "Signature saved. It will appear on certificates for courses you teach." };
}

export async function removeSignatureAction() {
  const user = await requireUser();
  await deleteObject(user.signatureKey);
  await db.update(users).set({ signatureKey: null }).where(eq(users.id, user.id));
  revalidatePath("/account");
}

/** Redeem from a dashboard. `school` limits the code to one school when given. */
export async function redeemAction(_: FormState, fd: FormData): Promise<FormState> {
  const user = await getCurrentUser();
  const slug = String(fd.get("school") ?? "") || null;
  const code = String(fd.get("code") ?? "");
  if (!user) redirect(`/login?next=${encodeURIComponent(slug ? schoolPath(slug, "/redeem") : "/dashboard")}`);
  if (!(await rateLimit(`redeem:${user.id}`, 15, 3600))) return { error: "Too many attempts. Please wait an hour and try again." };
  const school = slug ? await getSchoolBySlug(slug) : null;
  let dest: string;
  try {
    const r = await redeemCode(user.id, code, school?.id);
    dest = schoolPath(r.school.slug, `/learn?redeemed=${encodeURIComponent(r.code)}`);
  } catch (e) {
    if (e instanceof RedeemError) return { error: e.message };
    throw e;
  }
  redirect(dest);
}

/** Delete the signed-in account, after the password and a typed DELETE. */
export async function deleteAccountAction(_: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser("/account/delete");
  if (!(await rateLimit(`delete-account:${user.id}`, 5, 3600))) return { error: "Too many attempts. Please wait an hour." };
  if (String(fd.get("confirm") ?? "").trim() !== "DELETE") return { error: "Type DELETE in capitals to confirm." };
  const [row] = await db.select({ hash: users.passwordHash }).from(users).where(eq(users.id, user.id));
  if (!(await verifyPassword(String(fd.get("password") ?? ""), row?.hash ?? null))) return { error: "That password isn’t right." };
  const blockers = await deletionBlockers(user.id);
  if (blockers.length) return { error: blockers[0] };
  await deleteAccount(user.id);
  await destroySession().catch(() => undefined);
  redirect("/?deleted=1");
}
