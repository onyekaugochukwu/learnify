"use client";

import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { HuddleCall, peerVideo, watchLevel, type HuddleState } from "@/lib/huddle/call";
import { realtimeSocket } from "@/lib/huddle/socket";
import { btn, cx } from "./ui";

const I = {
  mic: <path d="M12 3a3 3 0 0 1 3 3v6a3 3 0 0 1-6 0V6a3 3 0 0 1 3-3zM5 11a7 7 0 0 0 14 0M12 18v3" />,
  micOff: <path d="M3 3l18 18M9 9v3a3 3 0 0 0 5.1 2.1M15 9.3V6a3 3 0 0 0-5.7-1.3M5 11a7 7 0 0 0 11.6 5.3M19 11a7 7 0 0 1-.6 2.8M12 18v3" />,
  cam: <path d="M15 10l5-3v10l-5-3zM3 7h12v10H3z" />,
  camOff: <path d="M3 3l18 18M15 10l5-3v10l-5-3M10 7h5v5M3 7h2m-2 0v10h12v-2" />,
  screen: <path d="M3 4h18v12H3zM8 20h8M12 16v4" />,
  phone: <path d="M3 15c5-5 13-5 18 0l-2.5 2.5-3-1.5v-2.5a10 10 0 0 0-7 0V16l-3 1.5z" />,
  expand: <path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" />,
  shrink: <path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5" />,
};
const Icon = ({ d, size = 18 }: { d: React.ReactNode; size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {d}
  </svg>
);

const initials = (name: string) => name.split(/\s+/).map((p) => p[0]).join("").slice(0, 2).toUpperCase();

function Video({ stream, muted = true, className }: { stream: MediaStream; muted?: boolean; className?: string }) {
  const ref = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    if (ref.current && ref.current.srcObject !== stream) ref.current.srcObject = stream;
  }, [stream]);
  return <video ref={ref} autoPlay playsInline muted={muted} className={className} />;
}

function Audio({ stream }: { stream: MediaStream }) {
  const ref = useRef<HTMLAudioElement>(null);
  useEffect(() => {
    if (ref.current && ref.current.srcObject !== stream) ref.current.srcObject = stream;
  }, [stream]);
  return <audio ref={ref} autoPlay />;
}

function useSpeaking(stream: MediaStream | null | undefined, enabled = true) {
  const [speaking, setSpeaking] = useState(false);
  const tracks = stream?.getAudioTracks().length ?? 0;
  useEffect(() => (stream && enabled ? watchLevel(stream, setSpeaking) : undefined), [stream, tracks, enabled]);
  return speaking;
}

function Tile({ name, stream, audio, muted, lead, me, state }: { name: string; stream: MediaStream | null; audio?: MediaStream | null; muted: boolean; lead: boolean; me?: boolean; state?: string }) {
  const speaking = useSpeaking(audio, !muted);
  return (
    <div
      data-testid="huddle-tile"
      data-state={state ?? "self"}
      data-audio={audio && audio.getAudioTracks().length ? "yes" : "no"}
      className={cx("relative flex aspect-video items-center justify-center overflow-hidden rounded-xl bg-[#23262E]", speaking && "ring-2 ring-mint")}
    >
      {stream ? (
        <Video stream={stream} className={cx("h-full w-full object-cover", me && "-scale-x-100")} />
      ) : (
        <span className="flex h-14 w-14 items-center justify-center rounded-full bg-[var(--accent)] text-lg font-semibold text-white">{initials(name)}</span>
      )}
      <span className="absolute bottom-1.5 left-1.5 flex items-center gap-1 rounded bg-black/55 px-1.5 py-0.5 text-[11px] text-white">
        {muted && <Icon d={I.micOff} size={11} />}
        {me ? "You" : name}
        {lead && " · host"}
        {state && state !== "connected" && state !== "self" && <span className="text-[#F3C9A6]"> · {state === "new" || state === "connecting" ? "connecting" : state}</span>}
      </span>
    </div>
  );
}

/**
 * Live huddles for a course: a "Live now" banner and Join button for students with access, a Start
 * button for the course's staff, and the call itself in a dock at the bottom right.
 */
export function HuddleDock({
  url,
  token,
  courseId,
  lessonId,
  me,
  canLead,
  initialLive,
  autoJoin = false,
}: {
  url: string;
  token: string;
  courseId: string;
  lessonId: string | null;
  me: { id: string; name: string };
  canLead: boolean;
  initialLive: boolean;
  autoJoin?: boolean;
}) {
  const socket = useMemo(() => realtimeSocket(url, token), [url, token]);
  const [state, setState] = useState<HuddleState>({ courseId, live: initialLive, startedAt: null, people: [], max: 8 });
  const [connected, setConnected] = useState(socket.connected);
  const [call, setCall] = useState<HuddleCall | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [big, setBig] = useState(false);
  const autoJoined = useRef(false);
  // Re-render whenever the call changes (tracks, peers, connection states).
  const version = useSyncExternalStore(
    (fn) => (call ? call.onChange(fn) : () => undefined),
    () => (call ? `${call.peers.size}:${[...call.peers.values()].map((p) => `${p.state}${p.stream.getTracks().length}${p.video.size}${p.labels.screen ?? ""}`).join(",")}:${call.muted}:${!!call.camera}:${!!call.screen}:${call.closed}` : "none"),
    () => "none",
  );
  void version;

  useEffect(() => {
    const watch = () =>
      socket.emit("course:watch", { courseId }, (r: { ok?: boolean; state?: HuddleState }) => {
        if (r?.state) setState(r.state);
      });
    const onState = (s: HuddleState) => s.courseId === courseId && setState(s);
    const onEnded = (p: { courseId: string; reason: string }) => {
      if (p.courseId !== courseId) return;
      setCall((c) => {
        c?.leave(false);
        return null;
      });
      setError(p.reason);
    };
    const onConnect = () => {
      setConnected(true);
      watch();
    };
    const onDisconnect = () => setConnected(false);
    socket.on("connect", onConnect);
    socket.on("disconnect", onDisconnect);
    socket.on("huddle:state", onState);
    socket.on("huddle:ended-here", onEnded);
    if (socket.connected) onConnect();
    return () => {
      socket.off("connect", onConnect);
      socket.off("disconnect", onDisconnect);
      socket.off("huddle:state", onState);
      socket.off("huddle:ended-here", onEnded);
    };
  }, [socket, courseId]);

  // Leaving the page leaves the huddle.
  useEffect(() => () => call?.leave(), [call]);

  const join = async () => {
    setError(null);
    setBusy(true);
    const c = new HuddleCall(socket, courseId, me.id, lessonId);
    try {
      await c.start();
      setCall(c);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    if (autoJoin && !autoJoined.current && connected && state.live && !call) {
      autoJoined.current = true;
      void join();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoJoin, connected, state.live, call]);

  const leave = () => {
    call?.leave();
    setCall(null);
  };

  const count = state.people.length;
  const inCall = !!call && !call.closed;
  const dockRef = useRef<HTMLElement>(null);
  // While the dock covers the bottom of a narrow screen, leave room under the page so nothing is hidden.
  useEffect(() => {
    const dock = dockRef.current;
    if (!dock) return;
    const fit = () => {
      const narrow = window.innerWidth < 900;
      document.body.style.paddingBottom = narrow ? `${dock.getBoundingClientRect().height + 24}px` : "";
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(dock);
    window.addEventListener("resize", fit);
    return () => {
      ro.disconnect();
      window.removeEventListener("resize", fit);
      document.body.style.paddingBottom = "";
    };
  }, [inCall, big]);

  // Not in the call: a compact control in the header.
  const header = !inCall && (state.live || canLead) && (
    <div className="flex items-center gap-2">
      {state.live ? (
        <button type="button" onClick={join} disabled={busy || !connected} className={btn("dark", "sm", "!bg-[#B42318] hover:!bg-[#912018]")} data-testid="huddle-join">
          <span className="h-2 w-2 animate-pulse rounded-full bg-white" aria-hidden="true" />
          {busy ? "Joining…" : `Live huddle · ${count} ${count === 1 ? "person" : "people"} · Join`}
        </button>
      ) : (
        <button type="button" onClick={join} disabled={busy || !connected} className={btn("outline", "sm")} data-testid="huddle-start" title={connected ? "" : "Connecting to the live service…"}>
          <Icon d={I.mic} size={15} /> {busy ? "Starting…" : "Start live huddle"}
        </button>
      )}
    </div>
  );

  const screenPeer = call ? [...call.peers.values()].find((p) => peerVideo(p, "screen")) : undefined;
  const sharing = call?.screen ?? (screenPeer ? peerVideo(screenPeer, "screen") : null);
  const names = new Map(state.people.map((p) => [p.userId, p]));

  return (
    <>
      {header}
      {error && !inCall && (
        <p role="status" className="fixed right-4 bottom-4 z-30 max-w-sm rounded-xl bg-ink px-4 py-3 text-sm text-white shadow-xl">
          {error}{" "}
          <button className="ml-2 underline" onClick={() => setError(null)}>OK</button>
        </p>
      )}
      {inCall && call && (
        <section
          ref={dockRef}
          aria-label="Live huddle"
          data-testid="huddle-dock"
          className={cx(
            "fixed z-30 flex flex-col gap-3 bg-ink p-3 text-white shadow-2xl",
            big ? "inset-3 rounded-2xl" : "right-4 bottom-4 w-[min(420px,calc(100vw-2rem))] rounded-2xl",
          )}
        >
          <div className="flex items-center gap-2 text-sm">
            <span className="h-2 w-2 animate-pulse rounded-full bg-[#F04438]" aria-hidden="true" />
            <span className="grow font-semibold">Live huddle · {count} of {state.max}</span>
            <button type="button" onClick={() => setBig(!big)} aria-label={big ? "Make smaller" : "Make bigger"} className="rounded p-1.5 hover:bg-white/10">
              <Icon d={big ? I.shrink : I.expand} size={16} />
            </button>
          </div>
          {sharing && (
            <div className={cx("overflow-hidden rounded-xl bg-black", big ? "min-h-0 grow" : "aspect-video")}>
              <Video stream={sharing} className="h-full w-full object-contain" />
            </div>
          )}
          <div
            className={cx(
              "grid gap-2",
              !big && "grid-cols-2",
              big && !sharing && "min-h-0 grow content-center grid-cols-[repeat(auto-fit,minmax(min(100%,340px),1fr))] overflow-y-auto",
              big && sharing && "max-h-40 shrink-0 grid-cols-[repeat(auto-fill,minmax(180px,1fr))] overflow-y-auto",
            )}
          >
            <Tile name={me.name} stream={call.camera} audio={call.local} muted={call.muted} lead={canLead} me />
            {[...call.peers.values()].map((p) => {
              const info = names.get(p.userId);
              return (
                <Tile
                  key={p.userId}
                  name={info?.name ?? "Someone"}
                  stream={peerVideo(p, "camera")}
                  audio={p.stream}
                  muted={info?.muted ?? false}
                  lead={info?.lead ?? false}
                  state={p.state}
                />
              );
            })}
          </div>
          {[...call.peers.values()].map((p) => (
            <Audio key={p.userId} stream={p.stream} />
          ))}
          <div className={cx("flex flex-wrap items-center justify-center gap-2", big && "mt-auto pt-1")}>
            <button type="button" onClick={() => call.setMuted(!call.muted)} aria-pressed={call.muted} className={cx("flex h-11 w-11 items-center justify-center rounded-full", call.muted ? "bg-white text-ink" : "bg-white/15 hover:bg-white/25")} aria-label={call.muted ? "Unmute" : "Mute"}>
              <Icon d={call.muted ? I.micOff : I.mic} />
            </button>
            <button
              type="button"
              onClick={() => call.setCamera(!call.camera).catch((e) => setError((e as Error).message))}
              aria-pressed={!!call.camera}
              className={cx("flex h-11 w-11 items-center justify-center rounded-full", call.camera ? "bg-white text-ink" : "bg-white/15 hover:bg-white/25")}
              aria-label={call.camera ? "Turn camera off" : "Turn camera on"}
            >
              <Icon d={call.camera ? I.cam : I.camOff} />
            </button>
            {call.canShareScreen && (
              <button type="button" onClick={() => call.setScreen(!call.screen)} aria-pressed={!!call.screen} className={cx("flex h-11 w-11 items-center justify-center rounded-full", call.screen ? "bg-white text-ink" : "bg-white/15 hover:bg-white/25")} aria-label={call.screen ? "Stop sharing" : "Share your screen"}>
                <Icon d={I.screen} />
              </button>
            )}
            <button type="button" onClick={leave} className="flex h-11 items-center gap-2 rounded-full bg-[#B42318] px-4 text-sm font-semibold hover:bg-[#912018]" data-testid="huddle-leave">
              <Icon d={I.phone} /> Leave
            </button>
            {canLead && (
              <button
                type="button"
                onClick={() => {
                  if (confirm("End the huddle for everyone?")) {
                    call.end();
                    setCall(null);
                  }
                }}
                className="h-11 rounded-full px-3 text-sm text-white/80 underline-offset-2 hover:underline"
              >
                End for everyone
              </button>
            )}
          </div>
          {error && <p className="text-center text-xs text-[#F3C9A6]">{error}</p>}
        </section>
      )}
    </>
  );
}
