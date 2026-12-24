import Link from "next/link";
import { asc, eq } from "drizzle-orm";
import { redeemAction } from "@/actions/account";
import { resendVerificationAction } from "@/actions/auth";
import { db } from "@/db";
import { memberships, schools } from "@/db/schema";
import { ActionForm, SubmitButton } from "@/components/form";
import { Alert, Badge, Card, LinkButton, SchoolMark, inputCls } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { fileUrl } from "@/lib/storage";
import { ROLE_LABEL, isStaffRole, schoolPath } from "@/lib/tenancy";

export const metadata = { title: "My schools" };

const STATUS: Record<string, { label: string; tone: "green" | "amber" | "red" | "grey" }> = {
  ACTIVE: { label: "Live", tone: "green" },
  PENDING: { label: "Waiting for approval", tone: "amber" },
  REJECTED: { label: "Not approved", tone: "red" },
  SUSPENDED: { label: "Suspended", tone: "grey" },
};

export default async function Dashboard({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string }> }) {
  const user = await requireUser("/dashboard");
  const { ok, error } = await searchParams;
  const rows = await db
    .select({ m: memberships, s: schools })
    .from(memberships)
    .innerJoin(schools, eq(schools.id, memberships.schoolId))
    .where(eq(memberships.userId, user.id))
    .orderBy(asc(schools.name));

  return (
    <main className="mx-auto flex max-w-[1000px] flex-col gap-6 px-6 py-10">
      {ok && <Alert tone="ok">{ok}</Alert>}
      {error && <Alert tone="error">{error}</Alert>}
      {!user.emailVerifiedAt && (
        <Alert tone="warn">
          <form action={resendVerificationAction} className="flex flex-wrap items-center justify-between gap-3">
            <span>Please confirm your email address ({user.email}). Check your inbox for our link.</span>
            <button className="font-semibold underline">Send the link again</button>
          </form>
        </Alert>
      )}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-[30px] font-semibold">Hi {user.firstName}</h1>
          <p className="mt-1 text-[15px] text-muted">Your schools, and any you teach in or run.</p>
        </div>
        <ActionForm action={redeemAction} className="flex flex-col gap-2">
          <div className="flex flex-wrap gap-2">
            <label htmlFor="code" className="sr-only">Access code</label>
            <input id="code" name="code" placeholder="Enter access code" required className={`${inputCls} !w-[220px] font-display tracking-wide`} />
            <SubmitButton variant="dark">Redeem</SubmitButton>
          </div>
        </ActionForm>
      </div>

      {rows.length === 0 ? (
        <Card className="p-8 text-center">
          <p className="font-display text-lg font-semibold">You haven&apos;t joined a school yet</p>
          <p className="mt-2 text-sm text-muted">Redeem an access code above, or start your own school.</p>
          <LinkButton href="/schools/new" variant="outline" className="mt-5">Start a school</LinkButton>
        </Card>
      ) : (
        <div className="grid grid-cols-[repeat(auto-fill,minmax(300px,1fr))] gap-5">
          {rows.map(({ m, s }) => {
            const staff = isStaffRole(m.role);
            const st = STATUS[s.status];
            return (
              <Card key={m.id} className="flex flex-col gap-4 p-5" style={{ ["--accent" as string]: s.accentColor }}>
                <div className="flex items-center gap-3">
                  <SchoolMark name={s.name} logoUrl={fileUrl(s.logoKey)} size={40} />
                  <div className="min-w-0 grow">
                    <p className="truncate font-display text-lg font-semibold">{s.name}</p>
                    <p className="text-[13px] text-muted">{ROLE_LABEL[m.role]}</p>
                  </div>
                  {s.status !== "ACTIVE" && <Badge tone={st.tone}>{st.label}</Badge>}
                </div>
                {s.status === "REJECTED" && s.reviewNote && <p className="text-sm text-muted">Note: {s.reviewNote}</p>}
                <div className="mt-auto flex flex-wrap gap-2">
                  {s.status === "ACTIVE" && (
                    <LinkButton href={schoolPath(s.slug, "/learn")} variant={staff ? "outline" : "primary"} size="sm">
                      {staff ? "Student view" : "Go to my courses"}
                    </LinkButton>
                  )}
                  {staff && <LinkButton href={schoolPath(s.slug, "/admin")} size="sm">Manage school</LinkButton>}
                </div>
              </Card>
            );
          })}
        </div>
      )}
      <p className="text-sm text-muted">
        Want to teach? <Link href="/schools/new" className="font-semibold text-brand">Request a school</Link>. The platform team reviews new schools before they go live.
      </p>
    </main>
  );
}
