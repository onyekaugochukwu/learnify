import Link from "next/link";
import { SideNav } from "@/components/side-nav";
import { openRenewalCount } from "@/lib/renewals";
import { NavLink } from "@/components/nav-link";
import { SchoolMark } from "@/components/ui";
import { fileUrl } from "@/lib/storage";
import { ROLE_LABEL, isAdminRole, requireSchoolRole, schoolPath } from "@/lib/tenancy";

export default async function AdminLayout({ children, params }: { children: React.ReactNode; params: Promise<{ school: string }> }) {
  const { school: slug } = await params;
  const { school, role } = await requireSchoolRole(slug);
  const p = (x = "") => schoolPath(slug, `/admin${x}`);
  const admin = isAdminRole(role);
  const renewals = admin ? await openRenewalCount(school.id) : 0;
  return (
    <div className="flex min-h-screen flex-col md:flex-row">
      <SideNav
        label="School admin"
        testId="admin-nav"
        role={ROLE_LABEL[role]}
        brand={
          <Link href={schoolPath(slug)} className="flex min-w-0 items-center gap-2.5 md:px-2">
            <SchoolMark name={school.name} logoUrl={fileUrl(school.logoKey)} size={32} />
            <span className="truncate font-display leading-tight font-semibold">{school.name}</span>
          </Link>
        }
        footer={
          <>
            <NavLink exact href={schoolPath(slug)}>View school site</NavLink>
            <NavLink href="/dashboard">All my schools</NavLink>
          </>
        }
      >
        <NavLink exact href={p()}>Overview</NavLink>
        <NavLink href={p("/courses")}>Courses</NavLink>
        <NavLink href={p("/reports")}>Reports</NavLink>
        {admin && <NavLink href={p("/bundles")}>Bundles</NavLink>}
        {admin && <NavLink href={p("/codes")}>Access codes</NavLink>}
        {admin && (
          <NavLink href={p("/renewals")}>
            <span className="flex w-full items-center justify-between gap-2">
              Renewal requests
              {renewals > 0 && <span className="rounded-full bg-[var(--accent)] px-2 py-0.5 text-xs font-semibold text-white" aria-label={`${renewals} waiting`}>{renewals}</span>}
            </span>
          </NavLink>
        )}
        {admin && <NavLink href={p("/students")}>Students</NavLink>}
        <NavLink href={p("/grading")}>Grading</NavLink>
        <NavLink href={p("/review")}>AI review</NavLink>
        {admin && <NavLink href={p("/certificates")}>Certificates</NavLink>}
        {admin && <NavLink href={p("/team")}>Team</NavLink>}
        {admin && <NavLink href={p("/ai")}>AI settings</NavLink>}
        {admin && <NavLink href={p("/settings")}>School settings</NavLink>}
        {admin && <NavLink href={p("/activity")}>Activity log</NavLink>}
      </SideNav>
      <main className="min-w-0 flex-[999_1_560px] px-4 py-5 sm:px-8 sm:py-7">
        <div className="mx-auto flex max-w-[1040px] flex-col gap-6">{children}</div>
      </main>
    </div>
  );
}
