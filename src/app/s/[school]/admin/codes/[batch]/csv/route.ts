import { displayName } from "@/lib/auth";
import { loadBatch } from "../data";

const cell = (v: unknown) => {
  const s = String(v ?? "");
  // Quote, and stop spreadsheet formula injection.
  return `"${(/^[=+\-@]/.test(s) ? `'${s}` : s).replace(/"/g, '""')}"`;
};

export async function GET(_: Request, { params }: { params: Promise<{ school: string; batch: string }> }) {
  const { school, batch } = await params;
  const { b, course, bundle, codes, reds, ens } = await loadBatch(school, batch);
  const rows = [["code", "status", "uses", "unlocks", "redeemed_by", "email", "redeemed_at", "access_ends"]];
  for (const c of codes) {
    const who = reds.filter((r) => r.r.codeId === c.id);
    if (who.length === 0) rows.push([c.code, c.status === "VOID" ? "void" : "unused", String(c.usesCount), bundle?.title ?? course?.title ?? "", "", "", "", ""]);
    for (const r of who) {
      const e = ens.find((x) => x.userId === r.u.id && x.lastCodeId === c.id);
      rows.push([c.code, c.status.toLowerCase(), String(c.usesCount), bundle?.title ?? course?.title ?? "", displayName(r.u), r.u.email, r.r.redeemedAt.toISOString(), e?.expiresAt.toISOString() ?? ""]);
    }
  }
  const csv = rows.map((r) => r.map(cell).join(",")).join("\r\n");
  const name = `codes-${b.label.replace(/[^\w]+/g, "-").toLowerCase()}.csv`;
  return new Response("\uFEFF" + csv, { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${name}"` } });
}
