/**
 * Code-alongs (PairPal, ported from Accord): a shared code editor for a course, led by staff.
 *
 * Everyone edits one document together (Yjs). This service keeps the document so late joiners get it,
 * and relays everyone's cursors. Pressing Run sends the current code to the host, always a member of
 * staff. The host's browser runs it in a hidden frame of pycode (Python), arr (R) or dbify (SQL) and
 * sends each piece of output back here, and this service passes it to everyone. Code never runs on the
 * server. Staff can lock the editor so students watch and follow instead of typing.
 * The code is saved to the database (code_alongs) while the session runs and when it ends.
 */
import { and, desc, eq, isNull, ne } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import type { Server, Socket } from "socket.io";
import * as Y from "yjs";
import { Awareness, applyAwarenessUpdate, encodeAwarenessUpdate, removeAwarenessStates } from "y-protocols/awareness";
import * as s from "../src/db/schema";
import { ENGINES, LANGS, LANG_NAME, pairConfig, type PairLang, type SqlEngine } from "../src/lib/pair/config";
import { courseAccess } from "./access";
import { attendEndAll, attendJoin, attendLeave } from "./attendance";

type DB = NodePgDatabase<typeof s>;

export { pairConfig };

/** What a runner may send back (see the runner protocol in pycode, arr and dbify). */
const OUTPUT_TYPES = new Set(["stream", "display", "error", "input", "status", "done"]);
const MAX_OUTPUT_MESSAGE = 2_000_000; // a plot is a few hundred KB
const MAX_OUTPUT_TOTAL = 12_000_000; // older output is dropped past this
const MAX_DOC_UPDATE = 256_000;
const MAX_DOC_CHARS = 200_000;
const MAX_PENDING_RUNS = 5;
const SAVE_EVERY_MS = 20_000;
type Person = { userId: string; name: string; lead: boolean; socketId: string; joinedAt: number };
type OutputEntry = { seq: number; size: number; msg: Record<string, unknown> };

export type Session = {
  id: string;
  courseId: string;
  lessonId: string | null;
  startedAt: number;
  lang: PairLang;
  sqlEngine: SqlEngine;
  hostId: string;
  /** What the host's runner reported: version and what it can do. Null while it's loading. */
  runner: Record<string, unknown> | null;
  studentsCanEdit: boolean;
  people: Map<string, Person>;
  doc: Y.Doc;
  awareness: Awareness;
  /** Awareness client ids each socket has sent, so their cursors go when they leave. */
  clients: Map<string, Set<number>>;
  outputs: OutputEntry[];
  outputBytes: number;
  seq: number;
  runSeq: number;
  pending: Set<string>;
  peak: number;
  dirty: boolean;
  saver: ReturnType<typeof setInterval> | null;
};

const sessions = new Map<string, Session>();
const code = (session: Session) => session.doc.getText("code").toString();

/** Who may change the code and run it: staff always; students unless staff locked the editor. */
export const canWrite = (session: Pick<Session, "studentsCanEdit">, person: Pick<Person, "lead"> | undefined) => !!person && (person.lead || session.studentsCanEdit);

/** Who runs the code when the host leaves: the member of staff who has been there longest. */
export function nextHost(people: Iterable<Person>, leaving: string): Person | null {
  return [...people].filter((p) => p.lead && p.userId !== leaving).sort((a, b) => a.joinedAt - b.joinedAt)[0] ?? null;
}

export function publicState(session: Session | undefined, courseId: string) {
  return {
    courseId,
    active: !!session,
    lessonId: session?.lessonId ?? null,
    startedAt: session?.startedAt ?? null,
    lang: session?.lang ?? null,
    sqlEngine: session?.sqlEngine ?? null,
    hostId: session?.hostId ?? null,
    runner: session?.runner ?? null,
    running: session ? [...session.pending] : [],
    studentsCanEdit: session?.studentsCanEdit ?? true,
    people: session ? [...session.people.values()].map(({ userId, name, lead, joinedAt }) => ({ userId, name, lead, joinedAt })) : [],
    max: pairConfig().maxPeople,
  };
}

/** After a restart nobody is connected, so any code-along left open in the database has ended. */
export async function closeStaleCodeAlongs(db: DB) {
  await db.update(s.codeAlongs).set({ endedAt: new Date() }).where(isNull(s.codeAlongs.endedAt));
}

const bytes = (value: unknown): Uint8Array | null => {
  if (value instanceof Uint8Array) return value;
  if (value instanceof ArrayBuffer) return new Uint8Array(value);
  return null;
};
const uuid = (v: unknown) => (/^[0-9a-f-]{36}$/.test(String(v ?? "")) ? String(v) : null);

export function registerPairEvents(io: Server, socket: Socket, db: DB, userId: string) {
  const room = (courseId: string) => `pair:${courseId}`;
  const announce = (courseId: string) => io.to(`course:${courseId}`).emit("pair:state", publicState(sessions.get(courseId), courseId));

  /** The session this socket is in, and this person in it. */
  const mine = (payload: { courseId?: unknown } | undefined) => {
    const session = sessions.get(String(payload?.courseId ?? ""));
    const me = session?.people.get(userId);
    return session && me && me.socketId === socket.id ? { session, me } : null;
  };
  const isHost = (session: Session) => session.hostId === userId && session.people.get(userId)?.socketId === socket.id;
  const hostSocket = (session: Session) => session.people.get(session.hostId)?.socketId ?? null;

  const save = async (session: Session, end = false) => {
    session.dirty = false;
    await db
      .update(s.codeAlongs)
      .set({ code: code(session), lang: session.lang, sqlEngine: session.lang === "sql" ? session.sqlEngine : null, peakPeople: session.peak, ...(end ? { endedAt: new Date() } : {}) })
      .where(eq(s.codeAlongs.id, session.id))
      .catch((e) => console.error("[realtime] couldn't save a code-along", e));
  };

  const addOutput = (session: Session, msg: Record<string, unknown>) => {
    const size = JSON.stringify(msg).length;
    const entry = { seq: ++session.seq, size, msg };
    session.outputs.push(entry);
    session.outputBytes += size;
    while (session.outputBytes > MAX_OUTPUT_TOTAL && session.outputs.length > 1) session.outputBytes -= session.outputs.shift()!.size;
    io.to(room(session.courseId)).emit("pair:output", { courseId: session.courseId, seq: entry.seq, msg });
  };

  const setHost = (session: Session, next: Person, why: string) => {
    session.hostId = next.userId;
    session.runner = null;
    session.pending.clear();
    addOutput(session, { type: "note", text: why });
    announce(session.courseId);
  };

  const finish = async (session: Session, reason: string) => {
    sessions.delete(session.courseId);
    if (session.saver) clearInterval(session.saver);
    io.to(room(session.courseId)).emit("pair:ended-here", { courseId: session.courseId, reason });
    io.in(room(session.courseId)).socketsLeave(room(session.courseId));
    await save(session, true);
    await attendEndAll(db, session.id);
    session.awareness.destroy();
    session.doc.destroy();
    announce(session.courseId);
  };

  const leave = async (courseId: string, reason: "left" | "disconnected" = "left") => {
    const session = sessions.get(courseId);
    const me = session?.people.get(userId);
    if (!session || !me || me.socketId !== socket.id) return;
    session.people.delete(userId);
    void attendLeave(db, session.id, userId);
    socket.leave(room(courseId));
    const ids = session.clients.get(socket.id);
    session.clients.delete(socket.id);
    if (ids?.size) removeAwarenessStates(session.awareness, [...ids], "left");
    // Staff-led: it ends when the last member of staff leaves, or when everyone has gone.
    const next = session.hostId === userId ? nextHost(session.people.values(), userId) : null;
    if (!session.people.size || ![...session.people.values()].some((p) => p.lead)) {
      return finish(session, "The code-along has ended. Its code is saved on the lesson.");
    }
    if (next) {
      setHost(session, next, `${me.name} ${reason === "disconnected" ? "lost connection" : "left"}. Code now runs in ${next.name}’s browser.`);
      return;
    }
    announce(courseId);
  };

  socket.on("pair:watch", async (payload: { courseId?: string }, ack?: (v: unknown) => void) => {
    const reply = typeof ack === "function" ? ack : () => undefined;
    const courseId = String(payload?.courseId ?? "");
    const access = await courseAccess(db, userId, courseId);
    if (!access?.canJoin) return reply({ error: "no access" });
    socket.join(`course:${courseId}`);
    reply({ ok: true, canLead: access.canLead, config: pairConfig(), state: publicState(sessions.get(courseId), courseId) });
  });

  socket.on("pair:join", async (payload: { courseId?: string; lessonId?: string; lang?: string; sqlEngine?: string }, ack?: (v: unknown) => void) => {
    const reply = typeof ack === "function" ? ack : () => undefined;
    const courseId = String(payload?.courseId ?? "");
    const access = await courseAccess(db, userId, courseId);
    if (!access?.canJoin) return reply({ error: "You can’t join a code-along in this course." });
    const config = pairConfig();
    let session = sessions.get(courseId);
    if (!session && !access.canLead) return reply({ error: "There’s no code-along right now. Your instructor starts them." });
    if (session && !session.people.has(userId) && session.people.size >= config.maxPeople) {
      return reply({ error: `This code-along is full (${config.maxPeople} people).` });
    }
    if (!session) {
      const lessonId = uuid(payload?.lessonId);
      // Starting again on a lesson picks up the code from its last code-along.
      const [last] = lessonId
        ? await db
            .select()
            .from(s.codeAlongs)
            .where(and(eq(s.codeAlongs.lessonId, lessonId), ne(s.codeAlongs.code, "")))
            .orderBy(desc(s.codeAlongs.startedAt))
            .limit(1)
        : [];
      const wanted = LANGS.includes(payload?.lang as PairLang) ? (payload!.lang as PairLang) : null;
      const lang = wanted ?? (last && LANGS.includes(last.lang as PairLang) ? (last.lang as PairLang) : null) ?? (config.runners.python ? "python" : (Object.keys(config.runners)[0] as PairLang));
      if (!lang || !config.runners[lang]) return reply({ error: `${LANG_NAME[lang ?? "python"]} isn’t set up on this server.` });
      const sqlEngine = ENGINES.includes(payload?.sqlEngine as SqlEngine) ? (payload!.sqlEngine as SqlEngine) : ENGINES.includes(last?.sqlEngine as SqlEngine) ? (last!.sqlEngine as SqlEngine) : "sqlite";
      // Someone else may have started it while we looked.
      session = sessions.get(courseId);
      if (!session) {
        const start = last && last.lang === lang ? last.code : "";
        const [row] = await db.insert(s.codeAlongs).values({ schoolId: access.school.id, courseId, lessonId, startedById: userId, lang, sqlEngine: lang === "sql" ? sqlEngine : null, code: start }).returning();
        const doc = new Y.Doc();
        if (start) doc.getText("code").insert(0, start);
        const awareness = new Awareness(doc);
        awareness.setLocalState(null); // the server has no cursor of its own
        const created: Session = {
          id: row.id,
          courseId,
          lessonId,
          startedAt: Date.now(),
          lang,
          sqlEngine,
          hostId: userId,
          runner: null,
          studentsCanEdit: true,
          people: new Map(),
          doc,
          awareness,
          clients: new Map(),
          outputs: [],
          outputBytes: 0,
          seq: 0,
          runSeq: 0,
          pending: new Set(),
          peak: 0,
          dirty: false,
          saver: null,
        };
        doc.on("update", () => (created.dirty = true));
        created.saver = setInterval(() => created.dirty && void save(created), SAVE_EVERY_MS);
        sessions.set(courseId, created);
        session = created;
      }
    }
    // Joining again from another tab or device takes over from the old one.
    const previous = session.people.get(userId);
    if (previous && previous.socketId !== socket.id) {
      io.to(previous.socketId).emit("pair:ended-here", { courseId, reason: "You opened this code-along in another tab or device." });
      io.in(previous.socketId).socketsLeave(room(courseId));
      const ids = session.clients.get(previous.socketId);
      session.clients.delete(previous.socketId);
      if (ids?.size) removeAwarenessStates(session.awareness, [...ids], "replaced");
      if (session.hostId === userId) session.runner = null; // the new tab starts its own runner
    }
    session.people.set(userId, { userId, name: access.name, lead: access.canLead, socketId: socket.id, joinedAt: previous?.joinedAt ?? Date.now() });
    session.peak = Math.max(session.peak, session.people.size);
    if (!previous) void attendJoin(db, { kind: "codealong", sessionId: session.id, schoolId: access.school.id, courseId, userId, staff: access.canLead });
    socket.join(room(courseId));
    socket.join(`course:${courseId}`);
    announce(courseId);
    const clientIds = [...session.awareness.getStates().keys()];
    reply({
      ok: true,
      config,
      canLead: access.canLead,
      state: publicState(session, courseId),
      doc: Y.encodeStateAsUpdate(session.doc),
      awareness: clientIds.length ? encodeAwarenessUpdate(session.awareness, clientIds) : null,
      outputs: session.outputs.map((o) => ({ seq: o.seq, msg: o.msg })),
    });
  });

  socket.on("pair:doc", (payload: { courseId?: string; update?: unknown }) => {
    const m = mine(payload);
    const update = bytes(payload?.update);
    if (!m || !update || update.byteLength > MAX_DOC_UPDATE) return;
    if (!canWrite(m.session, m.me)) {
      // Typed just as the editor was locked: this browser starts again from the shared code.
      socket.emit("pair:resync", { courseId: m.session.courseId });
      return;
    }
    try {
      Y.applyUpdate(m.session.doc, update, socket.id);
    } catch {
      return;
    }
    if (code(m.session).length > MAX_DOC_CHARS) {
      socket.emit("pair:notice", { courseId: m.session.courseId, text: "The code is very long. Shared sessions work best under 200,000 characters." });
    }
    socket.to(room(m.session.courseId)).emit("pair:doc", { courseId: m.session.courseId, update });
  });

  socket.on("pair:awareness", (payload: { courseId?: string; update?: unknown }) => {
    const m = mine(payload);
    const update = bytes(payload?.update);
    if (!m || !update || update.byteLength > 16_000) return;
    const before = new Set(m.session.awareness.getStates().keys());
    try {
      applyAwarenessUpdate(m.session.awareness, update, socket.id);
    } catch {
      return;
    }
    // Remember which cursor ids came from this socket.
    const ids = m.session.clients.get(socket.id) ?? new Set<number>();
    for (const id of m.session.awareness.getStates().keys()) if (!before.has(id)) ids.add(id);
    m.session.clients.set(socket.id, ids);
    socket.to(room(m.session.courseId)).emit("pair:awareness", { courseId: m.session.courseId, update });
  });

  socket.on("pair:run", (payload: { courseId?: string }, ack?: (v: unknown) => void) => {
    const reply = typeof ack === "function" ? ack : () => undefined;
    const m = mine(payload);
    if (!m) return reply({ error: "Join the code-along first." });
    const { session } = m;
    if (!canWrite(session, m.me)) return reply({ error: "The instructor has locked the editor. Watch along for now." });
    const host = hostSocket(session);
    if (!host || !session.runner) return reply({ error: "The instructor’s browser is still getting ready to run code." });
    if (session.runner.error) return reply({ error: String(session.runner.error) });
    if (session.pending.size >= MAX_PENDING_RUNS) return reply({ error: "Several runs are waiting already. Wait for them, or press Stop." });
    const text = code(session);
    if (!text.trim()) return reply({ error: "There’s no code to run yet." });
    const runId = `r${++session.runSeq}`;
    session.pending.add(runId);
    addOutput(session, { type: "run", id: runId, by: userId, name: m.me.name, lang: session.lang, code: text.length > 4000 ? `${text.slice(0, 4000)}\n…` : text });
    io.to(host).emit("pair:exec", { courseId: session.courseId, runId, code: text, lang: session.lang });
    announce(session.courseId);
    reply({ ok: true, runId });
  });

  socket.on("pair:out", (payload: { courseId?: string; msg?: Record<string, unknown> }) => {
    const m = mine(payload);
    const msg = payload?.msg;
    if (!m || !isHost(m.session) || !msg || typeof msg !== "object" || !OUTPUT_TYPES.has(String(msg.type))) return;
    if (JSON.stringify(msg).length > MAX_OUTPUT_MESSAGE) {
      addOutput(m.session, { type: "stream", id: msg.id, name: "stderr", text: "An output was too large to share.\n" });
      return;
    }
    if (msg.type === "done") m.session.pending.delete(String(msg.id));
    addOutput(m.session, msg);
    if (msg.type === "done") announce(m.session.courseId);
  });

  socket.on("pair:runner", (payload: { courseId?: string; info?: Record<string, unknown> | null }) => {
    const m = mine(payload);
    if (!m || !isHost(m.session)) return;
    const info = payload?.info;
    m.session.runner =
      info && typeof info === "object"
        ? { version: String(info.version ?? "").slice(0, 80), features: info.features ?? {}, error: info.error ? String(info.error).slice(0, 300) : undefined }
        : null;
    if (!m.session.runner) m.session.pending.clear();
    announce(m.session.courseId);
  });

  socket.on("pair:input", (payload: { courseId?: string; runId?: string; inputId?: number; text?: string | null }) => {
    const m = mine(payload);
    const host = m && hostSocket(m.session);
    if (!m || !host || typeof payload.inputId !== "number" || !canWrite(m.session, m.me)) return;
    const text = typeof payload.text === "string" ? payload.text.slice(0, 10_000) : null;
    // Everyone sees the answer under the question, as in a terminal.
    addOutput(m.session, { type: "answer", id: String(payload.runId ?? ""), inputId: payload.inputId, by: userId, name: m.me.name, text });
    io.to(host).emit("pair:input", { courseId: m.session.courseId, inputId: payload.inputId, text });
  });

  socket.on("pair:control", (payload: { courseId?: string; action?: string }) => {
    const m = mine(payload);
    const host = m && hostSocket(m.session);
    if (!m || !host) return;
    const { session } = m;
    const action = payload?.action;
    if ((action === "stop" || action === "reset") && canWrite(session, m.me)) {
      session.pending.clear();
      addOutput(session, { type: "note", text: action === "stop" ? `${m.me.name} stopped the code.` : `${m.me.name} cleared the variables.` });
      io.to(host).emit("pair:control", { courseId: session.courseId, action });
      announce(session.courseId);
    } else if (action === "clear" && m.me.lead) {
      session.outputs = [];
      session.outputBytes = 0;
      io.to(room(session.courseId)).emit("pair:cleared", { courseId: session.courseId });
    }
  });

  /* ---------------- staff only ---------------- */

  socket.on("pair:lang", (payload: { courseId?: string; lang?: string; sqlEngine?: string }) => {
    const m = mine(payload);
    if (!m || !m.me.lead) return;
    const { session } = m;
    const lang = LANGS.includes(payload?.lang as PairLang) ? (payload!.lang as PairLang) : session.lang;
    const sqlEngine = ENGINES.includes(payload?.sqlEngine as SqlEngine) ? (payload!.sqlEngine as SqlEngine) : session.sqlEngine;
    if (!pairConfig().runners[lang]) return;
    if (lang === session.lang && sqlEngine === session.sqlEngine) return;
    session.lang = lang;
    session.sqlEngine = sqlEngine;
    session.runner = null; // the host loads the other runner
    session.pending.clear();
    session.dirty = true;
    addOutput(session, { type: "note", text: `${m.me.name} switched to ${LANG_NAME[lang]}${lang === "sql" ? ` (${sqlEngine})` : ""}.` });
    announce(session.courseId);
  });

  socket.on("pair:lock", (payload: { courseId?: string; studentsCanEdit?: boolean }) => {
    const m = mine(payload);
    if (!m || !m.me.lead || typeof payload?.studentsCanEdit !== "boolean" || payload.studentsCanEdit === m.session.studentsCanEdit) return;
    m.session.studentsCanEdit = payload.studentsCanEdit;
    addOutput(m.session, { type: "note", text: payload.studentsCanEdit ? `${m.me.name} unlocked the editor: everyone can type and run.` : `${m.me.name} locked the editor: students watch along.` });
    announce(m.session.courseId);
  });

  socket.on("pair:host", (payload: { courseId?: string; userId?: string }) => {
    const m = mine(payload);
    const target = m?.session.people.get(String(payload?.userId ?? ""));
    // Code runs in a member of staff's browser, so only staff can host.
    if (!m || !m.me.lead || !target || !target.lead || target.userId === m.session.hostId) return;
    setHost(m.session, target, `Code now runs in ${target.name}’s browser.`);
  });

  socket.on("pair:end", async (payload: { courseId?: string }) => {
    const m = mine(payload);
    if (!m || !m.me.lead) return;
    await finish(m.session, "The instructor ended the code-along. Its code is saved on the lesson.");
  });

  socket.on("pair:leave", (payload: { courseId?: string }) => void leave(String(payload?.courseId ?? "")));

  socket.on("disconnect", () => {
    for (const session of [...sessions.values()]) if (session.people.get(userId)?.socketId === socket.id) void leave(session.courseId, "disconnected");
  });
}

/** For tests. */
export function resetPairSessions() {
  for (const session of sessions.values()) {
    if (session.saver) clearInterval(session.saver);
    session.doc.destroy();
    session.awareness.destroy();
  }
  sessions.clear();
}
