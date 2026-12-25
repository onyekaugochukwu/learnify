import "server-only";
import { and, eq, inArray, sql } from "drizzle-orm";
import { db } from "@/db";
import { comments, memberships, schools, submissions, users } from "@/db/schema";
import { audit } from "./audit";
import { env } from "./env";
import { deleteObject } from "./storage";

const rows = async (q: ReturnType<typeof sql>) => (await db.execute(q)).rows as Record<string, unknown>[];

/**
 * Everything Learnify holds about one person, as plain JSON (their right to a copy of their data).
 * Other people's personal data isn't included: replies show only that someone replied.
 */
export async function exportUserData(userId: string) {
  const u = sql`${userId}::uuid`;
  const [profile] = await rows(sql`
    select id, email, first_name, last_name, email_verified_at, is_super_admin, created_at, signature_key is not null as has_signature
    from users where id = ${u}`);
  const q = {
    schools: sql`select s.name as school, s.slug, m.role, m.created_at as joined_at, m.last_seen_at, m.email_nudges as reminders_from_staff, m.email_digest as weekly_summary
      from memberships m join schools s on s.id = m.school_id where m.user_id = ${u} order by s.name`,
    access: sql`select s.name as school, c.title as course, e.status, e.source, e.starts_at, e.expires_at, e.created_at
      from enrollments e join courses c on c.id = e.course_id join schools s on s.id = e.school_id where e.user_id = ${u} order by e.created_at`,
    codesRedeemed: sql`select ac.code, b.label as batch, r.redeemed_at from redemptions r join access_codes ac on ac.id = r.code_id join code_batches b on b.id = ac.batch_id where r.user_id = ${u} order by r.redeemed_at`,
    lessonsCompleted: sql`select c.title as course, l.title as lesson, lp.completed_at from lesson_progress lp join lessons l on l.id = lp.lesson_id join modules m on m.id = l.module_id join courses c on c.id = m.course_id where lp.user_id = ${u} order by lp.completed_at`,
    quizAttempts: sql`select c.title as course, l.title as quiz, a.score, a.total, a.passed, a.answers, a.created_at from quiz_attempts a join lessons l on l.id = a.lesson_id join modules m on m.id = l.module_id join courses c on c.id = m.course_id where a.user_id = ${u} order by a.created_at`,
    assignments: sql`select c.title as course, l.title as assignment, s.note, s.file_name, s.submitted_at, s.grade, s.feedback, s.graded_at from submissions s join lessons l on l.id = s.lesson_id join modules m on m.id = l.module_id join courses c on c.id = m.course_id where s.user_id = ${u} order by s.submitted_at`,
    certificates: sql`select ct.code, ct.course_title, ct.school_name, ct.learner_name, ct.issued_at, ct.revoked_at from certificates ct where ct.user_id = ${u} order by ct.issued_at`,
    discussionPosts: sql`select c.title as course, l.title as lesson, cm.body, cm.created_at, cm.parent_id is not null as is_reply from comments cm join lessons l on l.id = cm.lesson_id join modules m on m.id = l.module_id join courses c on c.id = m.course_id where cm.user_id = ${u} order by cm.created_at`,
    aiTutorChats: sql`select c.title as course, l.title as lesson, tm.role, tm.body, tm.created_at from tutor_messages tm join courses c on c.id = tm.course_id left join lessons l on l.id = tm.lesson_id where tm.student_id = ${u} order by tm.created_at`,
    questionsSentToStaff: sql`select c.title as course, te.status, te.created_at, te.handled_at from tutor_escalations te join courses c on c.id = te.course_id where te.student_id = ${u} order by te.created_at`,
    renewalRequests: sql`select c.title as course, r.message, r.status, r.created_at, r.handled_at from renewal_requests r join courses c on c.id = r.course_id where r.user_id = ${u} order by r.created_at`,
    remindersReceived: sql`select c.title as course, n.subject, n.sent_at from nudges n join courses c on c.id = n.course_id where n.user_id = ${u} order by n.sent_at`,
    lessonActivity: sql`select c.title as course, l.title as lesson, a.day, a.views, a.seconds as seconds_in_view, a.first_at, a.last_at from lesson_activity a join lessons l on l.id = a.lesson_id join courses c on c.id = a.course_id where a.user_id = ${u} order by a.day`,
    liveSessionsAttended: sql`select a.kind, c.title as course, a.joined_at, a.left_at from live_attendance a join courses c on c.id = a.course_id where a.user_id = ${u} order by a.joined_at`,
    signInSessions: sql`select created_at, expires_at from sessions where user_id = ${u} order by created_at desc`,
  };
  const entries = await Promise.all(Object.entries(q).map(async ([k, query]) => [k, await rows(query)] as const));
  return {
    about: `Your data from ${env.appName} (${env.appUrl}), exported ${new Date().toISOString()}. Files you uploaded with assignments can be downloaded from each assignment in the app.`,
    profile,
    ...Object.fromEntries(entries),
  };
}

/** Reasons an account can't be deleted yet (owning a school, being the only platform admin). */
export async function deletionBlockers(userId: string): Promise<string[]> {
  const blockers: string[] = [];
  const owned = await db
    .select({ name: schools.name })
    .from(memberships)
    .innerJoin(schools, eq(schools.id, memberships.schoolId))
    .where(and(eq(memberships.userId, userId), eq(memberships.role, "OWNER")));
  for (const s of owned) blockers.push(`You own ${s.name}. Make someone else its owner first (Team), or ask the platform admin to close the school.`);
  const [me] = await db.select({ isSuperAdmin: users.isSuperAdmin }).from(users).where(eq(users.id, userId));
  if (me?.isSuperAdmin) {
    const [{ n }] = (await rows(sql`select count(*)::int as n from users where is_super_admin`)) as { n: number }[];
    if (n <= 1) blockers.push("You’re the only platform admin. Make someone else a platform admin first.");
  }
  return blockers;
}

/**
 * Deletes an account and everything tied to it (progress, certificates, submissions and their files,
 * posts, tutor chats, activity). Other people's replies to their posts stay, moved to the top level.
 * School records that count redemptions lose this person's rows; audit entries keep no name.
 */
export async function deleteAccount(userId: string) {
  const [user] = await db.select().from(users).where(eq(users.id, userId));
  if (!user) return;
  const files = await db.select({ key: submissions.fileKey }).from(submissions).where(eq(submissions.userId, userId));
  const schoolIds = (await db.select({ id: memberships.schoolId }).from(memberships).where(eq(memberships.userId, userId))).map((m) => m.id);
  await db.transaction(async (tx) => {
    const mine = (await tx.select({ id: comments.id }).from(comments).where(eq(comments.userId, userId))).map((c) => c.id);
    if (mine.length) await tx.update(comments).set({ parentId: null }).where(and(inArray(comments.parentId, mine), sql`${comments.userId} <> ${userId}::uuid`));
    await tx.delete(users).where(eq(users.id, userId));
  });
  // Files outside the database.
  for (const f of files) await deleteObject(f.key).catch(() => undefined);
  await deleteObject(user.signatureKey).catch(() => undefined);
  for (const schoolId of schoolIds) await audit({ schoolId, actorId: null, action: "account.deleted", summary: "a member deleted their account" });
}
