import Link from "next/link";
import { asc, desc, eq, sql } from "drizzle-orm";
import { createBatchAction } from "@/actions/access";
import { db } from "@/db";
import { accessCodes, bundles, codeBatches, courses } from "@/db/schema";
import { ActionForm, SubmitButton } from "@/components/form";
import { Card, Empty, Field, PageTitle, Select } from "@/components/ui";
import { fmtDate } from "@/lib/format";
import { ADMIN_ROLES, requireSchoolRole, schoolPath } from "@/lib/tenancy";

export const metadata = { title: "Access codes" };

export default async function CodesPage({ params }: { params: Promise<{ school: string }> }) {
  const { school: slug } = await params;
  const { school } = await requireSchoolRole(slug, ADMIN_ROLES);
  const cs = await db.select().from(courses).where(eq(courses.schoolId, school.id)).orderBy(asc(courses.title));
  const bs = await db.select().from(bundles).where(eq(bundles.schoolId, school.id)).orderBy(asc(bundles.title));
  const batches = await db
    .select({
      b: codeBatches,
      course: courses.title,
      bundle: bundles.title,
      total: sql<number>`count(${accessCodes.id})`,
      used: sql<number>`coalesce(sum(${accessCodes.usesCount}), 0)`,
    })
    .from(codeBatches)
    .leftJoin(courses, eq(courses.id, codeBatches.courseId))
    .leftJoin(bundles, eq(bundles.id, codeBatches.bundleId))
    .leftJoin(accessCodes, eq(accessCodes.batchId, codeBatches.id))
    .where(eq(codeBatches.schoolId, school.id))
    .groupBy(codeBatches.id, courses.title, bundles.title)
    .orderBy(desc(codeBatches.createdAt));

  const targets = [
    ...bs.map((b) => ({ value: `bundle:${b.id}`, label: `Bundle · ${b.title}` })),
    ...cs.map((c) => ({ value: `course:${c.id}`, label: `${c.title}${c.status === "DRAFT" ? " (draft)" : ""}` })),
  ];

  return (
    <>
      <PageTitle title="Access codes" subtitle="Hand codes to students once they've paid you. Each code gives access counted from the moment it's redeemed." />
      <Card className="p-5">
        <h2 className="mb-3.5 text-[17px] font-semibold">New batch</h2>
        {targets.length === 0 ? (
          <p className="text-sm text-muted">Create a course first, then come back to make codes for it.</p>
        ) : (
          <ActionForm action={createBatchAction} className="flex flex-col gap-4">
            <input type="hidden" name="school" value={slug} />
            <div className="grid grid-cols-[repeat(auto-fit,minmax(170px,1fr))] items-end gap-3.5">
              <Field label="Label" name="label" placeholder="January cohort" required />
              <Select label="Unlocks" name="target" options={targets} />
              <Field label="How many codes" name="quantity" type="number" min={1} max={1000} defaultValue={10} required />
              <Field label="Uses per code" name="usesPerCode" type="number" min={1} defaultValue={1} required />
              <Field label="Access days" name="accessDays" type="number" min={1} defaultValue={30} required />
              <Field label="Redeem by (optional)" name="redeemBy" type="date" />
            </div>
            <div><SubmitButton pendingText="Generating…">Generate codes</SubmitButton></div>
          </ActionForm>
        )}
      </Card>

      <section className="flex flex-col gap-3">
        <h2 className="text-lg font-semibold">Batches</h2>
        {batches.length === 0 ? (
          <Empty title="No codes yet">Generate your first batch above.</Empty>
        ) : (
          <div className="overflow-x-auto rounded-xl border border-line bg-white">
            <table className="w-full min-w-[720px] text-sm">
              <thead className="bg-[#FAF9F6] text-left text-xs font-semibold tracking-wide text-muted uppercase">
                <tr>
                  <th scope="col" className="px-4 py-3">Batch</th>
                  <th scope="col" className="px-4 py-3">Unlocks</th>
                  <th scope="col" className="px-4 py-3">Codes</th>
                  <th scope="col" className="px-4 py-3">Redemptions</th>
                  <th scope="col" className="px-4 py-3">Created</th>
                </tr>
              </thead>
              <tbody>
                {batches.map(({ b, course, bundle, total, used }) => (
                  <tr key={b.id} className="border-t border-line-soft">
                    <th scope="row" className="px-4 py-3 text-left font-semibold">
                      <Link href={schoolPath(slug, `/admin/codes/${b.id}`)} className="text-[var(--accent)] hover:underline">{b.label}</Link>
                    </th>
                    <td className="px-4 py-3">{bundle ? `Bundle · ${bundle}` : course}</td>
                    <td className="px-4 py-3">{Number(total)} · {b.accessDays} days{b.usesPerCode > 1 ? ` · ${b.usesPerCode} uses each` : ""}</td>
                    <td className="px-4 py-3">{Number(used)}</td>
                    <td className="px-4 py-3 text-muted">{fmtDate(b.createdAt)}{b.redeemBy ? ` · redeem by ${fmtDate(b.redeemBy)}` : ""}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  );
}
