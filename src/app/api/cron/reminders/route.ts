import { and, eq, gt, isNull, lte } from "drizzle-orm";
import { db } from "@/db";
import { courses, enrollments, schools, users } from "@/db/schema";
import { env } from "@/lib/env";
import { fmtDate } from "@/lib/format";
import { sendMail } from "@/lib/mail";
import { schoolPath } from "@/lib/tenancy";

/**
 * Emails students whose access ends within 3 days (once per access window).
 * Call it hourly or daily with:  Authorization: Bearer $CRON_SECRET
 */
export async function POST(req: Request) {
  if (!env.cronSecret || req.headers.get("authorization") !== `Bearer ${env.cronSecret}`) return new Response("Unauthorized", { status: 401 });
  const now = new Date();
  const soon = new Date(now.getTime() + 3 * 86_400_000);
  const due = await db
    .select({ e: enrollments, u: users, c: courses, s: schools })
    .from(enrollments)
    .innerJoin(users, eq(users.id, enrollments.userId))
    .innerJoin(courses, eq(courses.id, enrollments.courseId))
    .innerJoin(schools, eq(schools.id, enrollments.schoolId))
    .where(and(eq(enrollments.status, "ACTIVE"), gt(enrollments.expiresAt, now), lte(enrollments.expiresAt, soon), isNull(enrollments.reminderSentAt), eq(schools.status, "ACTIVE")))
    .limit(500);
  for (const { e, u, c, s } of due) {
    await sendMail({
      to: u.email,
      subject: `Your access to ${c.title} ends ${fmtDate(e.expiresAt)}`,
      lines: [
        `Hi ${u.firstName},`,
        `Your access to ${c.title} at ${s.name} ends on ${fmtDate(e.expiresAt)}.`,
        `To keep going, ask ${s.name} for a new access code. Redeeming it before then adds the new days on top, and your progress is always kept.`,
        ...(s.contactInfo ? [s.contactInfo] : []),
      ],
      action: { label: "Continue learning", url: `${env.appUrl}${schoolPath(s.slug, `/learn/${c.slug}`)}` },
    });
    await db.update(enrollments).set({ reminderSentAt: now }).where(eq(enrollments.id, e.id));
  }
  return Response.json({ sent: due.length });
}
