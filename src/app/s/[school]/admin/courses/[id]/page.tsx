import Link from "next/link";
import { asc, eq } from "drizzle-orm";
import {
  addLessonAction,
  addModuleAction,
  deleteAttachmentAction,
  deleteLessonAction,
  deleteModuleAction,
  deleteQuestionAction,
  moveLessonAction,
  moveModuleAction,
  renameModuleAction,
  saveQuestionAction,
  updateLessonAction,
} from "@/actions/courses";
import { db } from "@/db";
import { attachments, quizQuestions, type Lesson } from "@/db/schema";
import { ActionForm, ConfirmButton, SubmitButton } from "@/components/form";
import { Badge, Card, Checkbox, Field, LESSON_TYPE_LABEL, LESSON_TYPE_TONE, Select, TextArea, cx, inputCls } from "@/components/ui";
import { toLocalInput } from "@/lib/format";
import { getCourseOutline, type Outline } from "@/lib/learning";
import { schoolPath } from "@/lib/tenancy";
import { VIDEO_PROVIDERS } from "@/lib/video";
import { CourseHeader } from "./course-tabs";
import { loadEditableCourse } from "./load";

export const metadata = { title: "Course builder" };

const ADD_TYPES = [
  ["VIDEO", "Video"],
  ["TEXT", "Text"],
  ["PDF", "PDF"],
  ["FILE", "File"],
  ["QUIZ", "Quiz"],
  ["ASSIGNMENT", "Assignment"],
  ["LIVE", "Live class"],
] as const;

function lessonNote(l: Lesson) {
  if (l.type === "VIDEO") return l.videoUrl || l.fileKey ? "" : "No video yet";
  if ((l.type === "PDF" || l.type === "FILE") && !l.fileKey) return "No file yet";
  if (l.type === "LIVE") return l.liveStartsAt ? toLocalInput(l.liveStartsAt).replace("T", " ") : "Not scheduled";
  if (l.type === "QUIZ") return `pass ${l.passMark}%`;
  if (l.type === "ASSIGNMENT") return `out of ${l.maxPoints}`;
  return "";
}

const IconUp = () => <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden="true"><path d="M6 15l6-6 6 6" /></svg>;
const IconDown = () => <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden="true"><path d="M6 9l6 6 6-6" /></svg>;

export default async function Builder({ params, searchParams }: { params: Promise<{ school: string; id: string }>; searchParams: Promise<{ lesson?: string }> }) {
  const { school: slug, id } = await params;
  const { lesson: selectedId } = await searchParams;
  const { course } = await loadEditableCourse(slug, id);
  const outline = await getCourseOutline(course.id);
  const selected = outline.flatMap((m) => m.lessons).find((l) => l.id === selectedId) ?? null;
  const base = schoolPath(slug, `/admin/courses/${course.id}`);

  return (
    <>
      <CourseHeader slug={slug} course={course} active="curriculum" />
      <div className="flex flex-wrap items-start gap-5">
        <div className="flex min-w-0 flex-[3_1_440px] flex-col gap-3.5">
          {outline.map((m, mi) => (
            <section key={m.id} className="overflow-hidden rounded-xl border border-line bg-white">
              <div className="flex flex-wrap items-center gap-2 border-b border-line-soft bg-[#FAF9F6] px-4 py-3">
                <form action={renameModuleAction} className="flex min-w-0 grow items-center gap-2">
                  <input type="hidden" name="moduleId" value={m.id} />
                  <label htmlFor={`m-${m.id}`} className="sr-only">Module title</label>
                  <input id={`m-${m.id}`} name="title" defaultValue={m.title} className="min-w-0 grow rounded-md border border-transparent bg-transparent px-1.5 py-1 font-display font-semibold hover:border-line focus:border-[var(--accent)] focus:bg-white focus:outline-none" />
                  <button className="text-xs font-semibold text-[var(--accent)]">Save</button>
                </form>
                <span className="text-[13px] text-muted">{m.lessons.length} lesson{m.lessons.length === 1 ? "" : "s"}</span>
                <form action={moveModuleAction} className="flex">
                  <input type="hidden" name="moduleId" value={m.id} />
                  <button name="dir" value="up" disabled={mi === 0} aria-label="Move module up" className="rounded p-1.5 hover:bg-line-soft disabled:opacity-30"><IconUp /></button>
                  <button name="dir" value="down" disabled={mi === outline.length - 1} aria-label="Move module down" className="rounded p-1.5 hover:bg-line-soft disabled:opacity-30"><IconDown /></button>
                </form>
                <form action={deleteModuleAction}>
                  <input type="hidden" name="moduleId" value={m.id} />
                  <ConfirmButton variant="ghost" message={`Delete “${m.title}” and its ${m.lessons.length} lessons? This can't be undone.`}>Delete</ConfirmButton>
                </form>
              </div>
              {m.lessons.map((l, li) => (
                <div key={l.id} className={cx("flex items-center gap-3 border-b border-[#F1EFEA] px-4 py-2.5", l.id === selectedId ? "bg-brand-soft" : "bg-white")}>
                  <form action={moveLessonAction} className="flex flex-col">
                    <input type="hidden" name="lessonId" value={l.id} />
                    <button name="dir" value="up" disabled={li === 0} aria-label={`Move ${l.title} up`} className="rounded text-muted hover:text-ink disabled:opacity-25"><IconUp /></button>
                    <button name="dir" value="down" disabled={li === m.lessons.length - 1} aria-label={`Move ${l.title} down`} className="rounded text-muted hover:text-ink disabled:opacity-25"><IconDown /></button>
                  </form>
                  <Badge tone={LESSON_TYPE_TONE[l.type]} className="w-[84px] justify-center !rounded-md !py-0.5 text-[11px]">{LESSON_TYPE_LABEL[l.type]}</Badge>
                  <Link href={`${base}?lesson=${l.id}`} scroll={false} className="grow text-sm hover:underline">{l.title}</Link>
                  {l.isPreview && <Badge tone="blue" className="!py-0.5 text-[11px]">Preview</Badge>}
                  <span className="text-xs text-muted">{lessonNote(l)}</span>
                </div>
              ))}
              <div className="flex flex-wrap gap-2 px-4 py-3">
                {ADD_TYPES.map(([t, label]) => (
                  <form key={t} action={addLessonAction}>
                    <input type="hidden" name="moduleId" value={m.id} />
                    <input type="hidden" name="type" value={t} />
                    <button className="rounded-lg border border-dashed border-[#B9B6AC] px-3 py-1.5 text-[13px] hover:border-[var(--accent)] hover:text-[var(--accent)]">+ {label}</button>
                  </form>
                ))}
              </div>
            </section>
          ))}
          <form action={addModuleAction} className="flex gap-2">
            <input type="hidden" name="courseId" value={course.id} />
            <label htmlFor="new-module" className="sr-only">New module title</label>
            <input id="new-module" name="title" placeholder={`Module ${outline.length + 1}`} className={inputCls} />
            <SubmitButton variant="outline">+ Add module</SubmitButton>
          </form>
        </div>

        <aside className="sticky top-4 min-w-0 flex-[2_1_320px]">
          {selected ? (
            <LessonEditor lesson={selected} outline={outline} base={base} />
          ) : (
            <Card className="p-6 text-sm text-muted">
              <p className="mb-2 font-display text-base font-semibold text-ink">Building your course</p>
              <p>Add lessons with the buttons under each module, then click a lesson to edit it here. Students see lessons in this order.</p>
              <p className="mt-3">Text and notes use Markdown: <code>**bold**</code>, <code># Heading</code>, <code>- list</code>, <code>[link](https://…)</code>.</p>
            </Card>
          )}
        </aside>
      </div>
    </>
  );
}

async function LessonEditor({ lesson: l, outline, base }: { lesson: Lesson; outline: Outline; base: string }) {
  const files = await db.select().from(attachments).where(eq(attachments.lessonId, l.id)).orderBy(asc(attachments.createdAt));
  const questions = l.type === "QUIZ" ? await db.select().from(quizQuestions).where(eq(quizQuestions.lessonId, l.id)).orderBy(asc(quizQuestions.position)) : [];
  return (
    <div className="flex flex-col gap-4">
      <Card className="p-5">
        <div className="mb-4 flex items-center justify-between gap-2">
          <h2 className="text-[17px] font-semibold">Edit {LESSON_TYPE_LABEL[l.type].toLowerCase()} lesson</h2>
          <Link href={base} scroll={false} className="text-sm text-muted">Close</Link>
        </div>
        <ActionForm key={l.id} action={updateLessonAction} className="flex flex-col gap-3.5">
          <input type="hidden" name="lessonId" value={l.id} />
          <Field label="Title" name="title" defaultValue={l.title} required />

          {l.type === "VIDEO" && (
            <>
              <Select label="Video source" name="videoProvider" defaultValue={l.videoProvider ?? "YOUTUBE"} options={VIDEO_PROVIDERS.map((v) => ({ value: v.value, label: v.label }))} />
              <Field label="Video link" name="videoUrl" defaultValue={l.videoUrl ?? ""} placeholder="https://youtu.be/…" hint="Paste the share link for YouTube, Vimeo or a Bunny Stream embed link." />
              <Field label={l.fileKey ? "Replace uploaded video" : "Or upload a video (MP4/WebM)"} name="file" type="file" accept="video/mp4,video/webm" hint={l.fileKey ? `Current file: ${l.fileName}. Set the source to “Uploaded video file” to use it.` : "Choose “Uploaded video file” as the source to play it."} />
            </>
          )}
          {(l.type === "PDF" || l.type === "FILE") && (
            <Field label={l.fileKey ? "Replace file" : l.type === "PDF" ? "PDF file" : "File"} name="file" type="file" accept={l.type === "PDF" ? "application/pdf" : undefined} hint={l.fileKey ? `Current: ${l.fileName}` : undefined} />
          )}
          {l.type === "QUIZ" && (
            <div className="grid grid-cols-2 gap-3">
              <Field label="Pass mark (%)" name="passMark" type="number" min={0} max={100} defaultValue={l.passMark} />
              <Field label="Attempts allowed" name="maxAttempts" type="number" min={1} defaultValue={l.maxAttempts ?? ""} placeholder="Unlimited" />
            </div>
          )}
          {l.type === "ASSIGNMENT" && <Field label="Marked out of" name="maxPoints" type="number" min={1} max={1000} defaultValue={l.maxPoints} />}
          {l.type === "LIVE" && (
            <>
              <div className="grid grid-cols-2 gap-3">
                <Field label="Starts" name="liveStartsAt" type="datetime-local" defaultValue={toLocalInput(l.liveStartsAt)} />
                <Field label="Length (minutes)" name="liveDurationMin" type="number" min={5} defaultValue={l.liveDurationMin ?? 60} />
              </div>
              <Field label="Meeting link" name="liveUrl" defaultValue={l.liveUrl ?? ""} placeholder="https://meet.google.com/… or Zoom / Jitsi link" hint="Only students with active access see the link." />
            </>
          )}

          <TextArea
            label={l.type === "TEXT" ? "Lesson content (Markdown)" : l.type === "ASSIGNMENT" ? "Assignment brief (Markdown)" : l.type === "QUIZ" ? "Instructions (optional)" : "Lesson notes (Markdown, optional)"}
            name="body"
            rows={l.type === "TEXT" || l.type === "ASSIGNMENT" ? 10 : 4}
            defaultValue={l.body ?? ""}
          />
          <Field label="Add downloadable resources" name="attachments" type="file" multiple />
          <Checkbox name="isPreview" defaultChecked={l.isPreview} label="Free preview (visible without a code)" />
          <Checkbox name="discussionEnabled" defaultChecked={l.discussionEnabled} label="Discussion open" />
          <SubmitButton pendingText="Saving…">Save lesson</SubmitButton>
        </ActionForm>

        {files.length > 0 && (
          <div className="mt-4 flex flex-col gap-1.5">
            <p className="text-sm font-semibold">Resources</p>
            {files.map((f) => (
              <form key={f.id} action={deleteAttachmentAction} className="flex items-center justify-between rounded-lg border border-line-soft px-3 py-2 text-[13px]">
                <input type="hidden" name="attachmentId" value={f.id} />
                <span className="truncate">{f.name} <span className="text-muted">· {Math.ceil(f.size / 1024)} KB</span></span>
                <button className="text-danger">Remove</button>
              </form>
            ))}
          </div>
        )}

        <div className="mt-5 flex flex-wrap items-center gap-2 border-t border-line-soft pt-4">
          {outline.length > 1 && (
            <form action={moveLessonAction} className="flex items-center gap-2">
              <input type="hidden" name="lessonId" value={l.id} />
              <label htmlFor="toModule" className="text-[13px] text-muted">Move to</label>
              <select id="toModule" name="toModule" className="rounded-md border border-line px-2 py-1.5 text-[13px]" defaultValue={l.moduleId}>
                {outline.map((m) => <option key={m.id} value={m.id}>{m.title}</option>)}
              </select>
              <button className="text-[13px] font-semibold text-[var(--accent)]">Move</button>
            </form>
          )}
          <form action={deleteLessonAction} className="ml-auto">
            <input type="hidden" name="lessonId" value={l.id} />
            <ConfirmButton message="Delete this lesson, its files and any student progress on it?">Delete lesson</ConfirmButton>
          </form>
        </div>
      </Card>

      {l.type === "QUIZ" && (
        <Card className="flex flex-col gap-4 p-5">
          <h2 className="text-[17px] font-semibold">Questions ({questions.length})</h2>
          {questions.map((q, i) => (
            <details key={q.id} className="rounded-lg border border-line-soft">
              <summary className="cursor-pointer px-3 py-2.5 text-sm"><strong>{i + 1}.</strong> {q.prompt}</summary>
              <div className="border-t border-line-soft p-3">
                <QuestionForm lessonId={l.id} q={q} />
                <form action={deleteQuestionAction} className="mt-2">
                  <input type="hidden" name="questionId" value={q.id} />
                  <ConfirmButton variant="ghost" message="Delete this question?">Delete question</ConfirmButton>
                </form>
              </div>
            </details>
          ))}
          <div className="rounded-lg border border-dashed border-[#B9B6AC] p-3">
            <p className="mb-2 text-sm font-semibold">Add a question</p>
            <QuestionForm lessonId={l.id} />
          </div>
        </Card>
      )}
    </div>
  );
}

function QuestionForm({ lessonId, q }: { lessonId: string; q?: { id: string; prompt: string; options: { text: string; correct: boolean }[] } }) {
  const slots = Array.from({ length: 5 }, (_, i) => q?.options[i] ?? { text: "", correct: i === 0 && !q });
  return (
    <ActionForm action={saveQuestionAction} resetOnSuccess={!q} className="flex flex-col gap-2.5">
      <input type="hidden" name="lessonId" value={lessonId} />
      {q && <input type="hidden" name="questionId" value={q.id} />}
      <label htmlFor={`p-${q?.id ?? "new"}`} className="sr-only">Question</label>
      <textarea id={`p-${q?.id ?? "new"}`} name="prompt" rows={2} required placeholder="Question" defaultValue={q?.prompt} className={inputCls} />
      <p className="text-xs text-muted">Answers: select the correct one. Leave extra rows empty.</p>
      {slots.map((o, i) => (
        <div key={i} className="flex items-center gap-2">
          <input type="radio" name="correct" value={i} defaultChecked={o.correct} aria-label={`Answer ${i + 1} is correct`} className="accent-[var(--accent)]" />
          <input name="option" defaultValue={o.text} placeholder={`Answer ${i + 1}`} aria-label={`Answer ${i + 1}`} className={`${inputCls} !py-1.5 text-sm`} />
        </div>
      ))}
      <div><SubmitButton size="sm" variant="dark">{q ? "Update question" : "Add question"}</SubmitButton></div>
    </ActionForm>
  );
}
