import "server-only";
import { and, eq } from "drizzle-orm";
import { notFound, redirect } from "next/navigation";
import { cache } from "react";
import { db } from "@/db";
import { memberships, schools, type Role, type School } from "@/db/schema";
import { getCurrentUser, requireUser, type SafeUser } from "./auth";

/**
 * Every school-scoped URL is built here. To move to subdomains later,
 * change this function and the school resolver in the [school] layout.
 */
export function schoolPath(slug: string, path = "") {
  return `/s/${slug}${path}`;
}

export const getSchoolBySlug = cache(async (slug: string) => {
  const [school] = await db.select().from(schools).where(eq(schools.slug, slug)).limit(1);
  return school ?? null;
});

export const getMembership = cache(async (schoolId: string, userId: string) => {
  const [m] = await db
    .select()
    .from(memberships)
    .where(and(eq(memberships.schoolId, schoolId), eq(memberships.userId, userId)))
    .limit(1);
  return m ?? null;
});

export const STAFF_ROLES: Role[] = ["OWNER", "ADMIN", "INSTRUCTOR"];
export const ADMIN_ROLES: Role[] = ["OWNER", "ADMIN"];

export function isStaffRole(role: Role | null | undefined) {
  return !!role && STAFF_ROLES.includes(role);
}

export function isAdminRole(role: Role | null | undefined) {
  return !!role && ADMIN_ROLES.includes(role);
}

/** Effective role in a school; platform super-admins act as OWNER everywhere. */
export async function effectiveRole(school: School, user: SafeUser | null): Promise<Role | null> {
  if (!user) return null;
  if (user.isSuperAdmin) return "OWNER";
  const m = await getMembership(school.id, user.id);
  return m?.role ?? null;
}

/**
 * Loads a school that the public may see: ACTIVE, or any status for its own staff.
 */
export async function loadVisibleSchool(slug: string) {
  const school = await getSchoolBySlug(slug);
  if (!school) notFound();
  const user = await getCurrentUser();
  const role = await effectiveRole(school, user);
  if (school.status !== "ACTIVE" && !isStaffRole(role)) notFound();
  return { school, user, role };
}

/** Guard for staff-only pages and actions. */
export async function requireSchoolRole(slug: string, allowed: Role[] = STAFF_ROLES) {
  const school = await getSchoolBySlug(slug);
  if (!school) notFound();
  const user = await requireUser(schoolPath(slug, "/admin"));
  const role = await effectiveRole(school, user);
  if (!role || !allowed.includes(role)) redirect(schoolPath(slug));
  return { school, user, role };
}

export const ROLE_LABEL: Record<Role, string> = {
  OWNER: "Owner",
  ADMIN: "Admin",
  INSTRUCTOR: "Instructor",
  STUDENT: "Student",
};
