"use client";

import dynamic from "next/dynamic";
import { Fragment, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactElement } from "react";
import { realtimeSocket } from "@/lib/huddle/socket";
import { hintParts, isBase64, safeHtml, stripAnsi } from "@/lib/pair/output";
import { ENGINE_LABEL, LANG_LABEL, PairSession, personColor, type PairConfig, type PairLang, type PairOutput, type PairState, type SqlEngine } from "@/lib/pair/session";
import { btn, cx } from "../ui";

const PairEditor = dynamic(() => import("./pair-editor"), { ssr: false, loading: () => <p className="p-4 text-sm text-muted">Loading the editor…</p> });
const LAST_LANG = "learnify.codealong.lang";

const CodeIcon = ({ size = 16 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M8 6l-6 6 6 6M16 6l6 6-6 6" />
  </svg>
);

type Table = { columns: { name: string; type?: string }[]; rows: unknown[][]; totalRows: number; truncated: boolean };

function ResultTable({ table }: { table: Table }) {
  return (
    <div className="my-1.5 overflow-x-auto rounded-lg border border-line">
      <table className="w-full border-collapse text-[13px]">
        <thead className="bg-paper">
          <tr>
            {table.columns.map((c, i) => (
              <th key={i} className="border-b border-line px-2.5 py-1.5 text-left font-semibold">
                {c.name}
                {c.type ? <small className="ml-1 font-normal text-muted">{c.type}</small> : null}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {table.rows.map((row, ri) => (
            <tr key={ri} className="odd:bg-white even:bg-[#FCFBF8]">
              {row.map((cell, ci) => (
                <td key={ci} className={cx("border-b border-line-soft px-2.5 py-1 font-mono", cell === null && "text-muted italic", typeof cell === "number" && "text-right")}>
                  {cell === null ? "NULL" : String(cell)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      <p className="bg-paper px-2.5 py-1 text-xs text-muted">{table.truncated ? `Showing ${table.rows.length} of ${table.totalRows} rows` : `${table.totalRows} ${table.totalRows === 1 ? "row" : "rows"}`}</p>
    </div>
  );
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function Display({ data, hint }: { data: Record<string, any>; hint: boolean }) {
  const html = useMemo(() => (typeof data["text/html"] === "string" ? safeHtml(data["text/html"]) : ""), [data]);
  if (data["application/vnd.pair.table+json"]) return <ResultTable table={data["application/vnd.pair.table+json"]} />;
  if (isBase64(data["image/png"])) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img className="my-1.5 max-w-full rounded-lg border border-line bg-white" src={`data:image/png;base64,${data["image/png"]}`} alt="Plot" />;
  }
  const text = data["text/markdown"] ?? data["text/plain"];
  if (hint && typeof text === "string") {
    return (
      <p className="my-1.5 rounded-lg border border-[#F2D8A7] bg-[#FFF8EA] px-3 py-2 text-[13px]">
        <span className="mr-1 font-semibold">Hint:</span>
        {hintParts(text).map((p, i) => (p.kind === "code" ? <code key={i} className="rounded bg-white px-1 font-mono">{p.text}</code> : p.kind === "bold" ? <strong key={i}>{p.text}</strong> : <Fragment key={i}>{p.text}</Fragment>))}
      </p>
    );
  }
  if (html) return <div className="pair-html my-1.5 overflow-x-auto text-[13px]" dangerouslySetInnerHTML={{ __html: html }} />;
  return typeof text === "string" ? <pre className="font-mono text-[13px] whitespace-pre-wrap">{stripAnsi(text)}</pre> : null;
}

function InputBox({ prompt, disabled, onAnswer }: { prompt: string; disabled: boolean; onAnswer: (text: string | null) => void }) {
  const [value, setValue] = useState("");
  return (
    <form
      className="my-1.5 flex items-end gap-2 rounded-lg border border-[var(--accent)]/40 bg-brand-soft p-2"
      onSubmit={(e) => {
        e.preventDefault();
        onAnswer(value);
      }}
    >
      <label className="grow text-[13px]">
        <span className="mb-1 block font-semibold">{prompt.trim() || "The code is asking for input"}</span>
        <input autoFocus disabled={disabled} value={value} onChange={(e) => setValue(e.target.value)} placeholder={disabled ? "Staff will answer" : "Type an answer"} className="w-full rounded-md border border-line bg-white px-2 py-1.5 font-mono text-sm" data-testid="pair-input" />
      </label>
      <button className={btn("primary", "sm")} type="submit" disabled={disabled}>
        Send
      </button>
    </form>
  );
}

function Output({ outputs, session, nameOf }: { outputs: PairOutput[]; session: PairSession; nameOf: (id: string, fallback?: string) => string }) {
  const end = useRef<HTMLDivElement>(null);
  const done = useMemo(() => new Set(outputs.filter((o) => o.msg.type === "done").map((o) => o.msg.id)), [outputs]);
  const answered = useMemo(() => new Set(outputs.filter((o) => o.msg.type === "answer").map((o) => `${o.msg.id}|${o.msg.inputId}`)), [outputs]);
  useEffect(() => {
    end.current?.scrollIntoView({ block: "end" });
  }, [outputs.length]);

  if (!outputs.length) return <p className="p-4 text-sm text-muted">Press Run (or Ctrl+Enter) and the output shows here for everyone.</p>;
  // Text that arrives in pieces is joined, so a printed line isn't split across boxes.
  const items: { key: number; node: ReactElement }[] = [];
  let stream: { name: string; text: string; key: number } | null = null;
  const flush = () => {
    if (!stream) return;
    items.push({ key: stream.key, node: <pre className={cx("font-mono text-[13px] whitespace-pre-wrap", stream.name === "stderr" && "text-danger")}>{stripAnsi(stream.text)}</pre> });
    stream = null;
  };
  for (const { seq, msg } of outputs) {
    if (msg.type === "stream") {
      if (stream && stream.name === msg.name) stream.text += String(msg.text ?? "");
      else {
        flush();
        stream = { name: String(msg.name), text: String(msg.text ?? ""), key: seq };
      }
      continue;
    }
    flush();
    if (msg.type === "run") {
      items.push({ key: seq, node: <p className="mt-3 border-t border-line-soft pt-2 text-xs font-semibold text-muted first:mt-0 first:border-0 first:pt-0">▶ Run by {nameOf(msg.by, msg.name)}</p> });
    } else if (msg.type === "display") {
      const hint = Boolean(msg.metadata?.hint || msg.metadata?.arr === "hint" || msg.metadata?.pycode === "hint");
      items.push({ key: seq, node: <Display data={msg.data ?? {}} hint={hint} /> });
    } else if (msg.type === "error") {
      items.push({ key: seq, node: <pre className="font-mono text-[13px] whitespace-pre-wrap text-danger">{stripAnsi(`${msg.ename ?? "Error"}: ${msg.evalue ?? ""}`)}</pre> });
    } else if (msg.type === "input") {
      if (!done.has(msg.id) && !answered.has(`${msg.id}|${msg.inputId}`)) {
        items.push({ key: seq, node: <InputBox prompt={String(msg.prompt ?? "")} disabled={!session.canWrite} onAnswer={(text) => session.answer(msg.id, msg.inputId, text)} /> });
      }
    } else if (msg.type === "answer") {
      items.push({
        key: seq,
        node: (
          <p className="font-mono text-[13px]">
            › {msg.text ?? "(cancelled)"} <span className="font-sans text-xs text-muted">answered by {nameOf(msg.by, msg.name)}</span>
          </p>
        ),
      });
    } else if (msg.type === "done") {
      items.push({ key: seq, node: <p className={cx("text-xs", msg.ok ? "text-[#2F7A4F]" : "text-danger")} data-testid="pair-done">{msg.ok ? `Finished in ${msg.ms ?? 0} ms` : "Stopped with an error"}</p> });
    } else if (msg.type === "status" || msg.type === "note") {
      items.push({ key: seq, node: <p className="my-1 text-xs text-muted italic">{String(msg.text ?? "")}</p> });
    }
  }
  flush();
  return (
    <div className="p-3">
      {items.map((item) => (
        <Fragment key={item.key}>{item.node}</Fragment>
      ))}
      <div ref={end} />
    </div>
  );
}

/**
 * Code-alongs for a course: a shared code editor, led by staff. The header shows "Start code-along"
 * to the course's staff and "Code-along · Join" to students while one is on.
 */
export function CodeAlong({
  url,
  token,
  courseId,
  lessonId,
  me,
  canLead,
  initialActive,
  autoJoin = false,
}: {
  url: string;
  token: string;
  courseId: string;
  lessonId: string | null;
  me: { id: string; name: string };
  canLead: boolean;
  initialActive: boolean;
  autoJoin?: boolean;
}) {
  const socket = useMemo(() => realtimeSocket(url, token), [url, token]);
  const [state, setState] = useState<PairState | null>(initialActive ? ({ courseId, active: true, people: [], max: 30 } as unknown as PairState) : null);
  const [config, setConfig] = useState<PairConfig | null>(null);
  const [connected, setConnected] = useState(socket.connected);
  const [session, setSession] = useState<PairSession | null>(null);
  const [open, setOpen] = useState(true);
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [tab, setTab] = useState<"code" | "output">("code");
  const autoJoined = useRef(false);
  const file = useRef<HTMLInputElement>(null);
  const version = useSyncExternalStore(
    useCallback((fn: () => void) => (session ? session.onChange(fn) : () => undefined), [session]),
    () => (session ? `${session.outputs.length}:${JSON.stringify(session.state)}:${session.ended}` : "none"),
    () => "none",
  );
  void version;

  useEffect(() => {
    const watch = () =>
      socket.emit("pair:watch", { courseId }, (r: { ok?: boolean; state?: PairState; config?: PairConfig }) => {
        if (r?.state) setState(r.state);
        if (r?.config) setConfig(r.config);
      });
    const onState = (st: PairState) => st.courseId === courseId && setState(st);
    const onConnect = () => {
      setConnected(true);
      watch();
    };
    const onDisconnect = () => setConnected(false);
    socket.on("connect", onConnect);
    socket.on("disconnect", onDisconnect);
    socket.on("pair:state", onState);
    if (socket.connected) onConnect();
    return () => {
      socket.off("connect", onConnect);
      socket.off("disconnect", onDisconnect);
      socket.off("pair:state", onState);
    };
  }, [socket, courseId]);

  const join = useCallback(
    async (lang?: PairLang) => {
      setToast(null);
      setBusy(true);
      const next = new PairSession(socket, courseId, lessonId, me);
      try {
        await next.start({ lang });
        setSession(next);
        setOpen(true);
        setTab("code");
      } catch (e) {
        setToast((e as Error).message);
      } finally {
        setBusy(false);
      }
    },
    [socket, courseId, lessonId, me],
  );

  // A session that ended: say why, and start again when the service asked for a fresh copy.
  useEffect(() => {
    if (!session) return;
    const off = session.onChange(() => {
      if (!session.ended) {
        if (session.notice) {
          setToast(session.notice);
          session.notice = null;
        }
        return;
      }
      if (session.notice) setToast(session.notice);
      setSession(null);
      if (session.resync) void join();
    });
    const pagehide = () => session.leave();
    window.addEventListener("pagehide", pagehide);
    return () => {
      off();
      window.removeEventListener("pagehide", pagehide);
    };
  }, [session, join]);

  // Leaving the page leaves the code-along.
  useEffect(() => () => session?.leave(), [session]);

  useEffect(() => {
    if (autoJoin && !autoJoined.current && connected && state?.active && !session) {
      autoJoined.current = true;
      void join();
    }
  }, [autoJoin, connected, state?.active, session, join]);

  useEffect(() => {
    const lang = session?.state?.lang;
    if (!lang || !canLead) return;
    try {
      localStorage.setItem(LAST_LANG, lang);
    } catch {
      // Storage can be unavailable.
    }
  }, [session?.state?.lang, canLead]);

  const start = () => {
    let lang: PairLang | undefined;
    try {
      const saved = localStorage.getItem(LAST_LANG);
      if (saved === "python" || saved === "r" || saved === "sql") lang = saved;
    } catch {
      // Storage can be unavailable.
    }
    void join(lang && config?.runners[lang] ? lang : undefined);
  };

  const run = useCallback(async () => {
    if (!session) return;
    const error = await session.run();
    if (error) setToast(error);
    else setTab("output");
  }, [session]);

  const leave = () => {
    session?.leave();
    setSession(null);
  };

  const live = !!state?.active;
  const count = state?.people.length ?? 0;
  const s = session?.state;
  const inSession = !!session && !session.ended && !!s;

  const header = !inSession && (live || canLead) && (
    <>
      {live ? (
        <button type="button" onClick={() => void join()} disabled={busy || !connected || count >= (state?.max ?? 30)} className={btn("dark", "sm")} data-testid="pair-join">
          <CodeIcon size={15} /> {busy ? "Joining…" : count >= (state?.max ?? 30) ? "Code-along full" : `Code-along · ${count} · Join`}
        </button>
      ) : (
        <button type="button" onClick={start} disabled={busy || !connected} className={btn("outline", "sm")} data-testid="pair-start" title={connected ? "A shared code editor for this course" : "Connecting to the live service…"}>
          <CodeIcon size={15} /> {busy ? "Starting…" : "Start code-along"}
        </button>
      )}
    </>
  );

  const toastEl = toast && (
    <p role="status" className="fixed bottom-4 left-4 z-50 max-w-sm rounded-xl bg-ink px-4 py-3 text-sm text-white shadow-xl" data-testid="pair-toast">
      {toast}
      <button className="ml-2 underline" onClick={() => setToast(null)}>OK</button>
    </p>
  );

  if (!inSession || !session || !s) return <>{header}{toastEl}</>;

  const lang = s.lang ?? "python";
  const people = new Map(s.people.map((p) => [p.userId, p]));
  const nameOf = (id: string, fallback?: string) => (id === me.id ? "you" : people.get(id)?.name ?? fallback ?? "someone");
  const host = people.get(s.hostId ?? "");
  const running = s.running.length > 0;
  const langs = (Object.keys(session.config.runners) as PairLang[]).filter((l) => session.config.runners[l]);
  const status = !s.runner
    ? session.isHost
      ? `Starting ${LANG_LABEL[lang]} in your browser…`
      : `Starting ${LANG_LABEL[lang]} in ${host?.name ?? "the instructor"}’s browser…`
    : s.runner.error
      ? s.runner.error
      : session.isHost
        ? `${s.runner.version || LANG_LABEL[lang]} · runs in your browser`
        : `${s.runner.version || LANG_LABEL[lang]} · runs in ${host?.name ?? "the instructor"}’s browser`;

  if (!open) {
    return (
      <>
        {header}
        <div role="region" aria-label="Code-along" className="fixed bottom-4 left-4 z-40 flex items-center gap-2 rounded-xl bg-ink px-3 py-2 text-sm text-white shadow-xl">
          <CodeIcon size={15} /> Code-along · {LANG_LABEL[lang]}
          {running && <span className="h-2 w-2 animate-pulse rounded-full bg-mint" title="Running" />}
          <button className="rounded px-2 py-1 font-semibold hover:bg-white/10" onClick={() => setOpen(true)}>Open</button>
          <button className="rounded px-2 py-1 hover:bg-white/10" onClick={leave} aria-label="Leave the code-along">✕</button>
        </div>
        {toastEl}
      </>
    );
  }

  return (
    <>
      <section role="dialog" aria-label="Code-along" data-testid="pair-panel" className="fixed inset-2 z-40 flex flex-col overflow-hidden rounded-2xl border border-line bg-white shadow-2xl sm:inset-4">
        <header className="flex flex-wrap items-center gap-3 border-b border-line px-4 py-2.5">
          <span className="flex items-center gap-2 font-display text-[16px] font-semibold">
            <CodeIcon /> Code-along
          </span>
          <span className="text-xs text-muted">{s.people.length} of {s.max}</span>
          <div className="flex grow flex-wrap items-center gap-1.5" aria-label="People here">
            {s.people.map((p) => (
              <span key={p.userId} className="flex items-center gap-1 rounded-full border-2 bg-white py-0.5 pr-2 pl-0.5 text-xs" style={{ borderColor: personColor(p.userId) }} title={p.userId === s.hostId ? `${p.name} · code runs in their browser` : p.name}>
                <span className="flex h-5 w-5 items-center justify-center rounded-full text-[10px] font-semibold text-white" style={{ background: personColor(p.userId) }}>{p.name.split(/\s+/).map((x) => x[0]).join("").slice(0, 2).toUpperCase()}</span>
                {p.userId === me.id ? "You" : p.name}
                {p.lead && <span className="text-muted">· staff</span>}
                {p.userId === s.hostId && <span title="Runs the code">▶</span>}
                {canLead && p.lead && p.userId !== s.hostId && (
                  <button className="ml-0.5 text-[var(--accent)] underline-offset-2 hover:underline" onClick={() => session.makeHost(p.userId)}>run here</button>
                )}
              </span>
            ))}
          </div>
          {canLead && (
            <label className="flex items-center gap-1.5 text-[13px]">
              <input type="checkbox" checked={!s.studentsCanEdit} onChange={(e) => session.setLocked(e.target.checked)} data-testid="pair-lock" />
              Lock editor for students
            </label>
          )}
          <button className={btn("ghost", "sm")} onClick={() => setOpen(false)}>Minimise</button>
          <button className={btn("danger", "sm")} onClick={leave} data-testid="pair-leave">Leave</button>
          {canLead && (
            <button
              className={btn("dark", "sm")}
              onClick={() => {
                if (confirm("End the code-along for everyone? The code is saved on this lesson.")) session.endForEveryone();
              }}
              data-testid="pair-end"
            >
              End for everyone
            </button>
          )}
        </header>

        <div className="flex flex-wrap items-center gap-2 border-b border-line bg-paper px-4 py-2">
          {canLead ? (
            <>
              <label className="text-[13px]">
                <span className="sr-only">Language</span>
                <select value={lang} onChange={(e) => session.setLang(e.target.value as PairLang, s.sqlEngine ?? "sqlite")} className="rounded-md border border-line bg-white px-2 py-1.5" data-testid="pair-lang">
                  {langs.map((l) => (
                    <option key={l} value={l}>{LANG_LABEL[l]}</option>
                  ))}
                </select>
              </label>
              {lang === "sql" && (
                <label className="text-[13px]">
                  <span className="sr-only">Database</span>
                  <select value={s.sqlEngine ?? "sqlite"} onChange={(e) => session.setLang("sql", e.target.value as SqlEngine)} className="rounded-md border border-line bg-white px-2 py-1.5">
                    {(Object.keys(ENGINE_LABEL) as SqlEngine[]).map((e) => (
                      <option key={e} value={e}>{ENGINE_LABEL[e]}</option>
                    ))}
                  </select>
                </label>
              )}
            </>
          ) : (
            <span className="rounded-md bg-white px-2 py-1.5 text-[13px] font-semibold">{LANG_LABEL[lang]}{lang === "sql" && s.sqlEngine ? ` · ${ENGINE_LABEL[s.sqlEngine]}` : ""}</span>
          )}
          <button className={btn("primary", "sm")} onClick={() => void run()} disabled={!session.canWrite || !s.runner || !!s.runner.error} title="Run (Ctrl+Enter)" data-testid="pair-run">
            ▶ Run
          </button>
          <button className={btn("outline", "sm")} onClick={() => session.control("stop")} disabled={!running || !session.canWrite}>Stop</button>
          <button className={btn("outline", "sm")} onClick={() => session.control("reset")} disabled={!session.canWrite} title="Clear the variables">Reset</button>
          {session.isHost && (
            <>
              <button className={btn("outline", "sm")} onClick={() => file.current?.click()} title="A data file for the code to read; in SQL it becomes a table">Add data file</button>
              <input
                ref={file}
                type="file"
                hidden
                accept=".csv,.tsv,.txt,.json,.xlsx,.xls,.parquet"
                onChange={async (e) => {
                  const f = e.target.files?.[0];
                  e.target.value = "";
                  if (!f) return;
                  try {
                    await session.addFile(f);
                  } catch (err) {
                    setToast((err as Error).message);
                  }
                }}
              />
            </>
          )}
          <span className={cx("ml-auto flex items-center gap-1.5 text-[13px]", s.runner?.error ? "text-danger" : "text-muted")} data-testid="pair-status">
            {running && <span className="h-2 w-2 animate-pulse rounded-full bg-[var(--accent)]" />}
            {running ? "Running…" : status}
          </span>
        </div>

        {!session.canWrite && (
          <p className="border-b border-[#F2D8A7] bg-[#FFF8EA] px-4 py-1.5 text-[13px]" data-testid="pair-locked">
            The instructor has locked the editor. Watch along and copy the code into your own notes.
          </p>
        )}

        <div className="flex border-b border-line md:hidden" role="tablist">
          {(["code", "output"] as const).map((t) => (
            <button key={t} role="tab" aria-selected={tab === t} onClick={() => setTab(t)} className={cx("grow py-2 text-sm font-semibold", tab === t ? "border-b-2 border-[var(--accent)]" : "text-muted")}>
              {t === "code" ? "Code" : "Output"}
            </button>
          ))}
        </div>

        <div className="grid min-h-0 grow md:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
          <div className={cx("min-h-0 border-line md:block md:border-r", tab === "code" ? "block" : "hidden")}>
            <PairEditor session={session} lang={lang} engine={s.sqlEngine} readOnly={!session.canWrite} onRun={() => void run()} />
          </div>
          <div className={cx("flex min-h-0 flex-col md:flex", tab === "output" ? "flex" : "hidden")} aria-live="polite">
            <div className="flex items-center justify-between border-b border-line-soft px-3 py-1.5 text-xs font-semibold tracking-[0.06em] text-muted uppercase">
              Output
              {canLead && <button className="font-normal tracking-normal normal-case underline-offset-2 hover:underline" onClick={() => session.control("clear")}>Clear</button>}
            </div>
            <div className="min-h-0 grow overflow-y-auto" data-testid="pair-output">
              <Output outputs={session.outputs} session={session} nameOf={nameOf} />
            </div>
          </div>
        </div>
      </section>
      {toastEl}
    </>
  );
}
