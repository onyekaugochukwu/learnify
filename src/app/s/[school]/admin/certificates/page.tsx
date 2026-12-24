import Link from "next/link";
import { desc, eq } from "drizzle-orm";
import { revokeCertificateAction } from "@/actions/grading";
import { db } from "@/db";
import { certificates } from "@/db/schema";
import { ConfirmButton, LinkLikeSubmit } from "@/components/form";
import { Badge, Empty, PageTitle } from "@/components/ui";
import { fmtDate } from "@/lib/format";
import { ADMIN_ROLES, requireSchoolRole } from "@/lib/tenancy";

export const metadata = { title: "Certificates" };

export default async function CertAdmin({ params }: { params: Promise<{ school: string }> }) {
  const { school: slug } = await params;
  const { school } = await requireSchoolRole(slug, ADMIN_ROLES);
  const rows = await db.select().from(certificates).where(eq(certificates.schoolId, school.id)).orderBy(desc(certificates.issuedAt)).limit(500);
  return (
    <>
      <PageTitle title="Certificates" subtitle="Issued automatically when a student completes every lesson of a course with certificates turned on." />
      {rows.length === 0 ? (
        <Empty title="No certificates issued yet" />
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[720px] border-separate border-spacing-0 overflow-clip rounded-xl border border-line bg-white text-sm">
            <thead>
              <tr className="text-left text-xs font-semibold tracking-wide text-muted uppercase">
                {["Learner", "Course", "Issued", "ID", ""].map((h, i) => <th key={i} scope="col" className="border-b border-line-soft bg-[#FAF9F6] px-3.5 py-3">{h || <span className="sr-only">Actions</span>}</th>)}
              </tr>
            </thead>
            <tbody>
              {rows.map((c) => (
                <tr key={c.id}>
                  <th scope="row" className="border-b border-line-soft px-3.5 py-3 text-left font-semibold">{c.learnerName}</th>
                  <td className="border-b border-line-soft px-3.5 py-3">{c.courseTitle}</td>
                  <td className="border-b border-line-soft px-3.5 py-3">{fmtDate(c.issuedAt)} {c.revokedAt && <Badge tone="red">Revoked</Badge>}</td>
                  <td className="border-b border-line-soft px-3.5 py-3"><Link href={`/certificates/${c.code}`} className="font-display text-[var(--accent)]">{c.code}</Link></td>
                  <td className="border-b border-line-soft px-3.5 py-3 text-right">
                    <form action={revokeCertificateAction}>
                      <input type="hidden" name="school" value={slug} />
                      <input type="hidden" name="certificateId" value={c.id} />
                      {c.revokedAt ? (
                        <><input type="hidden" name="restore" value="1" /><LinkLikeSubmit>Restore</LinkLikeSubmit></>
                      ) : (
                        <ConfirmButton variant="ghost" className="!p-0 !font-normal !text-danger hover:!bg-transparent" message={`Revoke ${c.learnerName}'s certificate? The verification page will show it as revoked.`}>Revoke</ConfirmButton>
                      )}
                    </form>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
