import Link from "next/link";
import { signOutAction } from "@/actions/auth";
import type { SafeUser } from "@/lib/auth";
import type { Role, School } from "@/db/schema";
import { fileUrl } from "@/lib/storage";
import { isStaffRole, schoolPath } from "@/lib/tenancy";
import { SchoolMark, btn } from "./ui";

export function SchoolHeader({ school, user, role }: { school: School; user: SafeUser | null; role: Role | null }) {
  const p = (x = "") => schoolPath(school.slug, x);
  return (
    <header className="border-b border-line bg-white">
      <div className="mx-auto flex max-w-[1180px] flex-wrap items-center gap-x-6 gap-y-3 px-6 py-4">
        <Link href={p()} className="flex grow items-center gap-2.5 text-ink">
          <SchoolMark name={school.name} logoUrl={fileUrl(school.logoKey)} />
          <span className="font-display text-lg font-semibold">{school.name}</span>
        </Link>
        <nav className="flex flex-wrap gap-5 text-sm font-medium">
          <Link href={p("#courses")} className="hover:text-[var(--accent)]">Courses</Link>
          <Link href={p("#how")} className="hover:text-[var(--accent)]">How access works</Link>
          <Link href="/certificates" className="hover:text-[var(--accent)]">Verify a certificate</Link>
        </nav>
        <div className="flex flex-wrap gap-2">
          {user ? (
            <>
              {isStaffRole(role) && <Link href={p("/admin")} className={btn("outline", "sm")}>Manage</Link>}
              <Link href={p("/learn")} className={btn("outline", "sm")}>My courses</Link>
              <form action={signOutAction}><button className={btn("ghost", "sm")}>Sign out</button></form>
            </>
          ) : (
            <>
              <Link href={`/login?next=${encodeURIComponent(p("/learn"))}`} className={btn("outline", "sm")}>Sign in</Link>
              <Link href={p("/redeem")} className={btn("primary", "sm")}>Redeem a code</Link>
            </>
          )}
        </div>
      </div>
    </header>
  );
}
