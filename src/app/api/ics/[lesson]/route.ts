import { getCurrentUser } from "@/lib/auth";
import { env } from "@/lib/env";
import { loadLessonContext } from "@/lib/lesson-context";
import { schoolPath } from "@/lib/tenancy";

const icsDate = (d: Date) => d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
const esc = (s: string) => s.replace(/[\\;,]/g, (c) => `\\${c}`).replace(/\n/g, "\\n");

/** Calendar file for a live class, so students can add it to Google/Apple/Outlook calendars. */
export async function GET(_: Request, { params }: { params: Promise<{ lesson: string }> }) {
  const { lesson } = await params;
  const ctx = await loadLessonContext(lesson, await getCurrentUser());
  if (!ctx || !ctx.canView || ctx.lesson.type !== "LIVE" || !ctx.lesson.liveStartsAt) return new Response("Not found", { status: 404 });
  const start = ctx.lesson.liveStartsAt;
  const end = new Date(start.getTime() + (ctx.lesson.liveDurationMin ?? 60) * 60_000);
  const url = `${env.appUrl}${schoolPath(ctx.school.slug, `/learn/${ctx.course.slug}/${ctx.lesson.id}`)}`;
  const body = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Learnify//Live class//EN",
    "BEGIN:VEVENT",
    `UID:${ctx.lesson.id}@learnify`,
    `DTSTAMP:${icsDate(new Date())}`,
    `DTSTART:${icsDate(start)}`,
    `DTEND:${icsDate(end)}`,
    `SUMMARY:${esc(`${ctx.lesson.title} (${ctx.course.title})`)}`,
    `DESCRIPTION:${esc(`Join: ${ctx.lesson.liveUrl ?? url}\nLesson page: ${url}`)}`,
    `URL:${url}`,
    "END:VEVENT",
    "END:VCALENDAR",
  ].join("\r\n");
  return new Response(body, {
    headers: { "Content-Type": "text/calendar; charset=utf-8", "Content-Disposition": `attachment; filename="live-class.ics"` },
  });
}
