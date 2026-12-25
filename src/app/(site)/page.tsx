import Link from "next/link";
import { asc, eq } from "drizzle-orm";
import { db } from "@/db";
import { schools } from "@/db/schema";
import { Card, LinkButton, SchoolMark } from "@/components/ui";
import { fileUrl } from "@/lib/storage";
import { schoolPath } from "@/lib/tenancy";

export const dynamic = "force-dynamic";

export default async function Home({ searchParams }: { searchParams: Promise<{ deleted?: string }> }) {
  const { deleted } = await searchParams;
  const list = await db.select().from(schools).where(eq(schools.status, "ACTIVE")).orderBy(asc(schools.name));
  return (
    <main>
      {deleted === "1" && (
        <p role="status" className="mx-auto mt-6 max-w-[1180px] rounded-xl border border-[#BFDDD5] bg-brand-soft px-4 py-3 text-sm text-[#0B5A4D]" data-testid="account-deleted">
          Your account and its data have been deleted. Thanks for learning with us.
        </p>
      )}
      <section className="mx-auto flex max-w-[1180px] flex-wrap items-center gap-12 px-6 pt-16 pb-12">
        <div className="min-w-0 flex-[1_1_520px]">
          <p className="mb-3 text-[13px] font-semibold tracking-[0.08em] text-brand uppercase">Online schools</p>
          <h1 className="text-[52px] leading-[1.05] font-semibold tracking-tight">Teach and learn, one school at a time.</h1>
          <p className="mt-4 max-w-[540px] text-lg leading-relaxed text-[#4A4D55]">
            Schools publish self-paced courses with quizzes, assignments, live classes and certificates. Students join with an
            access code from the school.
          </p>
          <div className="mt-7 flex flex-wrap gap-3">
            <LinkButton href="/schools/new" size="lg">
              Start a school
            </LinkButton>
            <LinkButton href="/dashboard" variant="outline" size="lg">
              I have an access code
            </LinkButton>
          </div>
        </div>
        <Card className="min-w-0 flex-[1_1_340px] p-7">
          <h2 className="text-xl font-semibold">How access works</h2>
          <ol className="mt-4 flex flex-col gap-4 text-[15px] leading-relaxed">
            <li><strong>1. Arrange access with the school.</strong> Learnify never takes payments.</li>
            <li><strong>2. Get an access code</strong> like LRN-8F3K-Q2ZP.</li>
            <li><strong>3. Redeem it</strong> to unlock your course or bundle for 30 days, starting the moment you redeem.</li>
          </ol>
        </Card>
      </section>
      <section className="mx-auto max-w-[1180px] px-6 pb-16">
        <h2 className="mb-5 text-[26px] font-semibold">Schools</h2>
        {list.length === 0 ? (
          <p className="text-muted">No schools are live yet.</p>
        ) : (
          <div className="grid grid-cols-[repeat(auto-fill,minmax(300px,1fr))] gap-5">
            {list.map((s) => (
              <Link key={s.id} href={schoolPath(s.slug)} className="group" style={{ ["--accent" as string]: s.accentColor }}>
                <Card className="flex h-full items-start gap-4 p-5 transition group-hover:border-[var(--accent)]">
                  <SchoolMark name={s.name} logoUrl={fileUrl(s.logoKey)} size={44} />
                  <div className="min-w-0">
                    <p className="font-display text-lg font-semibold">{s.name}</p>
                    {s.tagline && <p className="mt-1 text-sm text-muted">{s.tagline}</p>}
                  </div>
                </Card>
              </Link>
            ))}
          </div>
        )}
      </section>
    </main>
  );
}
