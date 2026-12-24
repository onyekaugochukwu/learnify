import Link from "next/link";
import { NavLink } from "@/components/nav-link";
import { SchoolMark } from "@/components/ui";
import { fileUrl } from "@/lib/storage";
import { ROLE_LABEL, isAdminRole, requireSchoolRole, schoolPath } from "@/lib/tenancy";

export default async function AdminLayout({ children, params }: { children: React.ReactNode; params: Promise<{ school: string }> }) {
  const { school: slug } = await params;
  const { school, role } = await requireSchoolRole(slug);
  const p = (x = "") => schoolPath(slug, `/admin${x}`);
  const admin = isAdminRole(role);
  return (
    <div className="flex min-h-screen flex-wrap">
      <nav aria-label="School admin" className="no-print flex max-w-[240px] min-w-[200px] flex-[1_1_220px] flex-col gap-1 border-r border-line bg-white px-3.5 py-6">
        <Link href={schoolPath(slug)} className="flex items-center gap-2.5 px-2">
          <SchoolMark name={school.name} logoUrl={fileUrl(school.logoKey)} size={32} />
          <span className="font-display leading-tight font-semibold">{school.name}</span>
        </Link>
        <p className="mx-2 mt-1 mb-4 text-xs text-muted">{ROLE_LABEL[role]}</p>
        <NavLink exact href={p()}>Overview</NavLink>
        <NavLink href={p("/courses")}>Courses</NavLink>
        <NavLink href={p("/reports")}>Reports</NavLink>
        {admin && <NavLink href={p("/bundles")}>Bundles</NavLink>}
        {admin && <NavLink href={p("/codes")}>Access codes</NavLink>}
        {admin && <NavLink href={p("/students")}>Students</NavLink>}
        <NavLink href={p("/grading")}>Grading</NavLink>
        <NavLink href={p("/review")}>AI review</NavLink>
        {admin && <NavLink href={p("/certificates")}>Certificates</NavLink>}
        {admin && <NavLink href={p("/team")}>Team</NavLink>}
        {admin && <NavLink href={p("/ai")}>AI settings</NavLink>}
        {admin && <NavLink href={p("/settings")}>School settings</NavLink>}
        {admin && <NavLink href={p("/activity")}>Activity log</NavLink>}
        <div className="mt-auto flex flex-col gap-1 pt-6">
          <NavLink exact href={schoolPath(slug)}>View school site</NavLink>
          <NavLink href="/dashboard">All my schools</NavLink>
        </div>
      </nav>
      <main className="min-w-0 flex-[999_1_560px] px-8 py-7">
        <div className="mx-auto flex max-w-[1040px] flex-col gap-6">{children}</div>
      </main>
    </div>
  );
}
