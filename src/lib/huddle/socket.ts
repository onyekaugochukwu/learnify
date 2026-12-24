"use client";

import { io, type Socket } from "socket.io-client";

let socket: Socket | null = null;
let key = "";

/** One realtime connection per tab, to REALTIME_PUBLIC_URL (or this site, behind a reverse proxy). */
export function realtimeSocket(url: string, token: string): Socket {
  const k = `${url}|${token}`;
  if (socket && key === k) return socket;
  socket?.disconnect();
  key = k;
  socket = io(url || undefined, { path: "/socket.io", auth: { token }, transports: ["websocket", "polling"], reconnectionDelayMax: 8000 });
  return socket;
}
