import "server-only";
import { sql, type SQL } from "drizzle-orm";
import { strToU8, zipSync, type Zippable } from "fflate";
import { db } from "@/db";
import { slugify } from "./format";
import { toCsv } from "./reports/filters";

/**
 * Everything a school has in Learnify, as a zip of CSV files plus lessons as Markdown, so a school can
 * keep its own records or move elsewhere. Left out on purpose: AI provider keys, sign-in sessions,
 * password data and search indexes. Uploaded files are listed in files.csv (ask the operator for them).
 */
const rows = async (q: SQL) => (await db.execute(q)).rows as Record<string, unknown>[];

function csv(list: Record<string, unknown>[]): string {
  if (!list.length) return "(no rows)\r\n";
  const header = Object.keys(list[0]!);
  return toCsv(
    header,
    list.map((r) => header.map((h) => (r[h] !== null && typeof r[h] === "object" && !(r[h] instanceof Date) ? JSON.stringify(r[h]) : r[h]))),
  );
}

export async function exportSchool(schoolId: string) {
  const s = sql`${schoolId}::uuid`;
  const inSchoolCourses = sql`(select id from courses where school_id = ${s})`;
  const inSchoolLessons = sql`(select l.id from lessons l join modules m on m.id = l.module_id join courses c on c.id = m.course_id where c.school_id = ${s})`;
  const tables: Record<string, SQL> = {
    "school.csv": sql`select id, name, slug, tagline, description, contact_info, whatsapp, accent_color, status, created_at from schools where id = ${s}`,
    "members.csv": sql`select u.id as user_id, u.first_name, u.last_name, u.email, m.role, m.created_at as joined_at, m.last_seen_at, m.email_nudges, m.email_digest
      from memberships m join users u on u.id = m.user_id where m.school_id = ${s} order by m.role, u.last_name`,
    "courses.csv": sql`select * from courses where school_id = ${s} order by created_at`,
    "modules.csv": sql`select * from modules where course_id in ${inSchoolCourses} order by course_id, position`,
    "lessons.csv": sql`select id, module_id, position, type, title, video_provider, video_url, file_name, is_preview, discussion_enabled, pass_mark, max_attempts, max_points, live_starts_at, live_duration_min, live_url, created_at
      from lessons where id in ${inSchoolLessons} order by module_id, position`,
    "quiz_questions.csv": sql`select * from quiz_questions where lesson_id in ${inSchoolLessons} order by lesson_id, position`,
    "attachments.csv": sql`select * from attachments where lesson_id in ${inSchoolLessons}`,
    "bundles.csv": sql`select * from bundles where school_id = ${s}`,
    "bundle_courses.csv": sql`select bc.* from bundle_courses bc join bundles b on b.id = bc.bundle_id where b.school_id = ${s}`,
    "code_batches.csv": sql`select * from code_batches where school_id = ${s} order by created_at`,
    "access_codes.csv": sql`select * from access_codes where school_id = ${s} order by created_at`,
    "redemptions.csv": sql`select r.* from redemptions r join access_codes ac on ac.id = r.code_id where ac.school_id = ${s} order by r.redeemed_at`,
    "enrollments.csv": sql`select * from enrollments where school_id = ${s} order by created_at`,
    "lesson_progress.csv": sql`select * from lesson_progress where lesson_id in ${inSchoolLessons} order by completed_at`,
    "quiz_attempts.csv": sql`select * from quiz_attempts where lesson_id in ${inSchoolLessons} order by created_at`,
    "submissions.csv": sql`select * from submissions where lesson_id in ${inSchoolLessons} order by submitted_at`,
    "comments.csv": sql`select * from comments where lesson_id in ${inSchoolLessons} order by created_at`,
    "certificates.csv": sql`select * from certificates where school_id = ${s} order by issued_at`,
    "tutor_messages.csv": sql`select * from tutor_messages where school_id = ${s} order by created_at`,
    "tutor_escalations.csv": sql`select * from tutor_escalations where school_id = ${s} order by created_at`,
    "ai_drafted_replies.csv": sql`select * from discussion_drafts where school_id = ${s} order by created_at`,
    "ai_usage.csv": sql`select * from ai_usage where school_id = ${s} order by created_at`,
    "lesson_activity.csv": sql`select * from lesson_activity where school_id = ${s} order by day`,
    "huddles.csv": sql`select * from huddles where school_id = ${s} order by started_at`,
    "code_alongs.csv": sql`select * from code_alongs where school_id = ${s} order by started_at`,
    "live_attendance.csv": sql`select * from live_attendance where school_id = ${s} order by joined_at`,
    "nudges.csv": sql`select * from nudges where school_id = ${s} order by sent_at`,
    "renewal_requests.csv": sql`select * from renewal_requests where school_id = ${s} order by created_at`,
    "activity_log.csv": sql`select * from audit_logs where school_id = ${s} order by created_at`,
    "files.csv": sql`select 'lesson' as kind, id as record_id, file_key as storage_key, file_name from lessons where id in ${inSchoolLessons} and file_key is not null
      union all select 'attachment', id, key, name from attachments where lesson_id in ${inSchoolLessons}
      union all select 'submission', id, file_key, file_name from submissions where lesson_id in ${inSchoolLessons} and file_key is not null`,
  };
  const files: Zippable = {};
  const counts: Record<string, number> = {};
  for (const [name, q] of Object.entries(tables)) {
    const list = await rows(q);
    counts[name] = list.length;
    files[name] = strToU8(csv(list));
  }
  // Lessons as readable Markdown, one folder per course.
  const lessonText = await rows(sql`
    select c.slug as course, m.position as mpos, m.title as module, l.position as lpos, l.title, l.type, l.body
    from lessons l join modules m on m.id = l.module_id join courses c on c.id = m.course_id
    where c.school_id = ${s} order by c.slug, m.position, l.position`);
  for (const l of lessonText) {
    // Positions count from 0; file names count from 1 so they read naturally.
    const name = `lessons/${l.course}/${String(Number(l.mpos) + 1).padStart(2, "0")}-${String(Number(l.lpos) + 1).padStart(2, "0")}-${slugify(String(l.title)).slice(0, 60) || "lesson"}.md`;
    files[name] = strToU8(`# ${l.title}\n\n_${l.module} · ${String(l.type).toLowerCase()}_\n\n${l.body ?? ""}\n`);
  }
  files["README.txt"] = strToU8(
    [
      "Your school's data from Learnify.",
      `Exported ${new Date().toISOString()}.`,
      "",
      "Each .csv file is one kind of record and opens in Excel, Google Sheets or LibreOffice.",
      "IDs link the files together: user_id matches members.csv, course_id matches courses.csv, lesson_id matches lessons.csv.",
      "lessons/ has every lesson's text as Markdown, by course.",
      "files.csv lists uploaded files (videos, attachments, learners' assignment files): ask your Learnify operator for a copy.",
      "Not included: AI provider keys, sign-in sessions and password data.",
      "",
      "This file contains learners' personal data. Keep it safe, and delete it when you no longer need it.",
      "",
      "Rows per file:",
      ...Object.entries(counts).map(([k, n]) => `  ${k}: ${n}`),
    ].join("\r\n"),
  );
  return { zip: zipSync(files, { level: 6 }), counts };
}
