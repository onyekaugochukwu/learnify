import { and, desc, eq, isNull, or, sql } from "drizzle-orm";
import { addKbSourceAction, deleteKbDocumentAction, reindexCourseAction } from "@/actions/ai";
import { db } from "@/db";
import { kbChunks, kbDocuments } from "@/db/schema";
import { ActionForm, ConfirmButton, SubmitButton } from "@/components/form";
import { Badge, Card, Checkbox, Field, TextArea, btn, cx, inputCls } from "@/components/ui";
import { relative } from "@/lib/format";
import { citationLabel, searchKb } from "@/lib/kb/search";
import { fileUrl } from "@/lib/storage";
import { isAdminRole, schoolPath } from "@/lib/tenancy";
import { CourseHeader } from "../course-tabs";
import { loadEditableCourse } from "../load";

export const metadata = { title: "Knowledge base" };

const TYPE_LABEL: Record<string, string> = { lesson: "Lesson", course: "Course page", text: "Text", pdf: "PDF", url: "Web page", transcript: "Transcript" };

export default async function KnowledgePage({ params, searchParams }: { params: Promise<{ school: string; id: string }>; searchParams: Promise<{ q?: string; add?: string }> }) {
  const { school: slug, id } = await params;
  const { q, add = "text" } = await searchParams;
  const { course, school, role } = await loadEditableCourse(slug, id);
  const admin = isAdminRole(role);
  const docs = await db
    .select({
      d: kbDocuments,
      embedded: sql<number>`count(${kbChunks.id}) filter (where ${kbChunks.embeddingModel} is not null)`,
    })
    .from(kbDocuments)
    .leftJoin(kbChunks, eq(kbChunks.documentId, kbDocuments.id))
    .where(and(eq(kbDocuments.schoolId, school.id), or(eq(kbDocuments.courseId, course.id), isNull(kbDocuments.courseId))))
    .groupBy(kbDocuments.id)
    .orderBy(desc(sql`${kbDocuments.lessonId} is not null`), kbDocuments.title);
  const results = q ? await searchKb(q, { schoolId: school.id, courseId: course.id, includeStaffOnly: true }, 8) : [];
  const base = schoolPath(slug, `/admin/courses/${course.id}/knowledge`);

  const lessonDocs = docs.filter((x) => x.d.lessonId || x.d.sourceType === "course");
  const extra = docs.filter((x) => !x.d.lessonId && x.d.sourceType !== "course");

  return (
    <>
      <CourseHeader slug={slug} course={course} active="knowledge" />
      <p className="text-[15px] text-muted">
        What the AI tutor and drafted replies answer from. Lessons are added automatically and updated whenever you save them.
        Add anything else students ask about: slides, handouts, reading lists, lecture transcripts.
      </p>

      <Card className="p-5">
        <form className="flex flex-wrap gap-2" action={base}>
          <label htmlFor="q" className="sr-only">Try a question</label>
          <input id="q" name="q" defaultValue={q} placeholder="Try a question a student might ask" className={`${inputCls} !w-auto min-w-0 grow`} />
          <button className={btn("dark")}>Search</button>
        </form>
        {q && (
          <div className="mt-4 flex flex-col gap-2.5">
            <p className="text-sm text-muted">{results.length ? `The ${results.length} passages the AI would read, best first:` : "Nothing matched. Try other words, or add a source that covers this."}</p>
            {results.map((r, i) => (
              <div key={r.chunkId} className="rounded-lg border border-line-soft p-3 text-sm">
                <div className="mb-1 flex flex-wrap items-center gap-2">
                  <span className="font-semibold">{i + 1}. {citationLabel(r)}</span>
                  {r.staffOnly && <Badge tone="amber" className="!py-0.5 text-[11px]">Staff only</Badge>}
                  <span className="ml-auto text-xs text-muted">
                    {r.keywordRank ? `keyword #${r.keywordRank}` : "no keyword match"}
                    {r.vectorScore !== undefined ? ` · meaning ${r.vectorScore.toFixed(2)}` : ""}
                  </span>
                </div>
                <p className="line-clamp-4 whitespace-pre-line text-body">{r.text}</p>
              </div>
            ))}
          </div>
        )}
      </Card>

      <section className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-lg font-semibold">From your lessons ({lessonDocs.length})</h2>
          <form action={reindexCourseAction}>
            <input type="hidden" name="school" value={slug} />
            <input type="hidden" name="courseId" value={course.id} />
            <SubmitButton variant="outline" size="sm" pendingText="Re-indexing…">Re-index all lessons</SubmitButton>
          </form>
        </div>
        <Card className="px-5">
          {lessonDocs.length === 0 && <p className="py-4 text-sm text-muted">Nothing yet. Lessons appear here when you save them with some text, notes or a PDF.</p>}
          {lessonDocs.map(({ d, embedded }) => (
            <div key={d.id} className="flex flex-wrap items-center gap-3 border-b border-line-soft py-2.5 text-sm last:border-0">
              <Badge tone="grey" className="!py-0.5 text-[11px]">{TYPE_LABEL[d.sourceType]}</Badge>
              <span className="grow">{d.title.replace(`${course.title} › `, "")}</span>
              <span className="text-xs text-muted">{d.chunkCount} passage{d.chunkCount === 1 ? "" : "s"}{Number(embedded) < d.chunkCount ? ` · ${Number(embedded)} embedded` : ""} · {relative(d.updatedAt)}</span>
            </div>
          ))}
        </Card>
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="text-lg font-semibold">Other sources ({extra.length})</h2>
        {extra.length > 0 && (
          <Card className="px-5">
            {extra.map(({ d, embedded }) => (
              <div key={d.id} className="flex flex-wrap items-center gap-3 border-b border-line-soft py-2.5 text-sm last:border-0">
                <Badge tone="purple" className="!py-0.5 text-[11px]">{TYPE_LABEL[d.sourceType] ?? d.sourceType}</Badge>
                <span className="min-w-0 grow">
                  {d.fileKey ? <a href={fileUrl(d.fileKey)!} className="hover:underline">{d.title}</a> : d.sourceUrl ? <a href={d.sourceUrl} target="_blank" rel="noopener noreferrer" className="hover:underline">{d.title}</a> : d.title}
                </span>
                {d.courseId === null && <Badge tone="blue" className="!py-0.5 text-[11px]">All courses</Badge>}
                {d.staffOnly && <Badge tone="amber" className="!py-0.5 text-[11px]">Staff only</Badge>}
                <span className="text-xs text-muted">{d.chunkCount} passage{d.chunkCount === 1 ? "" : "s"}{Number(embedded) < d.chunkCount ? ` · ${Number(embedded)} embedded` : ""}</span>
                {(d.courseId !== null || admin) && (
                  <form action={deleteKbDocumentAction}>
                    <input type="hidden" name="school" value={slug} />
                    <input type="hidden" name="courseId" value={course.id} />
                    <input type="hidden" name="documentId" value={d.id} />
                    <ConfirmButton variant="ghost" message={`Remove “${d.title}” from the knowledge base?`}>Remove</ConfirmButton>
                  </form>
                )}
              </div>
            ))}
          </Card>
        )}

        <Card className="p-5">
          <h3 className="mb-3 font-semibold">Add a source</h3>
          <div role="tablist" className="mb-4 flex flex-wrap gap-1 border-b border-line">
            {[
              ["text", "Paste text"],
              ["pdf", "PDF"],
              ["url", "Web page"],
              ["transcript", "Transcript (.vtt / .srt)"],
            ].map(([k, label]) => (
              <a key={k} role="tab" aria-selected={add === k} href={`${base}?add=${k}`} className={cx("px-3 py-2 text-sm", add === k ? "border-b-2 border-[var(--accent)] font-semibold" : "text-muted")}>
                {label}
              </a>
            ))}
          </div>
          <ActionForm key={add} action={addKbSourceAction} resetOnSuccess className="flex flex-col gap-3.5">
            <input type="hidden" name="school" value={slug} />
            <input type="hidden" name="courseId" value={course.id} />
            <input type="hidden" name="type" value={add} />
            <Field label={add === "text" ? "Title" : "Title (optional)"} name="title" required={add === "text"} />
            {add === "text" && <TextArea label="Text" name="text" rows={8} required hint="Notes, FAQs, a reading. Markdown is fine." />}
            {add === "pdf" && <Field label="PDF file" name="file" type="file" accept="application/pdf" required hint="Text is read page by page, so answers can cite the page. Scanned PDFs without text can't be read." />}
            {add === "url" && <Field label="Web address" name="url" type="url" required placeholder="https://…" hint="The page's text is saved now; it doesn't update by itself." />}
            {add === "transcript" && <Field label="Transcript file" name="file" type="file" accept=".vtt,.srt,text/vtt" required hint="Zoom, Meet and YouTube can all export .vtt captions. Answers cite the time in the recording." />}
            <Checkbox name="staffOnly" label={<><strong>Staff only</strong>: use it for drafted replies, never show or quote it to students (answer keys, marking notes)</>} />
            {admin && <Checkbox name="shared" label="Share with every course in this school (e.g. school policies, how to get a code)" />}
            <div><SubmitButton pendingText="Reading…">Add to knowledge base</SubmitButton></div>
          </ActionForm>
        </Card>
      </section>
    </>
  );
}
