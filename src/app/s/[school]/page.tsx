import Link from "next/link";
import { and, asc, count, eq, inArray } from "drizzle-orm";
import { db } from "@/db";
import { bundleCourses, bundles, courses, lessons, modules, users } from "@/db/schema";
import { SchoolHeader } from "@/components/school-header";
import { Card, LinkButton, inputCls, btn } from "@/components/ui";
import { displayName } from "@/lib/auth";
import { renderMarkdown } from "@/lib/markdown";
import { loadVisibleSchool, schoolPath } from "@/lib/tenancy";
import { fileUrl } from "@/lib/storage";

export async function generateMetadata({ params }: { params: Promise<{ school: string }> }) {
  const { school } = await loadVisibleSchool((await params).school);
  return { title: school.name, description: school.tagline ?? undefined };
}

function Cover({ color, coverKey, label }: { color: string; coverKey: string | null; label: string }) {
  return (
    <div className="relative h-[150px] overflow-hidden" style={{ background: color }}>
      {coverKey ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={fileUrl(coverKey)!} alt="" className="absolute inset-0 h-full w-full object-cover" />
      ) : (
        <svg width="100%" height="150" viewBox="0 0 300 150" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
          <circle cx="250" cy="20" r="80" fill="#fff" fillOpacity="0.12" />
          <circle cx="40" cy="150" r="60" fill="#fff" fillOpacity="0.1" />
        </svg>
      )}
      <span className="absolute bottom-3.5 left-4 rounded-full bg-black/30 px-2.5 py-1 font-display text-[13px] font-semibold text-white">{label}</span>
    </div>
  );
}

export default async function Catalog({ params, searchParams }: { params: Promise<{ school: string }>; searchParams: Promise<{ show?: string }> }) {
  const { school: slug } = await params;
  const { show } = await searchParams;
  const { school, user, role } = await loadVisibleSchool(slug);
  const p = (x = "") => schoolPath(slug, x);

  const cs = await db
    .select({ c: courses, instructor: users })
    .from(courses)
    .leftJoin(users, eq(users.id, courses.instructorId))
    .where(and(eq(courses.schoolId, school.id), eq(courses.status, "PUBLISHED")))
    .orderBy(asc(courses.title));
  const ids = cs.map((x) => x.c.id);
  const counts = ids.length
    ? await db
        .select({ courseId: modules.courseId, mods: count(modules.id) })
        .from(modules)
        .where(inArray(modules.courseId, ids))
        .groupBy(modules.courseId)
    : [];
  const lcounts = ids.length
    ? await db
        .select({ courseId: modules.courseId, n: count(lessons.id) })
        .from(lessons)
        .innerJoin(modules, eq(modules.id, lessons.moduleId))
        .where(inArray(modules.courseId, ids))
        .groupBy(modules.courseId)
    : [];
  const bs = await db.select().from(bundles).where(and(eq(bundles.schoolId, school.id), eq(bundles.published, true))).orderBy(asc(bundles.title));
  const bc = bs.length ? await db.select().from(bundleCourses).where(inArray(bundleCourses.bundleId, bs.map((b) => b.id))) : [];

  const items = [
    ...(show === "bundles"
      ? []
      : cs.map(({ c, instructor }) => {
          const m = Number(counts.find((x) => x.courseId === c.id)?.mods ?? 0);
          const l = Number(lcounts.find((x) => x.courseId === c.id)?.n ?? 0);
          return {
            key: c.id,
            href: p(`/courses/${c.slug}`),
            title: c.title,
            meta: [instructor && displayName(instructor), `${m} module${m === 1 ? "" : "s"}`, `${l} lesson${l === 1 ? "" : "s"}`].filter(Boolean).join(" · "),
            kind: "Course",
            color: c.coverColor,
            coverKey: c.coverKey,
          };
        })),
    ...(show === "courses"
      ? []
      : bs.map((b) => {
          const n = bc.filter((x) => x.bundleId === b.id).length;
          return { key: b.id, href: p(`/redeem?bundle=${b.id}`), title: b.title, meta: `${n} course${n === 1 ? "" : "s"}${b.description ? ` · ${b.description}` : ""}`, kind: "Bundle", color: b.coverColor, coverKey: null };
        })),
  ];

  const tab = (v: string | undefined, label: string) => (
    <Link href={v ? `${p()}?show=${v}#courses` : `${p()}#courses`} className={`rounded-full border px-3.5 py-2 text-sm ${show === v ? "border-ink bg-ink text-white" : "border-[#D4D1C7] bg-white"}`}>
      {label}
    </Link>
  );

  return (
    <>
      <SchoolHeader school={school} user={user} role={role} />
      <section className="mx-auto flex max-w-[1180px] flex-wrap items-center gap-12 px-6 pt-16 pb-12">
        <div className="min-w-0 flex-[1_1_520px]">
          <p className="mb-3 text-[13px] font-semibold tracking-[0.08em] text-[var(--accent)] uppercase">Online school</p>
          <h1 className="text-[48px] leading-[1.05] font-semibold tracking-tight">{school.tagline || school.name}</h1>
          {school.description && <div className="prose-lesson mt-4 max-w-[540px] text-lg" dangerouslySetInnerHTML={{ __html: renderMarkdown(school.description) }} />}
          <form action={p("/redeem")} className="mt-7 flex max-w-[520px] flex-wrap gap-2">
            <label htmlFor="hero-code" className="w-full text-sm font-semibold">Got an access code from us?</label>
            <input id="hero-code" name="code" placeholder="LRN-XXXX-XXXX" className={`${inputCls} min-w-0 flex-[1_1_240px] font-display tracking-wider`} />
            <button className={btn("dark", "lg")}>Redeem</button>
          </form>
        </div>
        <Card className="flex min-w-0 flex-[1_1_340px] flex-col gap-4 p-7">
          <h2 className="text-xl font-semibold">What a code gives you</h2>
          <p className="text-[15px] leading-relaxed"><strong>30 days of full access</strong>, starting the moment you redeem it.</p>
          <p className="text-[15px] leading-relaxed">One course or a bundle, whichever the code was issued for.</p>
          <p className="text-[15px] leading-relaxed">Your progress is kept if access lapses. Redeem a new code to carry on.</p>
          {school.contactInfo && <p className="border-t border-line-soft pt-4 text-sm whitespace-pre-line text-muted">{school.contactInfo}</p>}
        </Card>
      </section>

      <section id="courses" className="mx-auto max-w-[1180px] px-6 pt-4 pb-12">
        <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
          <h2 className="text-[30px] font-semibold">Courses</h2>
          <div className="flex gap-2">{tab(undefined, "All")}{tab("courses", "Courses")}{tab("bundles", "Bundles")}</div>
        </div>
        {items.length === 0 ? (
          <p className="text-muted">Nothing published yet. Check back soon.</p>
        ) : (
          <div className="grid grid-cols-[repeat(auto-fill,minmax(300px,1fr))] gap-6">
            {items.map((it) => (
              <Card key={it.key} className="flex flex-col overflow-hidden">
                <Cover color={it.color} coverKey={it.coverKey} label={it.kind} />
                <div className="flex grow flex-col gap-2.5 p-5">
                  <h3 className="text-[19px] leading-snug font-semibold">{it.title}</h3>
                  <p className="text-sm text-muted">{it.meta}</p>
                  <div className="mt-auto flex items-center justify-between border-t border-line-soft pt-2.5">
                    <span className="text-[13px] text-muted">30-day access</span>
                    <Link href={it.href} className="text-sm font-semibold text-[var(--accent)]">
                      {it.kind === "Bundle" ? "Redeem →" : "View course →"}
                    </Link>
                  </div>
                </div>
              </Card>
            ))}
          </div>
        )}
      </section>

      <section id="how" className="bg-ink text-paper">
        <div className="mx-auto max-w-[1180px] px-6 py-14">
          <h2 className="mb-7 text-[30px] font-semibold">How access works</h2>
          <div className="grid grid-cols-[repeat(auto-fit,minmax(240px,1fr))] gap-6">
            {[
              ["01", "Get a code from the school", `Arrange it directly with ${school.name}. This platform never handles payments.`],
              ["02", "Create an account and redeem", "One account works in every school you join."],
              ["03", "Learn for 30 days", "Your countdown is always on your dashboard, with a reminder before it ends."],
            ].map(([n, t, d]) => (
              <div key={n} className="border-t-2 border-mint pt-4">
                <p className="mb-1.5 font-display text-sm text-mint">{n}</p>
                <h3 className="mb-2 text-[19px] font-semibold">{t}</h3>
                <p className="text-[15px] leading-relaxed text-[#C9C7C0]">{d}</p>
              </div>
            ))}
          </div>
          <div className="mt-10"><LinkButton href={p("/redeem")}>Redeem a code</LinkButton></div>
        </div>
      </section>
      <footer className="mx-auto flex max-w-[1180px] flex-wrap justify-between gap-3 px-6 py-6 text-[13px] text-muted">
        <span>© {school.name}</span>
        <Link href="/">Powered by Learnify</Link>
      </footer>
    </>
  );
}
