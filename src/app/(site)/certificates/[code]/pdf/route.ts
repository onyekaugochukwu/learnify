import { eq } from "drizzle-orm";
import { db } from "@/db";
import { certificates, schools, users } from "@/db/schema";
import { renderCertificatePdf } from "@/lib/certificate-pdf";

/** Certificates are public documents: anyone with the ID can download and verify them. */
export async function GET(_: Request, { params }: { params: Promise<{ code: string }> }) {
  const code = decodeURIComponent((await params).code).toUpperCase();
  const [row] = await db
    .select({ c: certificates, s: schools })
    .from(certificates)
    .innerJoin(schools, eq(schools.id, certificates.schoolId))
    .where(eq(certificates.code, code))
    .limit(1);
  if (!row || row.c.revokedAt) return new Response("Not found", { status: 404 });
  const signatureKey = row.c.instructorId
    ? ((await db.select({ k: users.signatureKey }).from(users).where(eq(users.id, row.c.instructorId)))[0]?.k ?? null)
    : null;
  const bytes = await renderCertificatePdf({ ...row.c, accentColor: row.s.accentColor, signatureKey });
  const file = `certificate-${row.c.courseTitle.replace(/[^\w]+/g, "-").toLowerCase()}.pdf`;
  return new Response(Buffer.from(bytes), {
    headers: { "Content-Type": "application/pdf", "Content-Disposition": `inline; filename="${file}"`, "Cache-Control": "private, max-age=60" },
  });
}
