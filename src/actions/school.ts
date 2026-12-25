"use server";

import { and, eq, ne } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { cleanWhatsapp } from "@/lib/whatsapp";
import { db } from "@/db";
import { memberships, schools, users, type Role } from "@/db/schema";
import type { FormState } from "@/components/form";
import { audit } from "@/lib/audit";
import { displayName, requireSuperAdmin, requireUser } from "@/lib/auth";
import { env } from "@/lib/env";
import { slugify } from "@/lib/format";
import { sendMail } from "@/lib/mail";
import { rateLimit } from "@/lib/ratelimit";
import { deleteObject, saveUpload } from "@/lib/storage";
import { ADMIN_ROLES, requireSchoolRole, schoolPath } from "@/lib/tenancy";

const RESERVED = new Set(["admin", "api", "app", "www", "platform", "learnify", "login", "signup", "dashboard", "s", "new"]);
const hex = z.string().regex(/^#[0-9a-fA-F]{6}$/, "Pick a colour in #RRGGBB form.");

/* ───────── Request a new school (self-serve, approved by super-admin) ───────── */

export async function requestSchoolAction(_: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser("/schools/new");
  if (!env.allowSchoolRequests) return { error: "New school requests are closed right now." };
  if (!user.emailVerifiedAt) return { error: "Confirm your email address first. We sent you a link when you signed up." };
  if (!(await rateLimit(`school-request:${user.id}`, 3, 86400))) return { error: "You've sent several requests today. Try again tomorrow." };

  const parsed = z
    .object({
      name: z.string().trim().min(2, "Enter the school's name.").max(80),
      slug: z.string().trim().toLowerCase().max(40).optional(),
      tagline: z.string().trim().max(140).optional(),
      description: z.string().trim().min(20, "Tell us a little more about what you'll teach (at least 20 characters).").max(1000),
    })
    .safeParse(Object.fromEntries(fd));
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const d = parsed.data;
  const slug = slugify(d.slug || d.name);
  if (slug.length < 3 || RESERVED.has(slug)) return { error: "Choose a different web address (at least 3 letters)." };
  const [taken] = await db.select({ id: schools.id }).from(schools).where(eq(schools.slug, slug)).limit(1);
  if (taken) return { error: `The address /s/${slug} is taken. Try another.` };

  const school = await db.transaction(async (tx) => {
    const [s] = await tx
      .insert(schools)
      .values({ name: d.name, slug, tagline: d.tagline || null, description: d.description, status: "PENDING" })
      .returning();
    await tx.insert(memberships).values({ schoolId: s.id, userId: user.id, role: "OWNER" });
    await audit({ schoolId: s.id, actorId: user.id, action: "school.requested", summary: `requested school ${s.name}` }, tx);
    return s;
  });

  const admins = await db.select().from(users).where(eq(users.isSuperAdmin, true));
  await Promise.all(
    admins.map((a) =>
      sendMail({
        to: a.email,
        subject: `New school request: ${school.name}`,
        lines: [`${displayName(user)} (${user.email}) asked to open “${school.name}”.`, d.description],
        action: { label: "Review requests", url: `${env.appUrl}/platform` },
      }),
    ),
  );
  redirect(`/dashboard?ok=${encodeURIComponent("Request sent. You can set up courses while you wait for approval.")}`);
}

/* ───────── Platform admin: approve / reject / suspend ───────── */

export async function reviewSchoolAction(fd: FormData) {
  const admin = await requireSuperAdmin();
  const id = String(fd.get("schoolId"));
  const decision = String(fd.get("decision")) as "approve" | "reject" | "suspend" | "reinstate";
  const note = String(fd.get("note") ?? "").trim().slice(0, 500) || null;
  const status = { approve: "ACTIVE", reinstate: "ACTIVE", reject: "REJECTED", suspend: "SUSPENDED" }[decision] as
    | "ACTIVE"
    | "REJECTED"
    | "SUSPENDED";
  if (!status) return;
  const [school] = await db
    .update(schools)
    .set({ status, reviewNote: note, reviewedAt: new Date() })
    .where(eq(schools.id, id))
    .returning();
  if (!school) return;
  await audit({ schoolId: id, actorId: admin.id, action: `school.${decision}`, summary: `${decision}d school ${school.name}${note ? ` (${note})` : ""}` });

  const owners = await db
    .select({ email: users.email, firstName: users.firstName })
    .from(memberships)
    .innerJoin(users, eq(users.id, memberships.userId))
    .where(and(eq(memberships.schoolId, id), eq(memberships.role, "OWNER")));
  const message = {
    approve: `Good news: ${school.name} has been approved and is now live.`,
    reinstate: `${school.name} has been reinstated and is live again.`,
    reject: `Your request to open ${school.name} wasn't approved.`,
    suspend: `${school.name} has been suspended and is hidden from students for now.`,
  }[decision];
  await Promise.all(
    owners.map((o) =>
      sendMail({
        to: o.email,
        subject: message,
        lines: [`Hi ${o.firstName},`, message, ...(note ? [`Note from the platform team: ${note}`] : [])],
        action: { label: "Open your school", url: `${env.appUrl}${schoolPath(school.slug, "/admin")}` },
      }),
    ),
  );
  revalidatePath("/platform");
}

/* ───────── School settings & branding ───────── */

export async function updateSchoolAction(_: FormState, fd: FormData): Promise<FormState> {
  const slug = String(fd.get("school"));
  const { school, user } = await requireSchoolRole(slug, ADMIN_ROLES);
  const parsed = z
    .object({
      name: z.string().trim().min(2).max(80),
      tagline: z.string().trim().max(140).optional(),
      description: z.string().trim().max(2000).optional(),
      contactInfo: z.string().trim().max(500).optional(),
      whatsapp: z.string().trim().max(30).optional(),
      accentColor: hex,
    })
    .safeParse(Object.fromEntries(fd));
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const whatsapp = parsed.data.whatsapp ? cleanWhatsapp(parsed.data.whatsapp) : null;
  if (parsed.data.whatsapp && !whatsapp) return { error: "Enter the WhatsApp number with its country code, e.g. 234 803 123 4567." };
  let logoKey = school.logoKey;
  try {
    const up = await saveUpload(fd.get("logo") as File | null, `public/${school.id}/logo`, { maxMb: 2, images: true });
    if (up) {
      await deleteObject(school.logoKey);
      logoKey = up.key;
    }
  } catch (e) {
    return { error: (e as Error).message };
  }
  if (fd.get("removeLogo") === "on") {
    await deleteObject(school.logoKey);
    logoKey = null;
  }
  await db
    .update(schools)
    .set({
      ...parsed.data,
      tagline: parsed.data.tagline || null,
      description: parsed.data.description || null,
      contactInfo: parsed.data.contactInfo || null,
      whatsapp,
      logoKey,
    })
    .where(eq(schools.id, school.id));
  await audit({ schoolId: school.id, actorId: user.id, action: "school.updated", summary: "updated school settings" });
  revalidatePath(schoolPath(slug), "layout");
  return { ok: "Settings saved." };
}

/* ───────── Team ───────── */

export async function addTeamMemberAction(_: FormState, fd: FormData): Promise<FormState> {
  const slug = String(fd.get("school"));
  const { school, user, role: myRole } = await requireSchoolRole(slug, ADMIN_ROLES);
  const email = String(fd.get("email") ?? "").trim().toLowerCase();
  const role = String(fd.get("role")) as Role;
  if (!["ADMIN", "INSTRUCTOR"].includes(role)) return { error: "Choose a role." };
  const [target] = await db.select().from(users).where(eq(users.email, email)).limit(1);
  if (!target)
    return { error: "No account uses that email yet. Ask them to create a free account first, then add them here." };
  await db
    .insert(memberships)
    .values({ schoolId: school.id, userId: target.id, role })
    .onConflictDoUpdate({ target: [memberships.schoolId, memberships.userId], set: { role } });
  await audit({ schoolId: school.id, actorId: user.id, action: "team.added", summary: `made ${displayName(target)} ${role.toLowerCase()}` });
  await sendMail({
    to: target.email,
    subject: `You've been added to ${school.name}`,
    lines: [`Hi ${target.firstName},`, `You're now ${role === "ADMIN" ? "an admin" : "an instructor"} at ${school.name}.`],
    action: { label: "Open the school", url: `${env.appUrl}${schoolPath(slug, "/admin")}` },
  });
  void myRole;
  revalidatePath(schoolPath(slug, "/admin/team"));
  return { ok: `${displayName(target)} added as ${role === "ADMIN" ? "an admin" : "an instructor"}.` };
}

export async function removeTeamMemberAction(fd: FormData) {
  const slug = String(fd.get("school"));
  const { school, user } = await requireSchoolRole(slug, ADMIN_ROLES);
  const memberId = String(fd.get("membershipId"));
  // Owners can't be removed here, and you can't remove yourself.
  await db
    .update(memberships)
    .set({ role: "STUDENT" })
    .where(and(eq(memberships.id, memberId), eq(memberships.schoolId, school.id), ne(memberships.role, "OWNER"), ne(memberships.userId, user.id)));
  await audit({ schoolId: school.id, actorId: user.id, action: "team.removed", summary: "removed a team member's staff role" });
  revalidatePath(schoolPath(slug, "/admin/team"));
}
