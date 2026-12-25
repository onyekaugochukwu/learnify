import Link from "next/link";
import { asc, eq } from "drizzle-orm";
import { db } from "@/db";
import { memberships, schools } from "@/db/schema";
import { NavLink } from "@/components/nav-link";
import { SchoolSwitcher } from "@/components/school-switcher";
import { SideNav } from "@/components/side-nav";
import { SchoolMark } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { fileUrl } from "@/lib/storage";
import { isStaffRole, loadVisibleSchool, schoolPath } from "@/lib/tenancy";

export default async function LearnShell({ children, params }: { children: React.ReactNode; params: Promise<{ school: string }> }) {
  const { school: slug } = await params;
  const user = await requireUser(schoolPath(slug, "/learn"));
  const { school, role } = await loadVisibleSchool(slug);
  const mine = await db
    .select({ slug: schools.slug, name: schools.name })
    .from(memberships)
    .innerJoin(schools, eq(schools.id, memberships.schoolId))
    .where(eq(memberships.userId, user.id))
    .orderBy(asc(schools.name));
  const p = (x = "") => schoolPath(slug, x);
  return (
    <div className="flex min-h-screen flex-col md:flex-row">
      <SideNav
        dark
        label="Student menu"
        testId="learner-nav"
        brand={
          <Link href={p()} className="flex min-w-0 items-center gap-2.5 md:px-2">
            <SchoolMark name={school.name} logoUrl={fileUrl(school.logoKey)} size={32} />
            <span className="truncate font-display font-semibold">{school.name}</span>
          </Link>
        }
        footer={
          <>
            {isStaffRole(role) && <NavLink dark href={p("/admin")}>Manage school</NavLink>}
            <NavLink dark href="/dashboard">All my schools</NavLink>
            <NavLink dark href="/account">Account</NavLink>
          </>
        }
      >
        <SchoolSwitcher current={slug} schools={mine} />
        <NavLink dark exact href={p("/learn")}>My courses</NavLink>
        <NavLink dark href={p("/learn/live")}>Live classes</NavLink>
        <NavLink dark href={p("/learn/results")}>Assignments &amp; grades</NavLink>
        <NavLink dark href={p("/learn/certificates")}>Certificates</NavLink>
        <NavLink dark href={p("/redeem")}>Redeem a code</NavLink>
      </SideNav>
      <main className="min-w-0 flex-[999_1_560px] px-4 py-5 sm:p-8">
        <div className="mx-auto flex max-w-[1000px] flex-col gap-7">{children}</div>
      </main>
    </div>
  );
}
