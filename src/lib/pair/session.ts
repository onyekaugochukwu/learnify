"use client";

/**
 * Code-alongs, the browser side (ported from Accord's PairPal). Everyone edits one shared document
 * (Yjs, kept in step through the realtime service, with everyone's cursor). The host, always a member
 * of staff, also runs the code: their browser opens pycode, arr or dbify in a hidden frame
 * ("runner mode"), hands it the code when anyone presses Run, and sends what comes back to the
 * service, which passes it to everyone.
 */
import type { Socket } from "socket.io-client";
import * as Y from "yjs";
import { Awareness, applyAwarenessUpdate, encodeAwarenessUpdate, removeAwarenessStates } from "y-protocols/awareness";

export type PairLang = "python" | "r" | "sql";
export type SqlEngine = "sqlite" | "duckdb" | "postgres";

export type PairPerson = { userId: string; name: string; lead: boolean; joinedAt: number };
export interface PairState {
  courseId: string;
  active: boolean;
  lessonId: string | null;
  startedAt: number | null;
  lang: PairLang | null;
  sqlEngine: SqlEngine | null;
  hostId: string | null;
  runner: { version?: string; features?: { input?: boolean; interrupt?: boolean }; error?: string } | null;
  running: string[];
  studentsCanEdit: boolean;
  people: PairPerson[];
  max: number;
}
export interface PairConfig {
  runners: Partial<Record<PairLang, string>>;
  maxPeople: number;
}
/** One item in the shared output. Shapes follow the runner protocol, plus 'run', 'answer' and 'note'. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type PairOutput = { seq: number; msg: Record<string, any> };

export const LANG_LABEL: Record<PairLang, string> = { python: "Python", r: "R", sql: "SQL" };
export const ENGINE_LABEL: Record<SqlEngine, string> = { sqlite: "SQLite", duckdb: "DuckDB", postgres: "PostgreSQL" };

/** A colour per person, for their cursor and name tag. */
export function personColor(userId: string): string {
  let h = 0;
  for (const ch of userId) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return `hsl(${h % 360} 70% 42%)`;
}
const personColorLight = (userId: string) => personColor(userId).replace(")", " / 0.22)");

const toBytes = (v: unknown) => (v instanceof Uint8Array ? v : new Uint8Array(v as ArrayBuffer));
const RUNNER_TIMEOUT_MS = 120_000;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Reply = any;

export class PairSession {
  readonly doc = new Y.Doc();
  readonly text = this.doc.getText("code");
  readonly awareness = new Awareness(this.doc);
  state: PairState | null = null;
  config: PairConfig = { runners: {}, maxPeople: 30 };
  canLead = false;
  outputs: PairOutput[] = [];
  notice: string | null = null;
  ended = false;
  /** Set when the service asked this browser to start again from the shared code. */
  resync = false;
  private listeners = new Set<() => void>();
  private offs: (() => void)[] = [];
  private frame: HTMLIFrameElement | null = null;
  private frameKey = "";
  private frameOrigin = "";
  private helloTimer: ReturnType<typeof setInterval> | null = null;
  private runnerTimeout: ReturnType<typeof setTimeout> | null = null;
  private readyInfo: Record<string, unknown> | null = null;

  constructor(
    private readonly socket: Socket,
    readonly courseId: string,
    readonly lessonId: string | null,
    readonly me: { id: string; name: string },
  ) {}

  onChange(fn: () => void) {
    this.listeners.add(fn);
    return () => void this.listeners.delete(fn);
  }
  private changed() {
    for (const fn of this.listeners) fn();
  }

  get isHost() {
    return this.state?.hostId === this.me.id;
  }
  /** Staff always; students unless staff locked the editor. */
  get canWrite() {
    return this.canLead || !!this.state?.studentsCanEdit;
  }

  async start(options: { lang?: PairLang; sqlEngine?: SqlEngine } = {}) {
    const reply: Reply = await new Promise((resolve) => this.socket.timeout(15_000).emit("pair:join", { courseId: this.courseId, lessonId: this.lessonId, ...options }, (err: unknown, r: unknown) => resolve(err ? { error: "The live service didn’t answer. Try again." } : r)));
    if (!reply?.ok) throw new Error(reply?.error ?? "Couldn’t open the code-along.");
    this.accept(reply);
    this.listen();
    this.syncRunner();
    this.changed();
  }

  private accept(reply: Reply) {
    this.config = reply.config;
    this.state = reply.state;
    this.canLead = !!reply.canLead;
    this.outputs = reply.outputs ?? [];
    Y.applyUpdate(this.doc, toBytes(reply.doc), "remote");
    if (reply.awareness) applyAwarenessUpdate(this.awareness, toBytes(reply.awareness), "remote");
    this.awareness.setLocalStateField("user", { id: this.me.id, name: this.me.name, color: personColor(this.me.id), colorLight: personColorLight(this.me.id) });
  }

  private listen() {
    const mine = (p: { courseId?: string }) => p?.courseId === this.courseId;
    const onDocUpdate = (update: Uint8Array, origin: unknown) => {
      if (origin !== "remote") this.socket.emit("pair:doc", { courseId: this.courseId, update });
    };
    const onAwareness = ({ added, updated, removed }: { added: number[]; updated: number[]; removed: number[] }, origin: unknown) => {
      if (origin === "remote") return;
      const ids = [...added, ...updated, ...removed].filter((id) => id === this.doc.clientID);
      if (ids.length) this.socket.emit("pair:awareness", { courseId: this.courseId, update: encodeAwarenessUpdate(this.awareness, ids) });
    };
    this.doc.on("update", onDocUpdate);
    this.awareness.on("update", onAwareness);
    const handlers: Record<string, (p: Reply) => void> = {
      "pair:doc": (p) => mine(p) && Y.applyUpdate(this.doc, toBytes(p.update), "remote"),
      "pair:awareness": (p) => mine(p) && applyAwarenessUpdate(this.awareness, toBytes(p.update), "remote"),
      "pair:output": (p) => {
        if (!mine(p)) return;
        this.outputs = [...this.outputs, { seq: p.seq, msg: p.msg }];
        if (this.outputs.length > 600) this.outputs = this.outputs.slice(-500);
        this.changed();
      },
      "pair:cleared": (p) => {
        if (!mine(p)) return;
        this.outputs = [];
        this.changed();
      },
      "pair:state": (p: PairState) => {
        if (!mine(p)) return;
        if (!p.active) return this.end("The code-along has ended.");
        this.state = p;
        this.syncRunner();
        this.changed();
      },
      "pair:notice": (p) => {
        if (!mine(p)) return;
        this.notice = p.text;
        this.changed();
      },
      "pair:resync": (p) => {
        if (!mine(p)) return;
        this.resync = true;
        this.end("The instructor locked the editor, so your last change wasn’t kept.");
      },
      "pair:ended-here": (p) => mine(p) && this.end(p.reason ?? "The code-along has ended."),
      // Host only: the service hands the host the code to run and the controls.
      "pair:exec": (p) => mine(p) && this.toRunner({ type: "run", id: p.runId, code: p.code }),
      "pair:input": (p) => mine(p) && this.toRunner({ type: "input", inputId: p.inputId, text: p.text }),
      "pair:control": (p) => mine(p) && this.toRunner({ type: p.action }),
    };
    for (const [event, fn] of Object.entries(handlers)) {
      this.socket.on(event, fn);
      this.offs.push(() => this.socket.off(event, fn));
    }
    // After a lost connection the service has forgotten us: join again (the document is merged).
    const rejoin = () => {
      this.socket.emit("pair:join", { courseId: this.courseId, lessonId: this.lessonId }, (reply: Reply) => {
        if (!reply?.ok) return this.end(reply?.error ?? "The code-along has ended.");
        this.accept(reply);
        // Send anything typed while offline.
        if (this.canWrite) this.socket.emit("pair:doc", { courseId: this.courseId, update: Y.encodeStateAsUpdate(this.doc) });
        this.frameKey = ""; // tell the service about the runner again
        this.syncRunner();
        this.changed();
      });
    };
    this.socket.io.on("reconnect", rejoin);
    window.addEventListener("message", this.onRunnerMessage);
    this.offs.push(
      () => this.doc.off("update", onDocUpdate),
      () => this.awareness.off("update", onAwareness),
      () => this.socket.io.off("reconnect", rejoin),
      () => window.removeEventListener("message", this.onRunnerMessage),
    );
  }

  /* ---------------- everyone ---------------- */

  run(): Promise<string | null> {
    return new Promise((resolve) => this.socket.emit("pair:run", { courseId: this.courseId }, (r: Reply) => resolve(r?.error ?? null)));
  }
  answer(runId: string, inputId: number, text: string | null) {
    this.socket.emit("pair:input", { courseId: this.courseId, runId, inputId, text });
  }
  control(action: "stop" | "reset" | "clear") {
    this.socket.emit("pair:control", { courseId: this.courseId, action });
  }

  /* ---------------- staff ---------------- */

  setLang(lang: PairLang, sqlEngine?: SqlEngine) {
    this.socket.emit("pair:lang", { courseId: this.courseId, lang, sqlEngine });
  }
  setLocked(locked: boolean) {
    this.socket.emit("pair:lock", { courseId: this.courseId, studentsCanEdit: !locked });
  }
  makeHost(userId: string) {
    this.socket.emit("pair:host", { courseId: this.courseId, userId });
  }
  endForEveryone() {
    this.socket.emit("pair:end", { courseId: this.courseId });
  }

  /** Host only: a data file for the code to read (CSV and so on). In SQL it becomes a table. */
  async addFile(file: File) {
    if (!this.isHost || !this.frame) throw new Error("Only the person whose browser runs the code can add files.");
    if (file.size > 25 * 1024 * 1024) throw new Error("Files up to 25 MB can be added.");
    const data = new Uint8Array(await file.arrayBuffer());
    this.toRunner({ type: "file", name: file.name, data }, [data.buffer]);
    this.socket.emit("pair:out", { courseId: this.courseId, msg: { type: "status", text: `${this.me.name} added ${file.name}.` } });
  }

  leave() {
    if (this.ended) return;
    this.socket.emit("pair:leave", { courseId: this.courseId });
    this.end(null);
  }

  private end(notice: string | null) {
    if (this.ended) return;
    this.ended = true;
    this.notice = notice;
    this.closeRunner();
    for (const off of this.offs.splice(0)) off();
    removeAwarenessStates(this.awareness, [this.doc.clientID], "left");
    this.changed();
    this.awareness.destroy();
    this.doc.destroy();
  }

  /* ---------------- the host's runner ---------------- */

  /** Opens, swaps or closes the hidden runner to match who hosts and which language is chosen. */
  private syncRunner() {
    const s = this.state;
    const url = s?.lang ? this.config.runners[s.lang] : undefined;
    const want = this.isHost && s?.lang && url ? `${s.lang}|${s.lang === "sql" ? s.sqlEngine : ""}|${url}` : "";
    if (want === this.frameKey) {
      // The service forgot the runner (after a language switch, say) though ours is the same: report it again.
      if (want && !s?.runner && this.readyInfo) this.socket.emit("pair:runner", { courseId: this.courseId, info: this.readyInfo });
      return;
    }
    this.closeRunner();
    this.frameKey = want;
    if (!want || !url || !s?.lang) return;
    const lang = s.lang;
    const frame = document.createElement("iframe");
    const src = new URL(url);
    src.searchParams.set("pair", "runner");
    frame.src = src.href;
    frame.title = "Code-along runner";
    frame.setAttribute("aria-hidden", "true");
    frame.setAttribute("data-testid", "pair-runner");
    frame.tabIndex = -1;
    frame.allow = "cross-origin-isolated";
    Object.assign(frame.style, { position: "fixed", width: "1px", height: "1px", left: "-10px", top: "-10px", border: "0", opacity: "0", pointerEvents: "none" });
    document.body.appendChild(frame);
    this.frame = frame;
    this.frameOrigin = src.origin;
    this.readyInfo = null;
    // The runner listens only once its code has loaded: keep saying hello until it answers.
    const hello = () => this.toRunner({ type: "hello", options: { engine: s.sqlEngine ?? "sqlite" } });
    frame.addEventListener("load", hello);
    this.helloTimer = setInterval(hello, 1000);
    this.runnerTimeout = setTimeout(() => {
      if (this.readyInfo) return;
      this.socket.emit("pair:runner", { courseId: this.courseId, info: { error: `The ${LANG_LABEL[lang]} runner didn’t start. Check the internet connection, then reload.` } });
    }, RUNNER_TIMEOUT_MS);
  }

  private closeRunner() {
    if (this.helloTimer) clearInterval(this.helloTimer);
    if (this.runnerTimeout) clearTimeout(this.runnerTimeout);
    this.helloTimer = this.runnerTimeout = null;
    this.frame?.remove();
    this.frame = null;
    this.readyInfo = null;
    this.frameKey = "";
  }

  private toRunner(msg: Record<string, unknown>, transfer: Transferable[] = []) {
    if (!this.isHost || !this.frame?.contentWindow) return;
    this.frame.contentWindow.postMessage({ pp: 1, ...msg }, this.frameOrigin, transfer);
  }

  private onRunnerMessage = (ev: MessageEvent) => {
    if (!this.frame || ev.source !== this.frame.contentWindow || ev.origin !== this.frameOrigin) return;
    const m = ev.data;
    if (!m || m.pp !== 1 || typeof m.type !== "string") return;
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    const { pp, ...msg } = m;
    if (msg.type === "ready") {
      if (this.helloTimer) clearInterval(this.helloTimer);
      this.helloTimer = null;
      this.readyInfo = { version: msg.version, features: msg.features ?? {} };
      this.socket.emit("pair:runner", { courseId: this.courseId, info: this.readyInfo });
      return;
    }
    this.socket.emit("pair:out", { courseId: this.courseId, msg });
  };
}
