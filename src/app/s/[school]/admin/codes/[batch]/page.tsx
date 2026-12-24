import Link from "next/link";
import { deleteBatchAction, extendEnrollmentAction, revokeEnrollmentAction, restoreEnrollmentAction, setCodeStatusAction } from "@/actions/access";
import { ConfirmButton, LinkLikeSubmit } from "@/components/form";
import { Badge, LinkButton, PageTitle, btn } from "@/components/ui";
import { displayName } from "@/lib/auth";
import { fmtDate } from "@/lib/format";
import { accessState, daysLeft } from "@/lib/learning";
import { schoolPath } from "@/lib/tenancy";
import { loadBatch } from "./data";

export const metadata = { title: "Code batch" };

export default async function BatchPage({ params }: { params: Promise<{ school: string; batch: string }> }) {
  const { school: slug, batch: batchId } = await params;
  const { b, course, bundle, codes, reds, ens } = await loadBatch(slug, batchId);
  const used = codes.reduce((n, c) => n + c.usesCount, 0);
  const base = schoolPath(slug, `/admin/codes/${b.id}`);
  const expiredBatch = b.redeemBy && b.redeemBy < new Date();

  return (
    <>
      <PageTitle
        crumbs={<><Link href={schoolPath(slug, "/admin/codes")} className="text-[var(--accent)]">Access codes</Link> / Batch</>}
        title={b.label}
        subtitle={`${bundle ? `Bundle · ${bundle.title}` : course?.title} · ${codes.length} codes · ${used} redeemed · ${b.accessDays} days of access${b.redeemBy ? ` · redeem by ${fmtDate(b.redeemBy)}` : ""}`}
        actions={
          <>
            <a href={`${base}/csv`} className={btn("outline")}>Export CSV</a>
            <LinkButton href={`${base}/print`} variant="outline" target="_blank">Print code slips</LinkButton>
          </>
        }
      />
      <div className="overflow-x-auto">
        <table className="w-full min-w-[780px] border-separate border-spacing-0 overflow-clip rounded-xl border border-line bg-white text-sm">
          <thead>
            <tr className="text-left text-xs font-semibold tracking-wide text-muted uppercase">
              <th scope="col" className="w-[20%] border-b border-line-soft bg-[#FAF9F6] px-3.5 py-3">Code</th>
              <th scope="col" className="w-[13%] border-b border-line-soft bg-[#FAF9F6] px-3.5 py-3">Status</th>
              <th scope="col" className="w-[25%] border-b border-line-soft bg-[#FAF9F6] px-3.5 py-3">Redeemed by</th>
              <th scope="col" className="w-[18%] border-b border-line-soft bg-[#FAF9F6] px-3.5 py-3">Access ends</th>
              <th scope="col" className="w-[24%] border-b border-line-soft bg-[#FAF9F6] px-3.5 py-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody>
            {codes.map((c) => {
              const who = reds.filter((r) => r.r.codeId === c.id);
              const latest = who[0];
              const e = latest ? ens.find((x) => x.userId === latest.u.id && x.lastCodeId === c.id) : undefined;
              const st = e ? accessState(e) : null;
              const dl = e ? daysLeft(e.expiresAt) : 0;
              let badge: React.ReactNode;
              if (c.status === "VOID") badge = <Badge tone="red">Void</Badge>;
              else if (!latest) badge = expiredBatch ? <Badge tone="grey">Expired unused</Badge> : <Badge tone="grey">Unused</Badge>;
              else if (st === "revoked") badge = <Badge tone="red">Revoked</Badge>;
              else if (st === "expired") badge = <Badge tone="grey">Access ended</Badge>;
              else if (st === "active" && dl <= 5) badge = <Badge tone="amber">Ends soon</Badge>;
              else badge = <Badge tone="green">Active</Badge>;
              const hidden = (
                <>
                  <input type="hidden" name="school" value={slug} />
                  {e && <input type="hidden" name="enrollmentId" value={e.id} />}
                </>
              );
              return (
                <tr key={c.id}>
                  <th scope="row" className="border-b border-line-soft px-3.5 py-3 text-left font-display font-semibold tracking-wider">{c.code}</th>
                  <td className="border-b border-line-soft px-3.5 py-3">{badge}</td>
                  <td className="border-b border-line-soft px-3.5 py-3">
                    {who.length === 0 ? <span className="text-muted">—</span> : who.map((r) => <div key={r.r.id}>{displayName(r.u)} <span className="text-xs text-muted">{r.u.email}</span></div>)}
                    {c.usesCount > 1 && <span className="text-xs text-muted">{c.usesCount} uses</span>}
                  </td>
                  <td className="border-b border-line-soft px-3.5 py-3">
                    {e ? (st === "active" ? `${fmtDate(e.expiresAt)} · ${dl} days` : st === "revoked" ? <span className="text-muted">Revoked</span> : <span className="text-muted">Ended {fmtDate(e.expiresAt)}</span>) : <span className="text-muted">{c.status === "VOID" ? "—" : "Starts on redeem"}</span>}
                  </td>
                  <td className="border-b border-line-soft px-3.5 py-3 text-right whitespace-nowrap">
                    <div className="inline-flex flex-wrap justify-end gap-x-3 gap-y-1">
                      {e && (
                        <form action={extendEnrollmentAction}>{hidden}<input type="hidden" name="days" value={b.accessDays} /><LinkLikeSubmit>{st === "active" ? "Extend" : `Extend ${b.accessDays} days`}</LinkLikeSubmit></form>
                      )}
                      {e && st !== "revoked" && (
                        <form action={revokeEnrollmentAction}>{hidden}<ConfirmButton variant="ghost" className="!p-0 !text-danger !font-normal hover:!bg-transparent" message={`Revoke ${displayName(latest!.u)}'s access? They keep their progress.`}>Revoke</ConfirmButton></form>
                      )}
                      {e && st === "revoked" && (
                        <form action={restoreEnrollmentAction}>{hidden}<LinkLikeSubmit>Restore</LinkLikeSubmit></form>
                      )}
                      {c.usesCount < b.usesPerCode && (
                        <form action={setCodeStatusAction}>
                          <input type="hidden" name="school" value={slug} />
                          <input type="hidden" name="codeId" value={c.id} />
                          <input type="hidden" name="status" value={c.status === "VOID" ? "ACTIVE" : "VOID"} />
                          <LinkLikeSubmit danger={c.status !== "VOID"}>{c.status === "VOID" ? "Restore code" : "Void"}</LinkLikeSubmit>
                        </form>
                      )}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <form action={deleteBatchAction} className="flex justify-end">
        <input type="hidden" name="school" value={slug} />
        <input type="hidden" name="batchId" value={b.id} />
        <ConfirmButton message="Void every unused code in this batch? Students who already redeemed keep their access.">Void all unused codes</ConfirmButton>
      </form>
    </>
  );
}
