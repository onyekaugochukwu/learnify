import "server-only";
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { db } from "@/db";
import { courses, memberships, renewalRequests, users } from "@/db/schema";
import { audit } from "./audit";
import { displayName } from "./auth";
import { env } from "./env";
import { fmtDate } from "./format";
import { sendMail } from "./mail";
import { schoolPath } from "./tenancy";

/** Asking again within this long updates the request without emailing staff again. */
const RENOTIFY_HOURS = 12;

export async function openRenewal(userId: string, courseId: string) {
  const [r] = await db
    .select()
    .from(renewalRequests)
    .where(and(eq(renewalRequests.userId, userId), eq(renewalRequests.courseId, courseId), eq(renewalRequests.status, "OPEN")))
    .limit(1);
  return r ?? null;
}

/** The learner pressed "Let the school know". Staff who look after the course are emailed. */
export async function askRenewal(opts: {
  school: { id: string; name: string; slug: string };
  course: { id: string; title: string; instructorId: string | null };
  learner: { id: string; email: string; firstName: string; lastName: string };
  message: string;
  accessEnds: Date | null;
}) {
  const message = opts.message.trim().slice(0, 500) || null;
  const existing = await openRenewal(opts.learner.id, opts.course.id);
  const recent = existing && Date.now() - existing.askedAt.getTime() < RENOTIFY_HOURS * 3600_000;
  if (existing) {
    await db.update(renewalRequests).set({ message: message ?? existing.message, askedAt: recent ? existing.askedAt : new Date() }).where(eq(renewalRequests.id, existing.id));
  } else {
    await db.insert(renewalRequests).values({ schoolId: opts.school.id, courseId: opts.course.id, userId: opts.learner.id, message }).onConflictDoNothing();
  }
  if (recent) return { notified: 0, again: true };
  // Owners and admins, and the course's instructor.
  const staff = await db
    .select({ email: users.email, firstName: users.firstName, role: memberships.role, userId: users.id })
    .from(memberships)
    .innerJoin(users, eq(users.id, memberships.userId))
    .where(and(eq(memberships.schoolId, opts.school.id), inArray(memberships.role, ["OWNER", "ADMIN", "INSTRUCTOR"])));
  const to = staff.filter((s) => s.role !== "INSTRUCTOR" || s.userId === opts.course.instructorId);
  const who = displayName(opts.learner);
  for (const s of to) {
    await sendMail({
      to: s.email,
      replyTo: opts.learner.email,
      subject: `${who} wants to renew ${opts.course.title}`,
      lines: [
        `Hi ${s.firstName},`,
        `${who} (${opts.learner.email}) asked to renew their access to ${opts.course.title}${opts.accessEnds ? `, which ${opts.accessEnds > new Date() ? "ends" : "ended"} on ${fmtDate(opts.accessEnds)}` : ""}.`,
        ...(message ? [`Their message: “${message}”`] : []),
        s.role === "INSTRUCTOR"
          ? "An admin can send them a code once the school is paid. You can reply to this email to reach them."
          : "Once you’ve been paid, open the request and press “Payment received: send code”. Replying to this email reaches them.",
      ],
      action: { label: "Open renewal requests", url: `${env.appUrl}${schoolPath(opts.school.slug, "/admin/renewals")}` },
    });
  }
  await audit({ schoolId: opts.school.id, actorId: opts.learner.id, action: "renewal.requested", summary: `${who} asked to renew ${opts.course.title}` });
  return { notified: to.length, again: false };
}

export async function renewalList(schoolId: string, status: "OPEN" | "CLOSED") {
  return db
    .select({
      r: renewalRequests,
      learner: { id: users.id, firstName: users.firstName, lastName: users.lastName, email: users.email },
      course: { id: courses.id, title: courses.title },
      expiresAt: sql<Date | null>`(select expires_at from enrollments e where e.user_id = ${renewalRequests.userId} and e.course_id = ${renewalRequests.courseId} limit 1)`,
      handledBy: sql<string | null>`(select first_name || ' ' || last_name from users h where h.id = ${renewalRequests.handledById})`,
    })
    .from(renewalRequests)
    .innerJoin(users, eq(users.id, renewalRequests.userId))
    .innerJoin(courses, eq(courses.id, renewalRequests.courseId))
    .where(and(eq(renewalRequests.schoolId, schoolId), status === "OPEN" ? eq(renewalRequests.status, "OPEN") : inArray(renewalRequests.status, ["DONE", "DISMISSED"])))
    .orderBy(status === "OPEN" ? renewalRequests.askedAt : desc(renewalRequests.handledAt))
    .limit(200);
}

export async function openRenewalCount(schoolId: string) {
  const [r] = await db.select({ n: sql<number>`count(*)::int` }).from(renewalRequests).where(and(eq(renewalRequests.schoolId, schoolId), eq(renewalRequests.status, "OPEN")));
  return r?.n ?? 0;
}
