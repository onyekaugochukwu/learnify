import Link from "next/link";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { certificates, schools } from "@/db/schema";
import { CopyLink } from "@/components/copy-link";
import { Alert, Card, btn, inputCls } from "@/components/ui";
import { env } from "@/lib/env";
import { fmtDate } from "@/lib/format";
import { schoolPath } from "@/lib/tenancy";

export const metadata = { title: "Certificate verification" };

export default async function CertificatePage({ params }: { params: Promise<{ code: string }> }) {
  const code = decodeURIComponent((await params).code).toUpperCase();
  const [row] = await db
    .select({ c: certificates, s: schools })
    .from(certificates)
    .innerJoin(schools, eq(schools.id, certificates.schoolId))
    .where(eq(certificates.code, code))
    .limit(1);

  const lookup = (
    <form action="/certificates" className="flex flex-wrap gap-2">
      <label htmlFor="cid" className="sr-only">Certificate ID</label>
      <input id="cid" name="id" placeholder="Certificate ID" className={`${inputCls} !w-[200px] font-display`} />
      <button className={btn("dark")}>Check</button>
    </form>
  );

  if (!row)
    return (
      <main className="mx-auto flex max-w-[1180px] flex-col gap-6 px-6 py-10">
        <Alert tone="error">We couldn&apos;t find a certificate with the ID {code}. Check the ID and try again.</Alert>
        {lookup}
      </main>
    );
  const { c, s } = row;
  const revoked = !!c.revokedAt;
  return (
    <main className="mx-auto flex max-w-[1180px] flex-col gap-6 px-6 py-9" style={{ ["--accent" as string]: s.accentColor }}>
      <div className="flex justify-end">{lookup}</div>
      {revoked ? (
        <Alert tone="error"><strong>Revoked.</strong> {s.name} revoked this certificate on {fmtDate(c.revokedAt)}.</Alert>
      ) : (
        <Alert tone="ok"><strong>Verified.</strong> This certificate was issued by {s.name} on Learnify.</Alert>
      )}
      <div className="flex flex-wrap items-start gap-7">
        <div className="aspect-[1.414/1] min-w-0 flex-[3_1_560px] rounded-md border border-line bg-[#FFFDF8] p-[18px]">
          <div className="flex h-full flex-col items-center justify-center gap-2.5 border-2 border-[var(--accent)] px-12 py-10 text-center outline outline-1 outline-offset-4 outline-[var(--accent)]">
            <p className="text-xs tracking-[0.24em] text-muted uppercase">Certificate of Completion</p>
            <p className="mt-2.5 text-sm text-muted">This certifies that</p>
            <p className="font-serif text-[clamp(28px,4vw,44px)] leading-tight font-semibold">{c.learnerName}</p>
            <p className="text-sm text-muted">has completed</p>
            <p className="font-display text-2xl font-semibold">{c.courseTitle}</p>
            <p className="text-sm text-muted">offered by {c.schoolName}</p>
            <div className="mt-6 flex flex-wrap justify-center gap-14 text-[13px]">
              <div className="flex min-w-[150px] flex-col gap-1"><span className="border-t border-ink pt-1.5 font-semibold">{c.instructorName ?? c.schoolName}</span><span className="text-muted">{c.instructorName ? "Instructor" : "Issued by"}</span></div>
              <div className="flex min-w-[150px] flex-col gap-1"><span className="border-t border-ink pt-1.5 font-semibold">{fmtDate(c.issuedAt, "long")}</span><span className="text-muted">Date issued</span></div>
            </div>
            <p className="mt-3.5 font-display text-xs tracking-[0.06em] text-muted">ID {c.code}</p>
          </div>
        </div>
        <Card className="flex min-w-0 flex-[1_1_280px] flex-col gap-3.5 p-6">
          <h1 className="text-xl font-semibold">Certificate details</h1>
          {[
            ["Learner", c.learnerName],
            ["Course", c.courseTitle],
            ["Issued", fmtDate(c.issuedAt)],
          ].map(([k, v]) => (
            <div key={k} className="flex justify-between gap-3 border-b border-line-soft pb-3 text-sm"><span className="text-muted">{k}</span><span className="text-right font-semibold">{v}</span></div>
          ))}
          <div className="flex justify-between gap-3 text-sm"><span className="text-muted">School</span><Link href={schoolPath(s.slug)} className="font-semibold text-[var(--accent)]">{s.name}</Link></div>
          {!revoked && <a href={`/certificates/${c.code}/pdf`} className={btn("primary")}>Download PDF</a>}
          <CopyLink url={`${env.appUrl}/certificates/${c.code}`} />
        </Card>
      </div>
    </main>
  );
}
