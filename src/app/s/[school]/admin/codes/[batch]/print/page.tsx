import { PrintButton } from "@/components/print-button";
import { env } from "@/lib/env";
import { fmtDate } from "@/lib/format";
import { schoolPath } from "@/lib/tenancy";
import { loadBatch } from "../data";

export const metadata = { title: "Print code slips" };

export default async function PrintSlips({ params }: { params: Promise<{ school: string; batch: string }> }) {
  const { school: slug, batch } = await params;
  const { b, course, bundle, codes, school } = await loadBatch(slug, batch);
  const unused = codes.filter((c) => c.status === "ACTIVE" && c.usesCount < b.usesPerCode);
  return (
    <div className="mx-auto max-w-[900px] p-6">
      <div className="no-print mb-5 flex items-center justify-between gap-3">
        <p className="text-sm text-muted">{unused.length} unused codes. Cut along the dashed lines.</p>
        <PrintButton />
      </div>
      <div className="grid grid-cols-2 gap-0">
        {unused.map((c) => (
          <div key={c.id} className="break-inside-avoid border border-dashed border-[#B9B6AC] p-5">
            <p className="font-display text-sm font-semibold">{school.name}</p>
            <p className="mt-1 text-xs text-muted">{bundle ? bundle.title : course?.title} · {b.accessDays} days of access</p>
            <p className="my-3 font-display text-2xl font-bold tracking-[0.1em]">{c.code}</p>
            <p className="text-xs text-muted">Redeem at {env.appUrl}{schoolPath(slug, "/redeem")}{b.redeemBy ? ` before ${fmtDate(b.redeemBy)}` : ""}</p>
          </div>
        ))}
      </div>
    </div>
  );
}
