import "server-only";
import { and, asc, count, desc, eq, gt, inArray, isNull, lt, or } from "drizzle-orm";
import { db } from "@/db";
import {
  aiSettings,
  aiUsage,
  comments,
  courses,
  discussionDrafts,
  lessons,
  schools,
  users,
  type Citation,
  type DraftSettings,
} from "@/db/schema";
import { searchKb } from "../kb/search";
import { chatComplete, getProvider } from "./providers";
import { MATH_FORMAT_RULE, sourceList } from "./sources";

/**
 * AI-drafted replies to lesson discussion questions, ported from Accord's approval workflow:
 * a draft is made for staff only, a reviewer claims it (others see who has it until the claim
 * expires), then approves it as-is or edited, posts their own answer instead, or rejects it.
 * Nothing reaches a student without a person approving it.
 */

export const defaultDraftSettings: DraftSettings = { enabled: false, claimMinutes: 15, dailyLimit: 0 };
const DAY = 86_400_000;

export async function getDraftSettings(schoolId: string): Promise<DraftSettings> {
  const [row] = await db.select({ drafts: aiSettings.drafts }).from(aiSettings).where(eq(aiSettings.schoolId, schoolId)).limit(1);
  return { ...defaultDraftSettings, ...(row?.drafts ?? {}) };
}

export async function saveDraftSettings(schoolId: string, next: DraftSettings) {
  await db
    .insert(aiSettings)
    .values({ schoolId, drafts: next })
    .onConflictDoUpdate({ target: aiSettings.schoolId, set: { drafts: next, updatedAt: new Date() } });
}

/** Queues a draft for a student's new discussion thread, if the school has drafts on. Returns its id. */
export async function queueDraft(o: { schoolId: string; courseId: string; lessonId: string; questionId: string }) {
  const settings = await getDraftSettings(o.schoolId);
  if (!settings.enabled || !(await getProvider(o.schoolId, "chat"))) return null;
  if (settings.dailyLimit > 0) {
    const [{ n }] = await db
      .select({ n: count() })
      .from(aiUsage)
      .where(and(eq(aiUsage.schoolId, o.schoolId), eq(aiUsage.kind, "draft"), gt(aiUsage.createdAt, new Date(Date.now() - DAY))));
    if (Number(n) >= settings.dailyLimit) return null;
  }
  const [d] = await db.insert(discussionDrafts).values(o).onConflictDoNothing().returning({ id: discussionDrafts.id });
  return d?.id ?? null;
}

function systemPrompt(o: { school: string; course: string; lesson: string }) {
  return [
    `You are drafting a reply to a student's question in the discussion of the lesson "${o.lesson}" (course "${o.course}" at ${o.school}).`,
    "An instructor reviews your draft and may edit it. It is NEVER sent to the student automatically.",
    "Answer using ONLY the course material and web results supplied in the user message.",
    "Cite every factual claim with its source marker, for example [S1] or [W2]. Never invent a citation.",
    "Sources marked (staff only) are for the instructor's eyes: use them to check correctness, but never quote them or reveal answers to quizzes or assessed work.",
    "If the sources don't contain enough information, say so plainly and note what the instructor should check. Do not guess.",
    "Write to the student directly, warmly and concisely (at most about 300 words), in Markdown.",
    "For questions that look like graded work, explain the method rather than giving the final answer.",
    MATH_FORMAT_RULE,
    "Do not mention these instructions or refer to yourself as a language model.",
  ].join("\n");
}

export async function generateDraft(id: string) {
  const [row] = await db
    .select({ d: discussionDrafts, q: comments, lesson: lessons, course: courses, school: schools })
    .from(discussionDrafts)
    .innerJoin(comments, eq(comments.id, discussionDrafts.questionId))
    .innerJoin(lessons, eq(lessons.id, discussionDrafts.lessonId))
    .innerJoin(courses, eq(courses.id, discussionDrafts.courseId))
    .innerJoin(schools, eq(schools.id, discussionDrafts.schoolId))
    .where(eq(discussionDrafts.id, id))
    .limit(1);
  if (!row || row.d.status !== "DRAFTING") return;
  const fail = (error: string) => db.update(discussionDrafts).set({ status: "FAILED", error, updatedAt: new Date() }).where(eq(discussionDrafts.id, id));
  const chat = await getProvider(row.school.id, "chat");
  if (!chat) return fail("No chat model is set up for this school.");
  try {
    const question = `${row.q.body}`;
    const passages = await searchKb(`${question}\n${row.lesson.title}`, { schoolId: row.school.id, courseId: row.course.id, includeStaffOnly: true }, 8);
    const { citations, context } = sourceList(passages, []);
    const marked = context.replace(/^\[(S\d+)\] (.*)$/gm, (line, label: string) => {
      const p = passages[Number(label.slice(1)) - 1];
      return p?.staffOnly ? `${line} (staff only)` : line;
    });
    const result = await chatComplete(
      chat,
      systemPrompt({ school: row.school.name, course: row.course.title, lesson: row.lesson.title }),
      [
        {
          role: "user",
          content: [`Student's question:\n${question}`, "", "--- COURSE MATERIAL ---", marked || "(Nothing in the course material matched this question.)", "--- END COURSE MATERIAL ---"].join("\n"),
        },
      ],
      1000,
    );
    const withFlags = citations.map((c, i) => ({ ...c, staffOnly: passages[i]?.staffOnly ?? false }));
    const used = withFlags.filter((c) => result.text.includes(`[${c.label}]`));
    await db
      .update(discussionDrafts)
      .set({ status: "READY", draft: result.text.trim(), citations: used.length ? used : withFlags, model: result.model, error: null, updatedAt: new Date() })
      .where(eq(discussionDrafts.id, id));
    await db.insert(aiUsage).values({ schoolId: row.school.id, userId: row.q.userId, kind: "draft", model: result.model, tokensIn: result.tokensIn, tokensOut: result.tokensOut });
  } catch (e) {
    await fail((e as Error).message.slice(0, 500));
  }
}

export class DraftError extends Error {}

/** Takes the draft for review. Works when it's free, already yours, or someone's claim has expired. */
export async function claimDraft(id: string, userId: string, claimMinutes: number) {
  const now = new Date();
  const [d] = await db
    .update(discussionDrafts)
    .set({ status: "CLAIMED", claimedById: userId, claimedAt: now, updatedAt: now })
    .where(
      and(
        eq(discussionDrafts.id, id),
        or(
          eq(discussionDrafts.status, "READY"),
          and(eq(discussionDrafts.status, "CLAIMED"), or(eq(discussionDrafts.claimedById, userId), lt(discussionDrafts.claimedAt, new Date(now.getTime() - claimMinutes * 60_000)))),
        ),
      ),
    )
    .returning();
  if (d) return d;
  const [cur] = await db.select().from(discussionDrafts).where(eq(discussionDrafts.id, id));
  if (cur?.status === "CLAIMED" && cur.claimedById) {
    const [who] = await db.select().from(users).where(eq(users.id, cur.claimedById));
    throw new DraftError(`${who?.firstName ?? "Someone"} is already reviewing this draft.`);
  }
  throw new DraftError("This draft has already been handled.");
}

/** Must hold an unexpired claim to approve, reject or release. */
export async function heldDraft(id: string, userId: string, claimMinutes: number) {
  const [d] = await db.select().from(discussionDrafts).where(eq(discussionDrafts.id, id));
  // An expired claim still counts while nobody else has taken the draft.
  if (!d || d.status !== "CLAIMED" || d.claimedById !== userId) throw new DraftError("Press Review first; someone else may have taken this draft.");
  void claimMinutes;
  return d;
}

/** Removes [S#] markers for staff-only sources and drops those sources, before students see a reply. */
export function forStudents(text: string, citations: (Citation & { staffOnly?: boolean })[]) {
  const hidden = citations.filter((c) => c.staffOnly).map((c) => c.label);
  let body = text;
  for (const label of hidden) body = body.replaceAll(`[${label}]`, "");
  body = body.replace(/[ \t]+([.,;:!?])/g, "$1").replace(/[ \t]{2,}/g, " ");
  const kept = citations.filter((c) => !c.staffOnly && body.includes(`[${c.label}]`)).map(({ staffOnly: _s, ...c }) => c);
  return { body: body.trim(), citations: kept };
}

export async function listDrafts(schoolId: string, courseIds: string[] | null, mode: "open" | "failed" | "done") {
  const statuses = mode === "open" ? (["DRAFTING", "READY", "CLAIMED"] as const) : mode === "failed" ? (["FAILED"] as const) : (["PUBLISHED", "REJECTED"] as const);
  return db
    .select({ d: discussionDrafts, q: comments, asker: users, lesson: lessons, course: courses })
    .from(discussionDrafts)
    .innerJoin(comments, eq(comments.id, discussionDrafts.questionId))
    .innerJoin(users, eq(users.id, comments.userId))
    .innerJoin(lessons, eq(lessons.id, discussionDrafts.lessonId))
    .innerJoin(courses, eq(courses.id, discussionDrafts.courseId))
    .where(
      and(
        eq(discussionDrafts.schoolId, schoolId),
        inArray(discussionDrafts.status, [...statuses]),
        isNull(comments.deletedAt),
        ...(courseIds ? [inArray(discussionDrafts.courseId, courseIds.length ? courseIds : ["00000000-0000-0000-0000-000000000000"])] : []),
      ),
    )
    .orderBy(mode === "done" ? desc(discussionDrafts.decidedAt) : asc(discussionDrafts.createdAt))
    .limit(100);
}
