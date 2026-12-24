import { requireSchoolRole } from "@/lib/tenancy";
import { parseFilters, toCsv } from "@/lib/reports/filters";
import { atRisk, batchTable, courseTable, liveSessions, series } from "@/lib/reports/queries";
import { reportScope } from "@/lib/reports/scope";

const iso = (d: Date | null) => (d ? d.toISOString() : "");
const pct = (v: number | null) => (v === null ? "" : Math.round(v * 100));
const round = (v: number | null, places = 1) => (v === null ? "" : Math.round(v * 10 ** places) / 10 ** places);

/** CSV downloads of each report table, with the same filters and permissions as the Reports page. */
export async function GET(req: Request, { params }: { params: Promise<{ school: string }> }) {
  const { school: slug } = await params;
  const { school, user, role } = await requireSchoolRole(slug);
  const url = new URL(req.url);
  const { scope } = await reportScope(school.id, user, role, parseFilters(Object.fromEntries(url.searchParams)));
  const report = url.searchParams.get("report");
  let header: string[];
  let body: unknown[][];
  if (report === "timeline") {
    header = ["period_start", "new_learners", "renewals", "active_learners", "lessons_completed", "hours_in_lessons", "certificates"];
    body = (await series(scope)).map((p) => [p.bucket, p.newLearners, p.renewals, p.activeLearners, p.lessonsCompleted, p.hours, p.certificates]);
  } else if (report === "courses") {
    header = ["course", "lessons", "learners_with_access", "enrolled_ever", "avg_progress_pct", "finished_all_lessons", "certificates", "active_learners_in_range", "hours_in_range", "avg_quiz_score_pct", "last_activity"];
    body = (await courseTable(scope)).map((c) => [c.title, c.lessons, c.activeAccess, c.enrolledEver, pct(c.avgProgress), c.finished, c.certificates, c.activeInRange, round(c.seconds / 3600), round(c.avgQuizScore, 0), iso(c.lastActivity)]);
  } else if (report === "at-risk") {
    header = ["learner", "email", "course", "progress_pct", "access_ends", "last_active", "reason"];
    body = (await atRisk(scope, 5000)).map((r) => [r.name, r.email, r.course, pct(r.progress), iso(r.expiresAt), iso(r.lastActive), r.reason === "ending" ? "Access ends within 7 days" : "No activity for 7 days"]);
  } else if (report === "batches") {
    header = ["batch", "gives_access_to", "created", "codes", "codes_used", "redemptions_in_range", "renewals_in_range", "redeem_by"];
    body = (await batchTable(scope)).map((b) => [b.label, b.target, iso(b.createdAt), b.codes, b.codesUsed, b.redemptionsInRange, b.renewalsInRange, iso(b.redeemBy)]);
  } else if (report === "live") {
    header = ["type", "course", "started", "ended", "started_by", "learners_attended", "peak_people", "avg_minutes_per_learner"];
    body = (await liveSessions(scope)).map((l) => [l.kind === "huddle" ? "Huddle" : "Code-along", l.course, iso(l.startedAt), iso(l.endedAt), l.startedBy, l.learners, l.peak, round(l.avgMinutes, 0)]);
  } else {
    return new Response("Unknown report", { status: 404 });
  }
  const name = `${school.slug}-${report}-${scope.from.toISOString().slice(0, 10)}-to-${scope.to.toISOString().slice(0, 10)}.csv`;
  return new Response("\uFEFF" + toCsv(header, body), {
    headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="${name}"`, "cache-control": "private, no-store" },
  });
}
