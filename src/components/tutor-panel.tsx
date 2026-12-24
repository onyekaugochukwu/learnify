"use client";

import "katex/dist/katex.min.css";
import { useEffect, useRef, useState, useTransition } from "react";
import { askTutorAction, escalateAction } from "@/actions/tutor";
import type { TutorView } from "@/lib/ai/tutor-view";
import { btn, cx, inputCls } from "./ui";

const Sparkle = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
    <path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z" />
    <path d="M12 8.5v.01M12 15.5v.01M8.5 12h.01M15.5 12h.01" strokeLinecap="round" strokeWidth="2.6" />
  </svg>
);

/** The private AI tutor: a drawer in the lesson player, one chat per student per course. */
export function TutorPanel({
  courseId,
  lessonId,
  name,
  initial,
  remaining,
  dailyLimit,
  startOpen = false,
}: {
  courseId: string;
  lessonId: string;
  name: string;
  initial: TutorView[];
  remaining: number | null;
  dailyLimit: number;
  startOpen?: boolean;
}) {
  const [open, setOpen] = useState(startOpen);
  const [messages, setMessages] = useState(initial);
  const [left, setLeft] = useState(remaining);
  const [text, setText] = useState("");
  const [notice, setNotice] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const end = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (open) {
      end.current?.scrollIntoView({ block: "end" });
      box.current?.focus();
    }
  }, [open, messages.length, pending]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  const send = () => {
    const q = text.trim();
    if (!q || pending) return;
    setNotice(null);
    setText("");
    const temp: TutorView = { id: `tmp-${Date.now()}`, replyTo: null, role: "student", html: q.replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[c]!).replace(/\n/g, "<br>"), authorName: null, createdAt: new Date().toISOString(), escalation: null, citations: [] };
    setMessages((m) => [...m, temp]);
    start(async () => {
      const r = await askTutorAction({ courseId, lessonId, question: q });
      if (r.error) {
        setMessages((m) => m.filter((x) => x.id !== temp.id));
        setText(q);
        setNotice(r.error);
        return;
      }
      setMessages((m) => [...m.filter((x) => x.id !== temp.id), ...(r.messages ?? [])]);
      if (r.notice) setNotice(r.notice);
      if (r.remaining !== undefined) setLeft(r.remaining);
    });
  };

  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className={btn("primary", "sm")} aria-haspopup="dialog" aria-expanded={open}>
        <Sparkle /> Ask {name}
      </button>
      {open && (
        <div className="fixed inset-0 z-40 flex justify-end bg-black/25" onClick={() => setOpen(false)}>
          <aside
            role="dialog"
            aria-modal="true"
            aria-label={name}
            onClick={(e) => e.stopPropagation()}
            className="flex h-full w-full max-w-[460px] flex-col bg-white shadow-2xl"
          >
            <header className="flex items-center gap-3 border-b border-line px-5 py-4">
              <span className="flex h-9 w-9 items-center justify-center rounded-full bg-[var(--accent)] text-white"><Sparkle /></span>
              <div className="min-w-0 grow">
                <p className="font-display font-semibold">{name}</p>
                <p className="text-xs text-muted">
                  Answers from this course&apos;s material
                  {left !== null && dailyLimit > 0 ? ` · ${left} of ${dailyLimit} answers left today` : ""}
                </p>
              </div>
              <button type="button" onClick={() => setOpen(false)} aria-label="Close" className="rounded-lg p-2 text-muted hover:bg-paper">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg>
              </button>
            </header>

            <div className="grow overflow-y-auto px-5 py-4" aria-live="polite">
              {messages.length === 0 && (
                <div className="rounded-xl bg-paper p-4 text-sm leading-relaxed text-body">
                  <p className="mb-2 font-semibold text-ink">Ask anything about this course.</p>
                  <p>I answer from the lessons and course material and show where each answer comes from. I&apos;m an AI, so I can be wrong: use <strong>Ask my instructor</strong> on any answer to have a person check it.</p>
                  <p className="mt-2 text-xs text-muted">Your instructors can read this chat.</p>
                </div>
              )}
              <div className="flex flex-col gap-4">
                {messages.map((m) => (
                  <Message key={m.id} m={m} name={name} onEscalated={(id) => setMessages((all) => all.map((x) => (x.id === id ? { ...x, escalation: "OPEN" } : x)))} />
                ))}
                {pending && (
                  <div className="flex items-center gap-2 text-sm text-muted">
                    <span className="inline-flex gap-1" aria-hidden="true">
                      <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-muted" />
                      <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-muted [animation-delay:150ms]" />
                      <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-muted [animation-delay:300ms]" />
                    </span>
                    {name} is reading the course material…
                  </div>
                )}
                <div ref={end} />
              </div>
            </div>

            <div className="border-t border-line p-4">
              {notice && <p role="status" className="mb-3 rounded-lg bg-warn-soft px-3 py-2 text-sm text-warn-ink">{notice}</p>}
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  send();
                }}
                className="flex items-end gap-2"
              >
                <label htmlFor="tutor-q" className="sr-only">Your question</label>
                <textarea
                  id="tutor-q"
                  ref={box}
                  rows={2}
                  value={text}
                  maxLength={2000}
                  onChange={(e) => setText(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !e.shiftKey) {
                      e.preventDefault();
                      send();
                    }
                  }}
                  placeholder="Ask about this lesson…"
                  className={cx(inputCls, "resize-none")}
                />
                <button type="submit" disabled={pending || !text.trim()} className={btn("primary")}>Send</button>
              </form>
              <p className="mt-2 text-[11px] text-muted">Enter to send · Shift+Enter for a new line</p>
            </div>
          </aside>
        </div>
      )}
    </>
  );
}

function Message({ m, name, onEscalated }: { m: TutorView; name: string; onEscalated: (id: string) => void }) {
  const [asking, setAsking] = useState(false);
  const [note, setNote] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [pending, start] = useTransition();

  if (m.role === "student")
    return (
      <div className="ml-10 self-end rounded-2xl rounded-br-md bg-[var(--accent)] px-4 py-2.5 text-sm text-white" dangerouslySetInnerHTML={{ __html: m.html }} />
    );

  return (
    <div className="flex flex-col gap-2">
      <p className="text-xs font-semibold text-muted">
        {m.role === "tutor" ? `${name} · AI answer, not checked by your instructor` : `${m.authorName ?? "Your instructor"} · instructor`}
      </p>
      {m.replyTo && <p className="border-l-2 border-line pl-2 text-xs text-muted">Re: {m.replyTo}</p>}
      <div
        className={cx("prose-lesson rounded-2xl rounded-tl-md px-4 py-3 text-sm [&_.cite]:ml-0.5 [&_.cite]:rounded [&_.cite]:bg-line-soft [&_.cite]:px-1 [&_.cite]:text-[10px] [&_.cite]:font-semibold [&_.cite]:text-muted", m.role === "staff" ? "border border-[#BFDDD5] bg-brand-soft" : "bg-paper")}
        dangerouslySetInnerHTML={{ __html: m.html }}
      />
      {m.citations.length > 0 && (
        <details className="text-xs">
          <summary className="cursor-pointer text-muted">Sources ({m.citations.length})</summary>
          <ul className="mt-2 flex flex-col gap-2">
            {m.citations.map((c) => (
              <li key={c.label} className="rounded-lg border border-line-soft p-2">
                <span className="mr-1 font-semibold">{c.label}</span>
                {c.href ? (
                  <a href={c.href} target={c.web || c.href.startsWith("/api/") ? "_blank" : undefined} rel="noopener noreferrer" className="font-semibold text-[var(--accent)] hover:underline">
                    {c.title}
                  </a>
                ) : (
                  <span className="font-semibold">{c.title}</span>
                )}
                {c.where && <span className="text-muted"> · {c.where}</span>}
                <p className="mt-1 line-clamp-3 text-muted">{c.excerpt}</p>
              </li>
            ))}
          </ul>
        </details>
      )}
      {m.role === "tutor" &&
        (m.escalation ? (
          <p className="text-xs font-semibold text-[#0B5A4D]">{m.escalation === "OPEN" ? "✓ Sent to your instructor. Their reply will appear here." : "✓ Your instructor has looked at this."}</p>
        ) : asking ? (
          <div className="flex flex-col gap-2 rounded-lg border border-line p-3">
            <label htmlFor={`note-${m.id}`} className="text-xs font-semibold">What&apos;s still unclear? (optional)</label>
            <textarea id={`note-${m.id}`} rows={2} value={note} onChange={(e) => setNote(e.target.value)} maxLength={1000} className={cx(inputCls, "text-sm")} />
            {err && <p className="text-xs text-warn-ink">{err}</p>}
            <div className="flex gap-2">
              <button
                type="button"
                disabled={pending}
                onClick={() =>
                  start(async () => {
                    const r = await escalateAction({ answerId: m.id, note });
                    if (r.error) setErr(r.error);
                    else onEscalated(m.id);
                  })
                }
                className={btn("dark", "sm")}
              >
                {pending ? "Sending…" : "Send to my instructor"}
              </button>
              <button type="button" onClick={() => setAsking(false)} className={btn("ghost", "sm")}>Cancel</button>
            </div>
          </div>
        ) : (
          <button type="button" onClick={() => setAsking(true)} className="self-start text-xs font-semibold text-[var(--accent)] hover:underline">
            Ask my instructor
          </button>
        ))}
    </div>
  );
}
