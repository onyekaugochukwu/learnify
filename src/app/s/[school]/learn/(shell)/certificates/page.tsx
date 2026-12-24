import { and, desc, eq, isNull } from "drizzle-orm";
import { db } from "@/db";
import { certificates } from "@/db/schema";
import { Card, Empty, LinkButton } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { fmtDate } from "@/lib/format";
import { loadVisibleSchool } from "@/lib/tenancy";

export const metadata = { title: "Certificates" };

export default async function CertsPage({ params }: { params: Promise<{ school: string }> }) {
  const { school: slug } = await params;
  const user = await requireUser();
  const { school } = await loadVisibleSchool(slug);
  const certs = await db
    .select()
    .from(certificates)
    .where(and(eq(certificates.userId, user.id), eq(certificates.schoolId, school.id), isNull(certificates.revokedAt)))
    .orderBy(desc(certificates.issuedAt));
  return (
    <>
      <h1 className="text-[30px] font-semibold">Certificates</h1>
      {certs.length === 0 ? (
        <Empty title="No certificates yet">Finish every lesson in a course to earn its certificate.</Empty>
      ) : (
        <div className="grid grid-cols-[repeat(auto-fill,minmax(300px,1fr))] gap-5">
          {certs.map((c) => (
            <Card key={c.id} className="flex flex-col gap-3 p-5">
              <p className="text-xs font-semibold tracking-[0.18em] text-muted uppercase">Certificate of completion</p>
              <h2 className="text-lg font-semibold">{c.courseTitle}</h2>
              <p className="text-sm text-muted">Issued {fmtDate(c.issuedAt)} · {c.code}</p>
              <div className="mt-auto flex gap-2">
                <LinkButton href={`/certificates/${c.code}/pdf`} size="sm">Download PDF</LinkButton>
                <LinkButton href={`/certificates/${c.code}`} variant="outline" size="sm">Share link</LinkButton>
              </div>
            </Card>
          ))}
        </div>
      )}
    </>
  );
}
