"use server";

import { eq } from "drizzle-orm";
import { redirect } from "next/navigation";
import { z } from "zod";
import { db } from "@/db";
import { users } from "@/db/schema";
import type { FormState } from "@/components/form";
import {
  consumeAuthToken,
  createAuthToken,
  createSession,
  destroyOtherSessions,
  destroySession,
  getCurrentUser,
  hashPassword,
  verifyPassword,
} from "@/lib/auth";
import { previewCode, redeemCode, RedeemError } from "@/lib/codes";
import { env } from "@/lib/env";
import { sendMail } from "@/lib/mail";
import { clientIp, rateLimit } from "@/lib/ratelimit";
import { getSchoolBySlug, schoolPath } from "@/lib/tenancy";

const safeNext = (n: unknown) => (typeof n === "string" && n.startsWith("/") && !n.startsWith("//") ? n : null);

const password = z.string().min(10, "Use at least 10 characters for your password.").max(200);

const signUpSchema = z.object({
  firstName: z.string().trim().min(1, "Enter your first name.").max(60),
  lastName: z.string().trim().min(1, "Enter your last name.").max(60),
  email: z.string().trim().toLowerCase().email("Enter a valid email address."),
  password,
  code: z.string().trim().max(40).optional(),
  school: z.string().trim().max(80).optional(),
  next: z.string().optional(),
  terms: z.literal("on", { error: "Please accept the terms to continue." }),
});

export async function sendVerificationEmail(userId: string, email: string, firstName: string) {
  const token = await createAuthToken(userId, "VERIFY_EMAIL");
  await sendMail({
    to: email,
    subject: `Confirm your email for ${env.appName}`,
    lines: [`Hi ${firstName},`, `Please confirm your email address to finish setting up your ${env.appName} account.`],
    action: { label: "Confirm email", url: `${env.appUrl}/verify-email?token=${token}` },
  });
}

export async function signUpAction(_: FormState, fd: FormData): Promise<FormState> {
  if (!(await rateLimit(`signup:${await clientIp()}`, 10, 3600)))
    return { error: "Too many sign-up attempts. Please wait a while and try again." };

  const parsed = signUpSchema.safeParse(Object.fromEntries(fd));
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const d = parsed.data;

  const school = d.school ? await getSchoolBySlug(d.school) : null;

  // Check the code before creating the account so a typo doesn't leave the student stuck.
  if (d.code) {
    const p = await previewCode(d.code);
    if (!p) return { error: "We couldn't find that access code. Check it, or leave it empty and redeem it later." };
    if (school && p.school.id !== school.id) return { error: "This code belongs to a different school." };
    if (p.code.status === "VOID") return { error: "This code has been cancelled by the school." };
    if (p.code.usesCount >= p.batch.usesPerCode) return { error: "This code has already been used." };
    if (p.batch.redeemBy && p.batch.redeemBy < new Date()) return { error: "This code has expired. Ask the school for a new one." };
  }

  const [exists] = await db.select({ id: users.id }).from(users).where(eq(users.email, d.email)).limit(1);
  if (exists) return { error: "An account with this email already exists. Sign in instead, then redeem your code." };

  const [user] = await db
    .insert(users)
    .values({ email: d.email, firstName: d.firstName, lastName: d.lastName, passwordHash: await hashPassword(d.password) })
    .returning();
  await createSession(user.id);
  await sendVerificationEmail(user.id, user.email, user.firstName);

  let dest = safeNext(d.next) ?? (school ? schoolPath(school.slug, "/learn") : "/dashboard");
  if (d.code) {
    try {
      const r = await redeemCode(user.id, d.code, school?.id);
      dest = schoolPath(r.school.slug, `/learn?redeemed=${encodeURIComponent(r.code)}`);
    } catch (e) {
      const msg = e instanceof RedeemError ? e.message : "We couldn't redeem that code.";
      dest = `/dashboard?error=${encodeURIComponent(msg)}`;
    }
  }
  redirect(dest);
}

export async function signInAction(_: FormState, fd: FormData): Promise<FormState> {
  const email = String(fd.get("email") ?? "").trim().toLowerCase();
  const pw = String(fd.get("password") ?? "");
  const ip = await clientIp();
  if (!(await rateLimit(`login:${ip}`, 30, 900)) || !(await rateLimit(`login:${email}`, 8, 900)))
    return { error: "Too many sign-in attempts. Please wait 15 minutes and try again." };

  const [user] = await db.select().from(users).where(eq(users.email, email)).limit(1);
  // Always run bcrypt so response time doesn't reveal which emails exist.
  const ok = await verifyPassword(pw, user?.passwordHash ?? null);
  if (!user || !ok) return { error: "That email and password don't match." };

  await createSession(user.id);
  redirect(safeNext(fd.get("next")) ?? "/dashboard");
}

export async function signOutAction() {
  await destroySession();
  redirect("/");
}

export async function requestResetAction(_: FormState, fd: FormData): Promise<FormState> {
  const email = String(fd.get("email") ?? "").trim().toLowerCase();
  if (!(await rateLimit(`reset:${await clientIp()}`, 5, 3600)))
    return { error: "Too many requests. Please try again later." };
  const [user] = await db.select().from(users).where(eq(users.email, email)).limit(1);
  if (user) {
    const token = await createAuthToken(user.id, "RESET_PASSWORD");
    await sendMail({
      to: user.email,
      subject: `Reset your ${env.appName} password`,
      lines: [`Hi ${user.firstName},`, "Someone asked to reset your password. If that was you, use the button below. The link works for one hour."],
      action: { label: "Choose a new password", url: `${env.appUrl}/reset-password?token=${token}` },
    });
  }
  return { ok: "If an account exists for that email, we've sent a link to reset the password." };
}

export async function resetPasswordAction(_: FormState, fd: FormData): Promise<FormState> {
  const token = String(fd.get("token") ?? "");
  const parsed = password.safeParse(fd.get("password"));
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  if (fd.get("password") !== fd.get("confirm")) return { error: "The two passwords don't match." };
  const userId = await consumeAuthToken(token, "RESET_PASSWORD");
  if (!userId) return { error: "This reset link has expired or was already used. Request a new one." };
  await db
    .update(users)
    .set({ passwordHash: await hashPassword(parsed.data), emailVerifiedAt: new Date() })
    .where(eq(users.id, userId));
  await destroyOtherSessions(userId);
  await createSession(userId);
  redirect("/dashboard?ok=Password+updated");
}

export async function resendVerificationAction(): Promise<void> {
  const user = await getCurrentUser();
  if (!user || user.emailVerifiedAt) return;
  if (!(await rateLimit(`verify:${user.id}`, 3, 3600))) return;
  await sendVerificationEmail(user.id, user.email, user.firstName);
}
