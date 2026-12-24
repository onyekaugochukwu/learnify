import Link from "next/link";
import { Badge, Card, Empty } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { fmtDate } from "@/lib/format";
import { recentResults, studentEnrollments } from "@/lib/student";
import { loadVisibleSchool, schoolPath } from "@/lib/tenancy";

export const metadata = { title: "Assignments & grades" };

export default async function ResultsPage({ params }: { params: Promise<{ school: string }> }) {
  const { school: slug } = await params;
  const user = await requireUser();
  const { school } = await loadVisibleSchool(slug);
  const rows = await studentEnrollments(user.id, school.id);
  const { quizzes, subs } = await recentResults(user.id, rows.map((r) => r.c.id));
  return (
    <>
      <h1 className="text-[30px] font-semibold">Assignments &amp; grades</h1>
      <section className="flex flex-col gap-3">
        <h2 className="text-lg font-semibold">Assignments</h2>
        {subs.length === 0 ? (
          <Empty title="No submissions yet" />
        ) : (
          subs.map(({ s, l, c }) => (
            <Card key={s.id} className="flex flex-col gap-2 p-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <Link href={schoolPath(slug, `/learn/${c.slug}/${l.id}`)} className="font-semibold">{l.title}</Link>
                {s.gradedAt ? <Badge tone="green">{s.grade} / {l.maxPoints}</Badge> : <Badge tone="yellow">Awaiting grade</Badge>}
              </div>
              <p className="text-sm text-muted">{c.title} · submitted {fmtDate(s.submittedAt)}</p>
              {s.feedback && <p className="rounded-lg bg-paper p-3 text-sm whitespace-pre-line"><strong>Feedback:</strong> {s.feedback}</p>}
            </Card>
          ))
        )}
      </section>
      <section className="flex flex-col gap-3">
        <h2 className="text-lg font-semibold">Quiz attempts</h2>
        {quizzes.length === 0 ? (
          <Empty title="No quiz attempts yet" />
        ) : (
          <Card className="px-5">
            {quizzes.map(({ a, l, c }) => (
              <div key={a.id} className="flex flex-wrap items-center justify-between gap-3 border-b border-line-soft py-3 last:border-0">
                <div>
                  <Link href={schoolPath(slug, `/learn/${c.slug}/${l.id}?attempt=${a.id}`)} className="font-semibold">{l.title}</Link>
                  <p className="text-sm text-muted">{c.title} · {fmtDate(a.createdAt)}</p>
                </div>
                <Badge tone={a.passed ? "green" : "amber"}>{a.score}/{a.total} · {a.passed ? "Passed" : "Not passed"}</Badge>
              </div>
            ))}
          </Card>
        )}
      </section>
    </>
  );
}
