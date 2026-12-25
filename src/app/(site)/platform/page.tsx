import Link from "next/link";
import { asc, count, desc, eq, ilike, or } from "drizzle-orm";
import { reviewSchoolAction } from "@/actions/school";
import { db } from "@/db";
import { courses, memberships, schools, users } from "@/db/schema";
import { ConfirmButton, SubmitButton } from "@/components/form";
import { Alert, Badge, Card, Empty, SchoolMark, btn, cx, inputCls } from "@/components/ui";
import { displayName, requireSuperAdmin } from "@/lib/auth";
import { fmtDate, relative } from "@/lib/format";
import { fileUrl } from "@/lib/storage";
import { schoolPath } from "@/lib/tenancy";
import { ReportChart } from "@/components/reports/chart";
import { FilterBar } from "@/components/reports/filter-bar";
import { RANGES, parseFilters, periodLabel } from "@/lib/reports/filters";
import { platformReport } from "@/lib/reports/platform";
import { backupIsStale, backupStatus } from "@/lib/system-status";
import { alertsConfigured } from "@/lib/alerts";
import { testAlertAction } from "@/actions/system";

export const metadata = { title: "Platform admin" };

const TABS = [
  ["PENDING", "Pending"],
  ["ACTIVE", "Active"],
  ["SUSPENDED", "Suspended"],
  ["REJECTED", "Rejected"],
] as const;

export default async function PlatformPage({ searchParams }: { searchParams: Promise<{ tab?: string; q?: string; range?: string; from?: string; to?: string; alert?: string; webhook?: string; email?: string }> }) {
  await requireSuperAdmin();
  const sp = await searchParams;
  const tab = (TABS.find(([t]) => t === sp.tab)?.[0] ?? (sp.tab === "users" || sp.tab === "insights" || sp.tab === "system" ? sp.tab : "PENDING")) as (typeof TABS)[number][0] | "users" | "insights" | "system";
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
        <Link role="tab" aria-selected={tab === "insights"} href="/platform?tab=insights" className={cx("px-3.5 py-2.5 text-sm", tab === "insights" ? "border-b-2 border-brand font-semibold" : "text-muted")}>Insights</Link>
        <Link role="tab" aria-selected={tab === "system"} href="/platform?tab=system" className={cx("px-3.5 py-2.5 text-sm", tab === "system" ? "border-b-2 border-brand font-semibold" : "text-muted")}>System</Link>
        <Link role="tab" aria-selected={tab === "users"} href="/platform?tab=users" className={cx("px-3.5 py-2.5 text-sm", tab === "users" ? "border-b-2 border-brand font-semibold" : "text-muted")}>Users</Link>
      </div>
      {tab === "users" ? <Users q={sp.q} /> : tab === "insights" ? <PlatformInsights sp={sp} /> : tab === "system" ? <SystemStatus sp={sp} /> : <SchoolList status={tab} />}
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

async function PlatformInsights({ sp }: { sp: Record<string, string | undefined> }) {
  const f = parseFilters({ range: "30d", ...sp });
  const { totals: t, series, schools: list } = await platformReport(f);
  const data = series.map((p) => ({ ...p, label: periodLabel(p.bucket, f.bucket) }));
  const per = f.bucket === "day" ? "day" : f.bucket === "week" ? "week" : "month";
  const th = "border-b border-line-soft bg-[#FAF9F6] px-3 py-2.5 text-left text-xs font-semibold tracking-[0.04em] text-muted uppercase";
  const td = "border-b border-line-soft px-3 py-2.5";
  const num = `${td} text-right tabular-nums`;
  return (
    <div className="flex flex-col gap-5" data-testid="platform-insights">
      <div>
        <FilterBar ranges={RANGES} range={f.range} from={f.from.toISOString().slice(0, 10)} to={f.to.toISOString().slice(0, 10)} courses={[]} course="" batches={[]} batch="" extra={{ tab: "insights" }} />
      </div>
      <div className="grid grid-cols-[repeat(auto-fit,minmax(170px,1fr))] gap-3">
        {[
          [t.active_schools, "Active schools", t.pending_schools ? `${t.pending_schools} waiting for approval` : "None waiting"],
          [t.learners_with_access, "Learners with access now", "Across all schools"],
          [t.redemptions, "Codes redeemed", "In this period"],
          [t.active_learners, "Active learners", "Opened a lesson in this period"],
          [t.lessons, "Lessons completed", "In this period"],
          [t.new_accounts, "New accounts", "In this period"],
          [t.ai_tokens.toLocaleString("en-GB"), "AI tokens used", "Schools pay their own providers"],
        ].map(([v, l, n]) => (
          <Card key={String(l)} className="p-4" data-testid="platform-tile">
            <p className="font-display text-[26px] leading-tight font-semibold tabular-nums">{typeof v === "number" ? v.toLocaleString("en-GB") : v}</p>
            <p className="text-sm font-semibold">{l}</p>
            <p className="text-xs text-muted">{n}</p>
          </Card>
        ))}
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <ReportChart title="Codes redeemed" description={`All schools, per ${per}`} data={data} series={[{ key: "redemptions", label: "Codes redeemed" }]} />
        <ReportChart title="Active learners" description={`All schools, per ${per}`} data={data} series={[{ key: "active", label: "Active learners" }]} kind="line" />
      </div>
      <Card className="overflow-x-auto">
        <table className="w-full min-w-[820px] border-collapse text-sm" data-testid="platform-schools">
          <thead>
            <tr>
              <th scope="col" className={th}>School</th>
              <th scope="col" className={`${th} text-right`}>Courses</th>
              <th scope="col" className={`${th} text-right`}>With access</th>
              <th scope="col" className={`${th} text-right`}>Redeemed</th>
              <th scope="col" className={`${th} text-right`}>Active</th>
              <th scope="col" className={`${th} text-right`}>Certificates</th>
              <th scope="col" className={`${th} text-right`}>AI tokens</th>
              <th scope="col" className={th}>Last learner visit</th>
            </tr>
          </thead>
          <tbody>
            {list.map((s) => (
              <tr key={s.id}>
                <th scope="row" className={`${td} text-left font-normal`}>
                  <Link href={schoolPath(s.slug)} className="font-semibold hover:underline">{s.name}</Link>
                  <span className="block text-xs text-muted">/s/{s.slug} · since {fmtDate(s.createdAt)}{s.status === "SUSPENDED" ? " · suspended" : ""}</span>
                </th>
                <td className={num}>{s.courses}</td>
                <td className={num}>{s.withAccess}</td>
                <td className={num}>{s.redemptions}</td>
                <td className={num}>{s.active}</td>
                <td className={num}>{s.certificates}</td>
                <td className={num}>{s.aiTokens.toLocaleString("en-GB")}</td>
                <td className={td}>{s.lastLearner ? relative(s.lastLearner) : "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
    </div>
  );
}

async function SystemStatus({ sp }: { sp: Record<string, string | undefined> }) {
  const { backup, verify } = await backupStatus();
  const smtp = !!(process.env.SMTP_URL || process.env.SMTP_HOST);
  const row = (label: string, ok: boolean | null, text: React.ReactNode, testId?: string) => (
    <div className="flex flex-wrap items-start gap-x-4 gap-y-1 border-b border-line-soft py-3.5 last:border-0" data-testid={testId}>
      <span className="w-48 shrink-0 font-semibold">{label}</span>
      <span className="flex min-w-0 grow items-start gap-2 text-[15px]">
        <span aria-hidden="true" className={cx("mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full", ok === null ? "bg-[#B9B6AC]" : ok ? "bg-[#2F7A4F]" : "bg-danger")} />
        <span>{text}</span>
      </span>
    </div>
  );
  const when = (at: string) => `${relative(new Date(at))} (${fmtDate(new Date(at))})`;
  return (
    <div className="flex flex-col gap-5" data-testid="system">
      {sp.alert === "sent" && <Alert tone="ok">Test alert sent{sp.webhook === "1" ? " to the webhook" : ""}{sp.webhook === "1" && sp.email === "1" ? " and" : ""}{sp.email === "1" ? " by email" : ""}. Check it arrived.</Alert>}
      {sp.alert === "failed" && <Alert tone="error">The test alert couldn’t be delivered. Check ALERT_WEBHOOK_URL / ALERT_EMAIL and the email settings, and the app log.</Alert>}
      {sp.alert === "none" && <Alert tone="warn">No alert channel is set. Add ALERT_WEBHOOK_URL and/or ALERT_EMAIL to .env and restart.</Alert>}
      <Card className="px-5 py-1">
        {row(
          "Last backup",
          backup ? backup.ok && !backupIsStale(backup) : false,
          backup ? <>{backup.ok ? "Saved" : "Failed"} {when(backup.at)}: {backup.detail}{backup.ok && backupIsStale(backup) && <strong className="block text-danger">Over 36 hours old: is the backup service running?</strong>}</> : "No backup found yet. Start it with: docker compose up -d backup",
          "system-backup",
        )}
        {row("Last restore test", verify ? verify.ok : null, verify ? <>{verify.ok ? "Passed" : "Failed"} {when(verify.at)}: {verify.detail}</> : "Runs every Sunday after the backup. To run one now: docker compose exec backup sh /ops/backup.sh verify")}
        {row(
          "Error alerts",
          alertsConfigured(),
          alertsConfigured() ? <>Going to {[process.env.ALERT_WEBHOOK_URL && "a webhook", process.env.ALERT_EMAIL && process.env.ALERT_EMAIL].filter(Boolean).join(" and ")}</> : "Not set: errors only go to the app log. Set ALERT_WEBHOOK_URL and/or ALERT_EMAIL.",
        )}
        {row("Email", smtp, smtp ? "SMTP is set up" : "No SMTP settings: emails are only written to the app log")}
      </Card>
      <form action={testAlertAction}>
        <SubmitButton variant="outline">Send a test alert</SubmitButton>
      </form>
      <p className="text-[13px] text-muted">The staging checklist (docs/STAGING-CHECKLIST.md) walks through every check worth doing before real schools join.</p>
    </div>
  );
}
