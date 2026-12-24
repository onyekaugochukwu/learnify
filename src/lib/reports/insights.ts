import "server-only";
import { sql } from "drizzle-orm";
import { db } from "@/db";
import { searchTerms } from "../kb/text";

/** Course insights: where learners stop, which quiz questions trip them up, and what they ask the tutor. */

const rows = async <T>(q: ReturnType<typeof sql>) => (await db.execute(q)).rows as T[];
const num = (v: unknown) => Number(v ?? 0) || 0;
type Range = { from: Date; to: Date };

export type FunnelRow = {
  lessonId: string;
  title: string;
  type: string;
  module: string;
  opened: number;
  completed: number;
  avgSeconds: number | null;
  comments: number;
};

/**
 * For learners who enrolled in the period: how many opened and completed each lesson, in course order.
 * "Opened" relies on activity tracking, so it can be lower than "completed" for older learners.
 */
export async function lessonFunnel(courseId: string, r: Range) {
  const [base] = await rows<{ n: unknown }>(sql`
    select count(distinct user_id) as n from enrollments where course_id = ${courseId}::uuid and created_at >= ${r.from} and created_at <= ${r.to}`);
  const list = await rows<Record<string, unknown>>(sql`
    with cohort as (select distinct user_id from enrollments where course_id = ${courseId}::uuid and created_at >= ${r.from} and created_at <= ${r.to})
    select l.id, l.title, l.type, m.title as module,
      (select count(distinct a.user_id) from lesson_activity a join cohort c on c.user_id = a.user_id where a.lesson_id = l.id) as opened,
      (select count(distinct p.user_id) from lesson_progress p join cohort c on c.user_id = p.user_id where p.lesson_id = l.id) as completed,
      (select avg(t.s) from (select a.user_id, sum(a.seconds) as s from lesson_activity a join cohort c on c.user_id = a.user_id where a.lesson_id = l.id group by 1) t where t.s > 0) as avg_seconds,
      (select count(*) from comments cm where cm.lesson_id = l.id and cm.created_at >= ${r.from} and cm.created_at <= ${r.to}) as comments
    from lessons l join modules m on m.id = l.module_id
    where m.course_id = ${courseId}::uuid
    order by m.position, l.position`);
  return {
    learners: num(base?.n),
    lessons: list.map(
      (x): FunnelRow => ({
        lessonId: String(x.id),
        title: String(x.title),
        type: String(x.type),
        module: String(x.module),
        opened: num(x.opened),
        completed: num(x.completed),
        avgSeconds: x.avg_seconds === null ? null : Number(x.avg_seconds),
        comments: num(x.comments),
      }),
    ),
  };
}

/** The lesson after which the most learners stop (compared with the lesson before), if the drop is notable. */
export function biggestDrop(lessons: FunnelRow[], learners: number, minPoints = 15): string | null {
  if (learners < 3) return null;
  let best: { id: string; drop: number } | null = null;
  for (let i = 1; i < lessons.length; i++) {
    const drop = ((lessons[i - 1].completed - lessons[i].completed) / learners) * 100;
    if (drop >= minPoints && (!best || drop > best.drop)) best = { id: lessons[i].lessonId, drop };
  }
  return best?.id ?? null;
}

export type QuestionStat = {
  id: string;
  lessonId: string;
  quiz: string;
  prompt: string;
  answered: number;
  correct: number;
  commonWrong: { text: string; count: number } | null;
};

/**
 * Per quiz question, using each learner's first attempt in the period (later attempts are often
 * retries after seeing the answers): how many got it right and the wrong answer chosen most.
 */
export async function questionStats(courseId: string, r: Range): Promise<QuestionStat[]> {
  const list = await rows<Record<string, unknown>>(sql`
    with firsts as (
      select distinct on (a.user_id, a.lesson_id) a.lesson_id, a.answers
      from quiz_attempts a join lessons l on l.id = a.lesson_id join modules m on m.id = l.module_id
      where m.course_id = ${courseId}::uuid and a.created_at >= ${r.from} and a.created_at <= ${r.to}
      order by a.user_id, a.lesson_id, a.created_at
    )
    select q.id, q.lesson_id, l.title as quiz, q.prompt, q.options, f.answers ->> q.id::text as chosen, count(*) as n
    from quiz_questions q join lessons l on l.id = q.lesson_id join modules m on m.id = l.module_id
    join firsts f on f.lesson_id = q.lesson_id
    where m.course_id = ${courseId}::uuid
    group by q.id, q.lesson_id, l.title, q.prompt, q.options, m.position, l.position, q.position, chosen
    order by m.position, l.position, q.position`);
  const byQuestion = new Map<string, QuestionStat & { wrong: Map<string, number> }>();
  for (const x of list) {
    const id = String(x.id);
    const options = (x.options ?? []) as { id: string; text: string; correct: boolean }[];
    let q = byQuestion.get(id);
    if (!q) {
      q = { id, lessonId: String(x.lesson_id), quiz: String(x.quiz), prompt: String(x.prompt), answered: 0, correct: 0, commonWrong: null, wrong: new Map() };
      byQuestion.set(id, q);
    }
    const chosen = x.chosen === null || x.chosen === undefined ? null : String(x.chosen);
    if (chosen === null) continue; // the question was added after this attempt
    const n = num(x.n);
    q.answered += n;
    const option = options.find((o) => o.id === chosen);
    if (option?.correct) q.correct += n;
    else {
      const label = option?.text ?? "An answer that has since been removed";
      q.wrong.set(label, (q.wrong.get(label) ?? 0) + n);
    }
  }
  return [...byQuestion.values()].map(({ wrong, ...q }) => {
    const top = [...wrong].sort((a, b) => b[1] - a[1])[0];
    return { ...q, commonWrong: top ? { text: top[0], count: top[1] } : null };
  });
}

export type TutorTopic = { lessonId: string | null; title: string; questions: number; terms: string[]; recent: { body: string; at: Date }[] };

/** Words that say little about the topic in a question to a tutor. */
const GENERIC = new Set(["please", "explain", "help", "understand", "mean", "means", "meaning", "example", "examples", "lesson", "question", "know", "need", "use", "using", "get", "make", "way", "work", "works", "thanks", "thank", "hello", "hi", "sir", "ma", "abeg", "pls", "pleas", "tell", "show", "difference", "different"]);

/** Most frequent words across questions, ignoring common and generic words. */
export function topTerms(questions: string[], max = 6): string[] {
  const counts = new Map<string, number>();
  for (const q of questions) {
    for (const t of new Set(searchTerms(q, 40))) {
      if (GENERIC.has(t) || t.length < 3 || /^\d+$/.test(t)) continue;
      counts.set(t, (counts.get(t) ?? 0) + 1);
    }
  }
  return [...counts]
    .filter(([, n]) => n >= 2)
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, max)
    .map(([t]) => t);
}

/** What learners asked the AI tutor in the period, grouped by the lesson they were on. Names are left out. */
export async function tutorTopics(courseId: string, r: Range) {
  const list = await rows<Record<string, unknown>>(sql`
    select tm.lesson_id, coalesce(l.title, 'Not on a lesson') as title, tm.body, tm.created_at
    from tutor_messages tm left join lessons l on l.id = tm.lesson_id
    where tm.course_id = ${courseId}::uuid and tm.role = 'student' and tm.created_at >= ${r.from} and tm.created_at <= ${r.to}
    order by tm.created_at desc limit 2000`);
  const [esc] = await rows<Record<string, unknown>>(sql`
    select count(*) as total, count(*) filter (where status = 'OPEN') as open,
      avg(extract(epoch from handled_at - created_at) / 3600) filter (where handled_at is not null) as hours
    from tutor_escalations where course_id = ${courseId}::uuid and created_at >= ${r.from} and created_at <= ${r.to}`);
  const groups = new Map<string, TutorTopic & { bodies: string[] }>();
  for (const x of list) {
    const key = x.lesson_id ? String(x.lesson_id) : "none";
    let g = groups.get(key);
    if (!g) {
      g = { lessonId: x.lesson_id ? String(x.lesson_id) : null, title: String(x.title), questions: 0, terms: [], recent: [], bodies: [] };
      groups.set(key, g);
    }
    g.questions++;
    g.bodies.push(String(x.body));
    if (g.recent.length < 4) g.recent.push({ body: String(x.body).slice(0, 280), at: new Date(String(x.created_at)) });
  }
  const topics = [...groups.values()]
    .map(({ bodies, ...g }) => ({ ...g, terms: topTerms(bodies) }))
    .sort((a, b) => b.questions - a.questions);
  return {
    total: list.length,
    topics,
    escalations: num(esc?.total),
    openEscalations: num(esc?.open),
    escalationHours: esc?.hours === null || esc?.hours === undefined ? null : Number(esc.hours),
  };
}

export type AssignmentStat = { lessonId: string; title: string; submitted: number; graded: number; waiting: number; avgGrade: number | null; avgHours: number | null };

export async function assignmentStats(courseId: string, r: Range): Promise<AssignmentStat[]> {
  const list = await rows<Record<string, unknown>>(sql`
    select l.id, l.title,
      count(distinct s.user_id) filter (where s.submitted_at >= ${r.from} and s.submitted_at <= ${r.to}) as submitted,
      count(*) filter (where s.graded_at >= ${r.from} and s.graded_at <= ${r.to}) as graded,
      count(*) filter (where s.id is not null and s.graded_at is null) as waiting,
      avg(s.grade) filter (where s.graded_at >= ${r.from} and s.graded_at <= ${r.to}) as avg_grade,
      avg(extract(epoch from s.graded_at - s.submitted_at) / 3600) filter (where s.graded_at >= ${r.from} and s.graded_at <= ${r.to}) as hours
    from lessons l join modules m on m.id = l.module_id left join submissions s on s.lesson_id = l.id
    where m.course_id = ${courseId}::uuid and l.type = 'ASSIGNMENT'
    group by l.id, l.title, m.position, l.position order by m.position, l.position`);
  return list.map((x) => ({
    lessonId: String(x.id),
    title: String(x.title),
    submitted: num(x.submitted),
    graded: num(x.graded),
    waiting: num(x.waiting),
    avgGrade: x.avg_grade === null ? null : Number(x.avg_grade),
    avgHours: x.hours === null ? null : Number(x.hours),
  }));
}
