import Link from "next/link";
import { asc, count, desc, eq, ilike, or } from "drizzle-orm";
import { reviewSchoolAction } from "@/actions/school";
import { db } from "@/db";
import { courses, memberships, schools, users } from "@/db/schema";
import { ConfirmButton, SubmitButton } from "@/components/form";
import { Badge, Card, Empty, SchoolMark, btn, cx, inputCls } from "@/components/ui";
import { displayName, requireSuperAdmin } from "@/lib/auth";
import { fmtDate, relative } from "@/lib/format";
import { fileUrl } from "@/lib/storage";
import { schoolPath } from "@/lib/tenancy";

export const metadata = { title: "Platform admin" };

const TABS = [
  ["PENDING", "Pending"],
  ["ACTIVE", "Active"],
  ["SUSPENDED", "Suspended"],
  ["REJECTED", "Rejected"],
] as const;

export default async function PlatformPage({ searchParams }: { searchParams: Promise<{ tab?: string; q?: string }> }) {
  await requireSuperAdmin();
  const sp = await searchParams;
  const tab = (TABS.find(([t]) => t === sp.tab)?.[0] ?? (sp.tab === "users" ? "users" : "PENDING")) as (typeof TABS)[number][0] | "users";
  const counts = await db.select({ status: schools.status, n: count() }).from(schools).groupBy(schools.status);
  const n = (s: string) => Number(counts.find((c) => c.status === s)?.n ?? 0);

  return (
    <main className="mx-auto flex max-w-[1180px] flex-col gap-6 px-6 py-8">
      <div>
        <h1 className="text-[28px] font-semibold">Platform admin</h1>
        <p className="mt-1.5 text-[15px] text-muted">New schools stay hidden until you approve them.</p>
      </div>
      <div role="tablist" className="flex flex-wrap gap-1 border-b border-line">
        {TABS.map(([t, label]) => (
          <Link key={t} role="tab" aria-selected={tab === t} href={`/platform?tab=${t}`} className={cx("px-3.5 py-2.5 text-sm", tab === t ? "border-b-2 border-brand font-semibold" : "text-muted")}>
            {label} ({n(t)})
          </Link>
        ))}
        <Link role="tab" aria-selected={tab === "users"} href="/platform?tab=users" className={cx("px-3.5 py-2.5 text-sm", tab === "users" ? "border-b-2 border-brand font-semibold" : "text-muted")}>Users</Link>
      </div>
      {tab === "users" ? <Users q={sp.q} /> : <SchoolList status={tab} />}
    </main>
  );
}

async function SchoolList({ status }: { status: "PENDING" | "ACTIVE" | "SUSPENDED" | "REJECTED" }) {
  const list = await db.select().from(schools).where(eq(schools.status, status)).orderBy(status === "PENDING" ? asc(schools.createdAt) : asc(schools.name));
  if (list.length === 0) return <Empty title={status === "PENDING" ? "No requests waiting" : "No schools here"} />;
  const owners = await db
    .select({ schoolId: memberships.schoolId, u: users })
    .from(memberships)
    .innerJoin(users, eq(users.id, memberships.userId))
    .where(eq(memberships.role, "OWNER"));
  const courseCounts = await db.select({ schoolId: courses.schoolId, n: count() }).from(courses).groupBy(courses.schoolId);
  const studentCounts = await db.select({ schoolId: memberships.schoolId, n: count() }).from(memberships).where(eq(memberships.role, "STUDENT")).groupBy(memberships.schoolId);

  return (
    <div className="grid grid-cols-[repeat(auto-fit,minmax(420px,1fr))] gap-5">
      {list.map((s) => {
        const owner = owners.find((o) => o.schoolId === s.id)?.u;
        return (
          <Card key={s.id} className="flex flex-col gap-3.5 p-5" style={{ ["--accent" as string]: s.accentColor }}>
            <div className="flex items-center gap-3.5">
              <SchoolMark name={s.name} logoUrl={fileUrl(s.logoKey)} size={44} />
              <div className="min-w-0 grow">
                <h2 className="text-lg font-semibold">{s.name}</h2>
                <p className="font-display text-[13px] text-muted">/s/{s.slug}</p>
              </div>
              <span className="text-xs text-muted">{status === "PENDING" ? `Submitted ${relative(s.createdAt)}` : `Since ${fmtDate(s.createdAt)}`}</span>
            </div>
            {s.description && <p className="text-sm leading-relaxed text-body">{s.description}</p>}
            <div className="flex flex-wrap gap-x-5 gap-y-1 text-[13px] text-[#4A4D55]">
              {owner && <span>Owner: <strong className="text-ink">{displayName(owner)}</strong> · {owner.email}{owner.emailVerifiedAt ? " · email verified ✓" : " · email not verified"}</span>}
              {status !== "PENDING" && <span>{Number(courseCounts.find((c) => c.schoolId === s.id)?.n ?? 0)} courses · {Number(studentCounts.find((c) => c.schoolId === s.id)?.n ?? 0)} students</span>}
            </div>
            {s.reviewNote && status !== "PENDING" && <p className="text-[13px] text-muted">Note: {s.reviewNote}</p>}
            <form action={reviewSchoolAction} className="flex flex-col gap-2.5">
              <input type="hidden" name="schoolId" value={s.id} />
              <div className="flex flex-col gap-1.5">
                <label htmlFor={`n-${s.id}`} className="text-[13px] font-semibold">Note to the owner (optional, sent by email)</label>
                <input id={`n-${s.id}`} name="note" className={inputCls} />
              </div>
              <div className="flex flex-wrap justify-end gap-2">
                <Link href={schoolPath(s.slug)} className={btn("ghost", "sm")}>Open</Link>
                {status === "PENDING" && (
                  <>
                    <SubmitButton variant="danger" name="decision" value="reject" size="sm">Reject</SubmitButton>
                    <SubmitButton name="decision" value="approve" size="sm">Approve school</SubmitButton>
                  </>
                )}
                {status === "ACTIVE" && <ConfirmButton message={`Suspend ${s.name}? Students lose access until you reinstate it.`}>Suspend</ConfirmButton>}
                {(status === "SUSPENDED" || status === "REJECTED") && <SubmitButton name="decision" value={status === "REJECTED" ? "approve" : "reinstate"} size="sm">{status === "REJECTED" ? "Approve" : "Reinstate"}</SubmitButton>}
              </div>
              {status === "ACTIVE" && <input type="hidden" name="decision" value="suspend" />}
            </form>
          </Card>
        );
      })}
    </div>
  );
}

async function Users({ q }: { q?: string }) {
  const list = await db
    .select()
    .from(users)
    .where(q ? or(ilike(users.email, `%${q}%`), ilike(users.firstName, `%${q}%`), ilike(users.lastName, `%${q}%`)) : undefined)
    .orderBy(desc(users.createdAt))
    .limit(200);
  return (
    <>
      <form className="flex gap-2">
        <input type="hidden" name="tab" value="users" />
        <label htmlFor="uq" className="sr-only">Search users</label>
        <input id="uq" name="q" defaultValue={q} placeholder="Search name or email" className={`${inputCls} !w-[280px]`} />
        <button className={btn("dark")}>Search</button>
      </form>
      <Card className="px-5">
        {list.map((u) => (
          <div key={u.id} className="flex flex-wrap items-center justify-between gap-3 border-b border-line-soft py-3 text-sm last:border-0">
            <span><strong>{displayName(u)}</strong> · {u.email}</span>
            <span className="flex items-center gap-2 text-muted">
              {u.isSuperAdmin && <Badge tone="green">Platform admin</Badge>}
              {!u.emailVerifiedAt && <Badge tone="amber">Unverified</Badge>}
              joined {fmtDate(u.createdAt)}
            </span>
          </div>
        ))}
      </Card>
    </>
  );
}
