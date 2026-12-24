"use client";

import type { Socket } from "socket.io-client";

/** Ported from Accord's web/src/lib/huddle.ts, keyed by course instead of channel. */

export type HuddlePerson = { userId: string; name: string; lead: boolean; muted: boolean; video: boolean; screen: boolean; joinedAt: number };
export type HuddleState = { courseId: string; live: boolean; startedAt: number | null; people: HuddlePerson[]; max: number };

export interface Peer {
  userId: string;
  stream: MediaStream;
  video: Map<string, MediaStream>;
  labels: { camera?: string; screen?: string };
  connection: RTCPeerConnection;
  state: RTCPeerConnectionState;
}

type Signal = { description: RTCSessionDescriptionInit } | { candidate: RTCIceCandidateInit } | { labels: { camera?: string; screen?: string } };

export function peerVideo(peer: Peer, kind: "camera" | "screen"): MediaStream | null {
  const live = [...peer.video.entries()].filter(([, s]) => s.getVideoTracks().some((t) => t.readyState === "live"));
  const id = peer.labels[kind];
  if (id) return live.find(([k]) => k === id)?.[1] ?? null;
  return kind === "camera" ? (live.find(([k]) => k !== peer.labels.screen)?.[1] ?? null) : null;
}

/**
 * One live huddle in this tab. Everyone connects to everyone (a mesh), using "perfect negotiation" so
 * either side can change what it sends (camera on, screen share) without the two offers colliding.
 */
export class HuddleCall {
  local: MediaStream | null = null;
  screen: MediaStream | null = null;
  camera: MediaStream | null = null;
  muted = false;
  peers = new Map<string, Peer>();
  private ice: RTCIceServer[] = [];
  private relayOnly = false;
  private listeners = new Set<() => void>();
  private makingOffer = new Map<string, boolean>();
  private ignoreOffer = new Map<string, boolean>();
  private pending = new Map<string, RTCIceCandidateInit[]>();
  private retries = new Map<string, number>();
  closed = false;

  constructor(
    private socket: Socket,
    readonly courseId: string,
    readonly me: string,
    private lessonId: string | null,
  ) {}

  onChange(fn: () => void) {
    this.listeners.add(fn);
    return () => void this.listeners.delete(fn);
  }
  private changed() {
    for (const fn of this.listeners) fn();
  }

  /** Asks for the microphone, then joins. Throws a readable message on failure. */
  async start() {
    try {
      this.local = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true }, video: false });
    } catch (error) {
      const name = (error as DOMException)?.name;
      if (name === "NotAllowedError") throw new Error("Allow microphone access to join the huddle.");
      if (name === "NotFoundError") throw new Error("No microphone was found on this device.");
      throw new Error("The microphone couldn't be started.");
    }
    this.socket.on("huddle:signal", this.onSignal);
    this.socket.on("huddle:left", this.onLeft);
    this.socket.on("connect", this.onReconnect);
    await this.join();
  }

  private async join() {
    const reply = await new Promise<{ error?: string; iceServers?: RTCIceServer[]; relayOnly?: boolean; peers?: string[] }>((resolve) =>
      this.socket
        .timeout(10_000)
        .emit("huddle:join", { courseId: this.courseId, lessonId: this.lessonId, media: { muted: this.muted, video: !!this.camera } }, (err: unknown, value: never) =>
          resolve(err ? { error: "The huddle couldn't be reached. Check your connection." } : value),
        ),
    );
    if (reply.error) {
      this.stopTracks();
      this.detach();
      throw new Error(reply.error);
    }
    this.ice = reply.iceServers ?? [];
    this.relayOnly = !!reply.relayOnly;
    for (const userId of reply.peers ?? []) this.connect(userId);
    this.changed();
  }

  private onReconnect = () => {
    if (this.closed) return;
    for (const p of this.peers.values()) p.connection.close();
    this.peers.clear();
    void this.join().catch(() => this.leave());
  };

  private polite(other: string) {
    return this.me < other;
  }

  private send(to: string, data: Signal) {
    this.socket.emit("huddle:signal", { courseId: this.courseId, to, data });
  }

  private connect(userId: string): Peer {
    const existing = this.peers.get(userId);
    if (existing) return existing;
    const connection = new RTCPeerConnection({ iceServers: this.ice, iceTransportPolicy: this.relayOnly ? "relay" : "all" });
    const peer: Peer = { userId, connection, stream: new MediaStream(), video: new Map(), labels: {}, state: connection.connectionState };
    this.peers.set(userId, peer);
    for (const [track, stream] of this.outgoing()) connection.addTrack(track, stream);
    this.send(userId, { labels: this.labels() });

    connection.onnegotiationneeded = async () => {
      try {
        this.makingOffer.set(userId, true);
        await connection.setLocalDescription();
        this.send(userId, { description: connection.localDescription!.toJSON() });
      } catch (e) {
        console.warn("[huddle] offer failed", e);
      } finally {
        this.makingOffer.set(userId, false);
      }
    };
    connection.onicecandidate = ({ candidate }) => {
      if (candidate) this.send(userId, { candidate: candidate.toJSON() });
    };
    connection.ontrack = ({ track, streams }) => {
      let home = peer.stream;
      if (track.kind === "video") {
        const id = streams[0]?.id ?? track.id;
        home = peer.video.get(id) ?? new MediaStream();
        peer.video.set(id, home);
      }
      home.addTrack(track);
      track.onended = () => {
        home.removeTrack(track);
        this.changed();
      };
      track.onmute = () => this.changed();
      track.onunmute = () => this.changed();
      this.changed();
    };
    connection.onconnectionstatechange = () => {
      peer.state = connection.connectionState;
      // A dropped link gets a fresh start, a few times, before we give up on it.
      if (connection.connectionState === "failed") {
        const tries = (this.retries.get(userId) ?? 0) + 1;
        this.retries.set(userId, tries);
        if (tries <= 3) connection.restartIce();
      }
      if (connection.connectionState === "connected") this.retries.set(userId, 0);
      this.changed();
    };
    this.changed();
    return peer;
  }

  private onSignal = async (payload: { courseId: string; from: string; data: Signal }) => {
    if (payload.courseId !== this.courseId || this.closed) return;
    const userId = payload.from;
    const peer = this.peers.get(userId) ?? this.connect(userId);
    const pc = peer.connection;
    try {
      if ("description" in payload.data) {
        const d = payload.data.description;
        const collision = d.type === "offer" && (this.makingOffer.get(userId) || pc.signalingState !== "stable");
        const ignore = !this.polite(userId) && collision;
        this.ignoreOffer.set(userId, ignore);
        if (ignore) return;
        await pc.setRemoteDescription(d);
        for (const c of this.pending.get(userId) ?? []) await pc.addIceCandidate(c).catch(() => undefined);
        this.pending.delete(userId);
        if (d.type === "offer") {
          await pc.setLocalDescription();
          this.send(userId, { description: pc.localDescription!.toJSON() });
        }
      } else if ("labels" in payload.data) {
        peer.labels = payload.data.labels ?? {};
        this.changed();
      } else if ("candidate" in payload.data) {
        if (!pc.remoteDescription) {
          this.pending.set(userId, [...(this.pending.get(userId) ?? []), payload.data.candidate]);
          return;
        }
        await pc.addIceCandidate(payload.data.candidate).catch((e) => {
          if (!this.ignoreOffer.get(userId)) throw e;
        });
      }
    } catch (e) {
      console.warn("[huddle] signal failed", e);
    }
  };

  private onLeft = (payload: { courseId: string; userId: string }) => {
    if (payload.courseId !== this.courseId) return;
    this.peers.get(payload.userId)?.connection.close();
    this.peers.delete(payload.userId);
    this.changed();
  };

  private outgoing(): [MediaStreamTrack, MediaStream][] {
    const out: [MediaStreamTrack, MediaStream][] = [];
    for (const stream of [this.local, this.camera, this.screen]) {
      if (!stream) continue;
      for (const track of stream.getTracks()) if (track.kind === "audio" ? stream === this.local : true) out.push([track, stream]);
    }
    return out;
  }

  private labels() {
    return { camera: this.camera?.id, screen: this.screen?.id };
  }

  /** Adds or removes a track on every connection; renegotiation follows by itself. */
  private publish(track: MediaStreamTrack | null, previous: MediaStreamTrack | null, stream: MediaStream | null) {
    for (const [userId, { connection }] of this.peers) {
      const sender = previous ? connection.getSenders().find((s) => s.track === previous) : null;
      if (sender) connection.removeTrack(sender);
      if (track && stream) connection.addTrack(track, stream);
      this.send(userId, { labels: this.labels() });
    }
  }

  setMuted(muted: boolean) {
    this.muted = muted;
    for (const t of this.local?.getAudioTracks() ?? []) t.enabled = !muted;
    this.socket.emit("huddle:media", { courseId: this.courseId, muted });
    this.changed();
  }

  async setCamera(on: boolean) {
    if (on && !this.camera) {
      try {
        this.camera = await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 20 } } });
      } catch {
        throw new Error("The camera couldn't be started. Check that this site may use it.");
      }
      this.publish(this.camera.getVideoTracks()[0], null, this.camera);
    } else if (!on && this.camera) {
      const track = this.camera.getVideoTracks()[0] ?? null;
      for (const t of this.camera.getTracks()) t.stop();
      this.camera = null;
      this.publish(null, track, null);
    }
    this.socket.emit("huddle:media", { courseId: this.courseId, video: !!this.camera });
    this.changed();
  }

  get canShareScreen() {
    return typeof navigator.mediaDevices?.getDisplayMedia === "function";
  }

  async setScreen(on: boolean) {
    if (on && !this.screen) {
      try {
        this.screen = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: { ideal: 15 } }, audio: false });
      } catch {
        return; // cancelled the picker
      }
      const track = this.screen.getVideoTracks()[0];
      track.contentHint = "detail";
      track.onended = () => void this.setScreen(false);
      this.publish(track, null, this.screen);
    } else if (!on && this.screen) {
      const track = this.screen.getVideoTracks()[0] ?? null;
      for (const t of this.screen.getTracks()) t.stop();
      this.screen = null;
      this.publish(null, track, null);
    }
    this.socket.emit("huddle:media", { courseId: this.courseId, screen: !!this.screen });
    this.changed();
  }

  private stopTracks() {
    for (const s of [this.local, this.camera, this.screen]) for (const t of s?.getTracks() ?? []) t.stop();
  }

  private detach() {
    this.socket.off("huddle:signal", this.onSignal);
    this.socket.off("huddle:left", this.onLeft);
    this.socket.off("connect", this.onReconnect);
  }

  /** Leave quietly (`notify` false when the server already ended it). */
  leave(notify = true) {
    if (this.closed) return;
    this.closed = true;
    if (notify) this.socket.emit("huddle:leave", { courseId: this.courseId });
    for (const p of this.peers.values()) p.connection.close();
    this.peers.clear();
    this.stopTracks();
    this.detach();
    this.changed();
  }

  end() {
    this.socket.emit("huddle:end", { courseId: this.courseId });
    this.leave(false);
  }
}

/** Measures how loud a stream is, for the "speaking" ring. */
export function watchLevel(stream: MediaStream, onLevel: (speaking: boolean) => void): () => void {
  if (!stream.getAudioTracks().length) return () => undefined;
  const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return () => undefined;
  const ctx = new Ctx();
  const source = ctx.createMediaStreamSource(stream);
  const analyser = ctx.createAnalyser();
  analyser.fftSize = 512;
  source.connect(analyser);
  const data = new Uint8Array(analyser.fftSize);
  let speaking = false;
  let quietSince = 0;
  const timer = window.setInterval(() => {
    analyser.getByteTimeDomainData(data);
    let sum = 0;
    for (const v of data) sum += (v - 128) ** 2;
    const loud = Math.sqrt(sum / data.length) > 6;
    const t = performance.now();
    if (loud) quietSince = t;
    const next = loud || t - quietSince < 300;
    if (next !== speaking) {
      speaking = next;
      onLevel(speaking);
    }
  }, 120);
  return () => {
    window.clearInterval(timer);
    source.disconnect();
    void ctx.close();
  };
}
