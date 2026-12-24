import Link from "next/link";
import { and, eq, inArray, isNull } from "drizzle-orm";
import { approveDraftAction, claimDraftAction, rejectDraftAction, releaseDraftAction, retryDraftAction } from "@/actions/drafts";
import { db } from "@/db";
import { comments, users } from "@/db/schema";
import { ConfirmButton, LinkLikeSubmit, SubmitButton } from "@/components/form";
import { Badge, Card, Empty, cx, inputCls } from "@/components/ui";
import { displayName } from "@/lib/auth";
import { fmtTime, relative } from "@/lib/format";
import { getDraftSettings, listDrafts } from "@/lib/ai/drafts";
import { markCitations, renderRich } from "@/lib/ai/render";
import { citationHref } from "@/lib/ai/tutor-view";
import { schoolPath } from "@/lib/tenancy";

/** The "Drafted replies" tab of AI review. Plain forms throughout: each step redirects back here. */
export async function Drafts({
  slug,
  schoolId,
  courseIds,
  userId,
  open,
  show = "open",
  base,
}: {
  slug: string;
  schoolId: string;
  courseIds: string[] | null;
  userId: string;
  open?: string;
  show?: string;
  base: string;
}) {
  const mode = show === "failed" || show === "done" ? show : "open";
  const [rows, settings] = await Promise.all([listDrafts(schoolId, courseIds, mode), getDraftSettings(schoolId)]);
  const now = Date.now();
  const claimerIds = [...new Set(rows.map((r) => r.d.claimedById ?? r.d.decidedById).filter(Boolean) as string[])];
  const people = claimerIds.length ? await db.select().from(users).where(inArray(users.id, claimerIds)) : [];
  const nameOf = (id: string | null) => (id ? (id === userId ? "You" : displayName(people.find((p) => p.id === id) ?? { firstName: "Someone", lastName: "" })) : "");
  // Questions a staff member has already answered by hand, so reviewers don't double up.
  const qIds = rows.map((r) => r.d.questionId);
  const replied = new Set(
    qIds.length
      ? (await db.select({ parentId: comments.parentId }).from(comments).where(and(inArray(comments.parentId, qIds), isNull(comments.deletedAt)))).map((c) => c.parentId)
      : [],
  );

  const filter = (v: string, label: string) => (
    <Link href={`${base}?show=${v}`} className={cx("rounded-full border px-3 py-1.5 text-[13px]", mode === v ? "border-ink bg-ink text-white" : "border-[#D4D1C7] bg-white")}>{label}</Link>
  );

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center gap-2">
        {filter("open", "Waiting")}{filter("failed", "Couldn't draft")}{filter("done", "Done")}
        {!settings.enabled && <span className="text-sm text-muted">Drafted replies are off. Turn them on under <Link href={schoolPath(slug, "/admin/ai")} className="text-[var(--accent)]">AI settings</Link>.</span>}
      </div>
      {rows.length === 0 && (
        <Empty title={mode === "open" ? "Nothing to review" : mode === "failed" ? "No failed drafts" : "Nothing reviewed yet"}>
          {mode === "open" ? "When a student starts a lesson discussion, an AI draft of a reply appears here for you to check." : ""}
        </Empty>
      )}
      {rows.map(({ d, q, asker, lesson, course }) => {
        const claimActive = d.status === "CLAIMED" && d.claimedAt && d.claimedAt.getTime() + settings.claimMinutes * 60_000 > now;
        const mine = d.status === "CLAIMED" && d.claimedById === userId;
        const lessonHref = schoolPath(slug, `/learn/${course.slug}/${lesson.id}?tab=discussion`);
        const html = d.draft ? markCitations(renderRich(d.draft)) : "";
        return (
          <Card key={d.id} id={`d-${d.id}`} className={cx("flex flex-col gap-3 p-5", mine && "border-[var(--accent)]")}>
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <p className="font-semibold">
                {displayName(asker)} <span className="font-normal text-muted">· {course.title} · <Link href={lessonHref} className="text-[var(--accent)] hover:underline">{lesson.title}</Link></span>
              </p>
              <span className="text-xs text-muted">{relative(q.createdAt)}</span>
            </div>
            <div className="rounded-lg bg-paper p-3 text-sm whitespace-pre-line">{q.body}</div>
            {replied.has(d.questionId) && mode === "open" && <Badge tone="blue" className="w-fit">Already has a reply in the discussion</Badge>}

            {d.status === "DRAFTING" && <p className="text-sm text-muted">Drafting a reply… refresh in a few seconds.</p>}
            {d.status === "FAILED" && (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#F3C9A6] bg-warn-soft p-3 text-sm text-warn-ink">
                <span>Couldn&apos;t draft: {d.error}</span>
                <form action={retryDraftAction}>
                  <input type="hidden" name="school" value={slug} />
                  <input type="hidden" name="draftId" value={d.id} />
                  <SubmitButton size="sm" variant="outline">Try again</SubmitButton>
                </form>
              </div>
            )}

            {d.draft && !mine && (
              <div className="rounded-lg border border-line-soft p-3">
                <p className="mb-1 text-xs font-semibold text-muted">
                  {d.status === "PUBLISHED" ? `Approved by ${nameOf(d.decidedById)}` : d.status === "REJECTED" ? `Rejected by ${nameOf(d.decidedById) || "staff"}` : "AI draft (only staff can see this)"}
                </p>
                <div className="prose-lesson text-sm [&_.cite]:ml-0.5 [&_.cite]:rounded [&_.cite]:bg-line-soft [&_.cite]:px-1 [&_.cite]:text-[10px]" dangerouslySetInnerHTML={{ __html: html }} />
              </div>
            )}

            {d.citations.length > 0 && (
              <details className="text-xs" open={mine}>
                <summary className="cursor-pointer text-muted">Sources the AI used ({d.citations.length})</summary>
                <ul className="mt-2 flex flex-col gap-1.5">
                  {d.citations.map((c) => {
                    const href = citationHref(c, slug, course.slug);
                    return (
                      <li key={c.label} className="rounded border border-line-soft p-2">
                        <strong>{c.label}</strong> {href ? <a href={href} target="_blank" rel="noopener noreferrer" className="text-[var(--accent)]">{c.title}</a> : c.title}
                        {c.page ? ` · page ${c.page}` : ""}
                        {c.staffOnly && <Badge tone="amber" className="ml-2 !py-0 text-[10px]">Staff only: removed before posting</Badge>}
                        <p className="mt-0.5 line-clamp-2 text-muted">{c.excerpt}</p>
                      </li>
                    );
                  })}
                </ul>
              </details>
            )}

            {/* Waiting for someone to pick it up, or someone else's claim ran out */}
            {(d.status === "READY" || (d.status === "CLAIMED" && !mine && !claimActive)) && (
              <form action={claimDraftAction}>
                <input type="hidden" name="school" value={slug} />
                <input type="hidden" name="draftId" value={d.id} />
                <SubmitButton>Review this draft</SubmitButton>
              </form>
            )}
            {d.status === "CLAIMED" && !mine && claimActive && (
              <p className="text-sm text-muted">
                {nameOf(d.claimedById)} is reviewing this (until {fmtTime(new Date(d.claimedAt!.getTime() + settings.claimMinutes * 60_000))}).
              </p>
            )}

            {mine && (
              <div className="flex flex-col gap-4 border-t border-line-soft pt-4">
                <form action={approveDraftAction} className="flex flex-col gap-2">
                  <input type="hidden" name="school" value={slug} />
                  <input type="hidden" name="draftId" value={d.id} />
                  <label htmlFor={`t-${d.id}`} className="text-sm font-semibold">Reply to post (edit as needed)</label>
                  <textarea id={`t-${d.id}`} name="text" rows={10} defaultValue={d.draft ?? ""} autoFocus={open === d.id} className={cx(inputCls, "font-mono text-[13px]")} />
                  <p className="text-xs text-muted">
                    Posted under your name, labelled &ldquo;Drafted with AI&rdquo;, with its sources. Markers for staff-only sources are removed automatically.
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <SubmitButton pendingText="Posting…">Approve and post</SubmitButton>
                  </div>
                </form>
                <details className="rounded-lg border border-line-soft p-3">
                  <summary className="cursor-pointer text-sm font-semibold">Reject the draft…</summary>
                  <form action={rejectDraftAction} className="mt-3 flex flex-col gap-2">
                    <input type="hidden" name="school" value={slug} />
                    <input type="hidden" name="draftId" value={d.id} />
                    <label htmlFor={`o-${d.id}`} className="text-sm">Your own answer (optional; leave empty to post nothing)</label>
                    <textarea id={`o-${d.id}`} name="own" rows={4} className={inputCls} />
                    <div className="flex flex-wrap gap-2">
                      <ConfirmButton variant="dark" size="md" message="Reject the AI draft? Your own answer, if you wrote one, will be posted instead.">Reject draft</ConfirmButton>
                    </div>
                  </form>
                </details>
                <form action={releaseDraftAction}>
                  <input type="hidden" name="school" value={slug} />
                  <input type="hidden" name="draftId" value={d.id} />
                  <LinkLikeSubmit className="text-sm">Release it for someone else</LinkLikeSubmit>
                </form>
              </div>
            )}
          </Card>
        );
      })}
    </div>
  );
}
