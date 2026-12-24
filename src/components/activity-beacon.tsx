"use client";

import { useEffect } from "react";

const BEAT_MS = 30_000;
const IDLE_MS = 5 * 60_000;

/**
 * Tells the server every 30 seconds that this lesson is open, but only while the tab is visible
 * and the learner did something in the last five minutes or a video or audio is playing.
 */
export function ActivityBeacon({ lessonId }: { lessonId: string }) {
  useEffect(() => {
    let lastInput = Date.now();
    const input = () => (lastInput = Date.now());
    const events = ["pointerdown", "keydown", "scroll", "pointermove", "touchstart"] as const;
    for (const e of events) window.addEventListener(e, input, { passive: true, capture: true });
    const playing = () => [...document.querySelectorAll("video, audio")].some((m) => !(m as HTMLMediaElement).paused);
    const beat = () => {
      if (document.visibilityState !== "visible") return;
      if (Date.now() - lastInput > IDLE_MS && !playing()) return;
      void fetch("/api/activity", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ lessonId }), keepalive: true }).catch(() => undefined);
    };
    const timer = setInterval(beat, BEAT_MS);
    // Embedded players (YouTube, Vimeo) take focus away from the page while playing: that counts as active.
    const blur = () => document.activeElement instanceof HTMLIFrameElement && input();
    window.addEventListener("blur", blur);
    return () => {
      clearInterval(timer);
      window.removeEventListener("blur", blur);
      for (const e of events) window.removeEventListener(e, input, { capture: true });
    };
  }, [lessonId]);
  return null;
}
