/**
 * Huddles: live audio (and optional camera and screen sharing) for a course, led by staff.
 * Ported from Accord's huddles.ts. Everyone connects to everyone over WebRTC; this service only keeps
 * track of who is in each huddle and passes connection messages between them. No audio or video goes
 * through it. A TURN relay (coturn) carries media for people whose networks block direct links.
 */
import { createHmac } from "node:crypto";
import { and, eq, isNull } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import type { Server, Socket } from "socket.io";
import * as s from "../src/db/schema";
import { courseAccess } from "./access";
import { attendEndAll, attendJoin, attendLeave } from "./attendance";

type Media = { muted: boolean; video: boolean; screen: boolean };
type Participant = Media & { userId: string; name: string; lead: boolean; socketId: string; joinedAt: number };
type Huddle = { id: string; courseId: string; startedAt: number; startedBy: string; people: Map<string, Participant>; peak: number };

const list = (v?: string) => (v ?? "").split(",").map((x) => x.trim()).filter(Boolean);
/** Read when used, so settings come from the environment at that moment. */
export const config = {
  get maxPeople() {
    return Math.min(12, Math.max(2, Number(process.env.HUDDLE_MAX_PEOPLE) || 8));
  },
  get stunUrls() {
    return list(process.env.STUN_URLS ?? "stun:stun.l.google.com:19302");
  },
  get turnUrls() {
    return list(process.env.TURN_URLS);
  },
  get turnSecret() {
    return process.env.TURN_SECRET ?? "";
  },
  get relayOnly() {
    return process.env.HUDDLE_RELAY_ONLY === "1";
  },
};

const huddles = new Map<string, Huddle>();

/** coturn "TURN REST API" logins: valid 12 hours, made from the shared secret, so it never reaches a browser. */
export function iceServers(userId: string) {
  const servers: { urls: string[]; username?: string; credential?: string }[] = [];
  if (config.stunUrls.length) servers.push({ urls: config.stunUrls });
  if (config.turnUrls.length && config.turnSecret) {
    const username = `${Math.floor(Date.now() / 1000) + 12 * 3600}:${userId}`;
    servers.push({ urls: config.turnUrls, username, credential: createHmac("sha1", config.turnSecret).update(username).digest("base64") });
  }
  return servers;
}

export function publicState(h: Huddle | undefined, courseId: string) {
  return {
    courseId,
    live: !!h,
    startedAt: h?.startedAt ?? null,
    people: h ? [...h.people.values()].map(({ userId, name, lead, muted, video, screen, joinedAt }) => ({ userId, name, lead, muted, video, screen, joinedAt })) : [],
    max: config.maxPeople,
  };
}

/** After a restart nobody is connected, so any huddle left open in the database has ended. */
export async function closeStaleHuddles(db: NodePgDatabase<typeof s>) {
  await db.update(s.huddles).set({ endedAt: new Date() }).where(isNull(s.huddles.endedAt));
  await attendEndAll(db);
}

export function registerHuddleEvents(io: Server, socket: Socket, db: NodePgDatabase<typeof s>, userId: string) {
  const announce = (courseId: string) => io.to(`course:${courseId}`).emit("huddle:state", publicState(huddles.get(courseId), courseId));

  const finish = async (h: Huddle) => {
    huddles.delete(h.courseId);
    await db.update(s.huddles).set({ endedAt: new Date(), peakPeople: h.peak }).where(eq(s.huddles.id, h.id)).catch(() => undefined);
    await attendEndAll(db, h.id);
  };

  const leave = async (courseId: string, reason: "left" | "disconnected" = "left") => {
    const h = huddles.get(courseId);
    const me = h?.people.get(userId);
    if (!h || !me || me.socketId !== socket.id) return;
    h.people.delete(userId);
    void attendLeave(db, h.id, userId);
    socket.leave(`huddle:${courseId}`);
    io.to(`huddle:${courseId}`).emit("huddle:left", { courseId, userId, reason });
    // Staff-led: it ends when the last member of staff leaves, or when everyone has gone.
    if (!h.people.size || ![...h.people.values()].some((p) => p.lead)) {
      io.to(`huddle:${courseId}`).emit("huddle:ended-here", { courseId, reason: "The huddle has ended." });
      io.in(`huddle:${courseId}`).socketsLeave(`huddle:${courseId}`);
      await finish(h);
    }
    announce(courseId);
  };

  // Watch a course for "live now" (the lesson player and dashboards do this).
  socket.on("course:watch", async (payload: { courseId?: string }, ack?: (v: unknown) => void) => {
    const courseId = String(payload?.courseId ?? "");
    const access = await courseAccess(db, userId, courseId);
    if (!access?.canJoin) return ack?.({ error: "no access" });
    socket.join(`course:${courseId}`);
    ack?.({ ok: true, canLead: access.canLead, state: publicState(huddles.get(courseId), courseId) });
  });

  socket.on("huddle:join", async (payload: { courseId?: string; lessonId?: string; media?: Partial<Media> }, ack?: (v: unknown) => void) => {
    const reply = typeof ack === "function" ? ack : () => undefined;
    const courseId = String(payload?.courseId ?? "");
    const access = await courseAccess(db, userId, courseId);
    if (!access?.canJoin) return reply({ error: "You can't join a huddle in this course." });
    let h = huddles.get(courseId);
    if (!h && !access.canLead) return reply({ error: "There's no live huddle right now. Your instructor starts them." });
    if (h && !h.people.has(userId) && h.people.size >= config.maxPeople) return reply({ error: `This huddle is full (${config.maxPeople} people).` });
    if (!h) {
      const lessonId = /^[0-9a-f-]{36}$/.test(String(payload?.lessonId ?? "")) ? String(payload!.lessonId) : null;
      const [row] = await db.insert(s.huddles).values({ schoolId: access.school.id, courseId, lessonId, startedById: userId }).returning();
      h = { id: row.id, courseId, startedAt: Date.now(), startedBy: userId, people: new Map(), peak: 0 };
      huddles.set(courseId, h);
    }
    // Joining again from another tab or device takes over from the old one.
    const previous = h.people.get(userId);
    if (previous && previous.socketId !== socket.id) {
      io.to(previous.socketId).emit("huddle:ended-here", { courseId, reason: "You joined from another tab or device." });
      io.in(previous.socketId).socketsLeave(`huddle:${courseId}`);
      io.to(`huddle:${courseId}`).emit("huddle:left", { courseId, userId });
    }
    const others = [...h.people.values()].filter((p) => p.userId !== userId).map((p) => p.userId);
    h.people.set(userId, {
      userId,
      name: access.name,
      lead: access.canLead,
      socketId: socket.id,
      joinedAt: Date.now(),
      muted: !!payload?.media?.muted,
      video: !!payload?.media?.video,
      screen: false,
    });
    h.peak = Math.max(h.peak, h.people.size);
    if (!previous) void attendJoin(db, { kind: "huddle", sessionId: h.id, schoolId: access.school.id, courseId, userId, staff: access.canLead });
    socket.join(`huddle:${courseId}`);
    socket.join(`course:${courseId}`);
    socket.to(`huddle:${courseId}`).emit("huddle:joined", { courseId, userId });
    announce(courseId);
    // The newcomer calls everyone already there.
    reply({ ok: true, iceServers: iceServers(userId), relayOnly: config.relayOnly && config.turnUrls.length > 0, peers: others, state: publicState(h, courseId) });
  });

  socket.on("huddle:signal", (payload: { courseId?: string; to?: string; data?: unknown }) => {
    const h = huddles.get(String(payload?.courseId ?? ""));
    const me = h?.people.get(userId);
    const them = h?.people.get(String(payload?.to ?? ""));
    if (!h || !me || me.socketId !== socket.id || !them) return;
    // Offers, answers and network candidates are small; anything large is not a signal.
    if (JSON.stringify(payload.data ?? null).length > 64_000) return;
    io.to(them.socketId).emit("huddle:signal", { courseId: h.courseId, from: userId, data: payload.data });
  });

  socket.on("huddle:media", (payload: { courseId?: string } & Partial<Media>) => {
    const h = huddles.get(String(payload?.courseId ?? ""));
    const me = h?.people.get(userId);
    if (!h || !me || me.socketId !== socket.id) return;
    if (typeof payload.muted === "boolean") me.muted = payload.muted;
    if (typeof payload.video === "boolean") me.video = payload.video;
    if (typeof payload.screen === "boolean") me.screen = payload.screen;
    announce(h.courseId);
  });

  /** Staff: end it for everyone. */
  socket.on("huddle:end", async (payload: { courseId?: string }) => {
    const courseId = String(payload?.courseId ?? "");
    const h = huddles.get(courseId);
    if (!h || !h.people.get(userId)?.lead) return;
    io.to(`huddle:${courseId}`).emit("huddle:ended-here", { courseId, reason: "The instructor ended the huddle." });
    io.in(`huddle:${courseId}`).socketsLeave(`huddle:${courseId}`);
    await finish(h);
    announce(courseId);
  });

  socket.on("huddle:leave", (payload: { courseId?: string }) => void leave(String(payload?.courseId ?? "")));

  socket.on("disconnect", () => {
    for (const h of [...huddles.values()]) if (h.people.get(userId)?.socketId === socket.id) void leave(h.courseId, "disconnected");
  });
}

export function resetHuddles() {
  huddles.clear();
}
