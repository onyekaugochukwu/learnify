import Link from "next/link";
import { Card, Empty } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { fmtDateTime, monthDay } from "@/lib/format";
import { activeCourseIds, studentEnrollments, upcomingLive } from "@/lib/student";
import { loadVisibleSchool, schoolPath } from "@/lib/tenancy";

export const metadata = { title: "Live classes" };

export default async function LivePage({ params }: { params: Promise<{ school: string }> }) {
  const { school: slug } = await params;
  const user = await requireUser();
  const { school } = await loadVisibleSchool(slug);
  const live = await upcomingLive(activeCourseIds(await studentEnrollments(user.id, school.id)));
  return (
    <>
      <h1 className="text-[30px] font-semibold">Live classes</h1>
      {live.length === 0 ? (
        <Empty title="No live classes scheduled">Live sessions for your active courses will show up here.</Empty>
      ) : (
        <Card className="px-5">
          {live.map(({ l, c }) => {
            const md = monthDay(l.liveStartsAt!);
            return (
              <div key={l.id} className="flex flex-wrap items-center gap-4 border-b border-line-soft py-4 last:border-0">
                <div className="w-12 text-center font-display"><div className="text-xs text-muted">{md.month}</div><div className="text-2xl font-bold">{md.day}</div></div>
                <div className="min-w-0 grow">
                  <Link href={schoolPath(slug, `/learn/${c.slug}/${l.id}`)} className="font-semibold">{l.title}</Link>
                  <p className="text-sm text-muted">{fmtDateTime(l.liveStartsAt!)}{l.liveDurationMin ? ` · ${l.liveDurationMin} min` : ""} · {c.title}</p>
                </div>
                <a href={`/api/ics/${l.id}`} className="text-sm font-semibold text-[var(--accent)]">Add to calendar</a>
                {l.liveUrl && <a href={l.liveUrl} target="_blank" rel="noopener noreferrer" className="rounded-lg bg-[var(--accent)] px-3.5 py-2 text-sm font-semibold text-white">Join</a>}
              </div>
            );
          })}
        </Card>
      )}
    </>
  );
}
