import Link from "next/link";
import { closeRenewalAction, sendRenewalCodeAction } from "@/actions/renewals";
import { SubmitButton } from "@/components/form";
import { Alert, Badge, Card, Empty, PageTitle, cx, inputCls } from "@/components/ui";
import { displayName } from "@/lib/auth";
import { fmtDate, relative } from "@/lib/format";
import { renewalList } from "@/lib/renewals";
import { ADMIN_ROLES, requireSchoolRole, schoolPath } from "@/lib/tenancy";

export const metadata = { title: "Renewal requests" };

export default async function RenewalsPage({ params, searchParams }: { params: Promise<{ school: string }>; searchParams: Promise<{ tab?: string; ok?: string; name?: string; error?: string }> }) {
  const { school: slug } = await params;
  const sp = await searchParams;
  const { school } = await requireSchoolRole(slug, ADMIN_ROLES);
  const tab = sp.tab === "closed" ? "CLOSED" : "OPEN";
  const list = await renewalList(school.id, tab);
  const p = (x = "") => schoolPath(slug, `/admin${x}`);
  return (
    <>
      <PageTitle title="Renewal requests" subtitle="Learners who asked to renew or extend their access. Once they’ve paid, send a code in one step." />
      {sp.ok === "sent" && <Alert tone="ok">Code sent to {sp.name ?? "the learner"}. Redeeming it adds the days on top of any time they have left.</Alert>}
      {sp.ok === "done" && <Alert tone="ok">Marked as done.</Alert>}
      {sp.ok === "dismissed" && <Alert tone="ok">Request dismissed.</Alert>}
      {sp.error === "handled" && <Alert tone="warn">Someone else has already handled that request.</Alert>}
      {!school.contactInfo && !school.whatsapp && (
        <Alert tone="info">
          Tip: add your price and how to pay, and a WhatsApp number, in <Link href={p("/settings")} className="font-semibold underline">School settings</Link>. Learners see them when they renew.
        </Alert>
      )}
      <div role="tablist" className="flex gap-1 border-b border-line">
        {(["OPEN", "CLOSED"] as const).map((t) => (
          <Link key={t} role="tab" aria-selected={tab === t} href={`${p("/renewals")}${t === "CLOSED" ? "?tab=closed" : ""}`} className={cx("px-3.5 py-2.5 text-sm", tab === t ? "border-b-2 border-brand font-semibold" : "text-muted")}>
            {t === "OPEN" ? "Waiting" : "Handled"}
          </Link>
        ))}
      </div>
      {list.length === 0 ? (
        <Empty title={tab === "OPEN" ? "No requests waiting" : "Nothing handled yet"} />
      ) : (
        <div className="flex flex-col gap-3" data-testid="renewal-list">
          {list.map(({ r, learner, course, expiresAt, handledBy }) => {
            const ends = expiresAt ? new Date(expiresAt) : null;
            const ended = ends && ends < new Date();
            return (
              <Card key={r.id} className="flex flex-col gap-3 p-5" data-testid="renewal">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-semibold">{displayName(learner)} <span className="font-normal text-muted">· {course.title}</span></p>
                    <p className="text-[13px] text-muted">
                      <a href={`mailto:${learner.email}`} className="hover:underline">{learner.email}</a> · asked {relative(r.askedAt)}
                      {ends && <> · access {ended ? "ended" : "ends"} {fmtDate(ends)}</>}
                    </p>
                  </div>
                  {tab === "OPEN" ? (ended ? <Badge tone="grey">Access ended</Badge> : <Badge tone="amber">Renewing early</Badge>) : <Badge tone={r.status === "DONE" ? "green" : "grey"}>{r.status === "DONE" ? (r.codeId ? "Code sent" : "Done") : "Dismissed"}</Badge>}
                </div>
                {r.message && <p className="rounded-lg bg-paper px-3 py-2 text-[15px]">“{r.message}”</p>}
                {tab === "OPEN" ? (
                  <div className="flex flex-wrap items-end gap-3">
                    <form action={sendRenewalCodeAction} className="flex flex-wrap items-end gap-2">
                      <input type="hidden" name="school" value={slug} />
                      <input type="hidden" name="id" value={r.id} />
                      <label className="flex flex-col gap-1 text-xs font-semibold text-muted">
                        Days
                        <input type="number" name="days" min={1} max={3650} defaultValue={30} className={`${inputCls} !w-24 !py-1.5`} />
                      </label>
                      <SubmitButton size="sm" data-testid="renewal-send">Payment received: send code</SubmitButton>
                    </form>
                    <form action={closeRenewalAction} className="flex gap-2">
                      <input type="hidden" name="school" value={slug} />
                      <input type="hidden" name="id" value={r.id} />
                      <SubmitButton size="sm" variant="ghost" name="as" value="done">Handled another way</SubmitButton>
                      <SubmitButton size="sm" variant="ghost" name="as" value="dismiss">Dismiss</SubmitButton>
                    </form>
                  </div>
                ) : (
                  <p className="text-[13px] text-muted">{r.status === "DONE" ? (r.codeId ? "Code sent" : "Marked as done") : "Dismissed"} by {handledBy ?? "someone"} {r.handledAt ? relative(r.handledAt) : ""}.</p>
                )}
              </Card>
            );
          })}
        </div>
      )}
    </>
  );
}
