/**
 * Learnify's realtime service: WebSocket signalling for live huddles, and the shared editor for code-alongs.
 * Runs beside the Next.js app (docker compose service "realtime", port 3001) and shares its database
 * and APP_SECRET. Browsers connect with a short-lived pass the app gives them (lib/realtime/token.ts).
 */
import { createServer } from "node:http";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { Server } from "socket.io";
import * as schema from "../src/db/schema";
import { verifyRealtimeToken } from "../src/lib/realtime/token";
import { alertNow } from "../src/lib/alerts-core";
import { closeStaleHuddles, registerHuddleEvents } from "./huddles";
import { closeStaleCodeAlongs, registerPairEvents } from "./pair";

const port = Number(process.env.REALTIME_PORT ?? 3001);
const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 5 });
const db = drizzle(pool, { schema });

const origins = [process.env.APP_URL, ...(process.env.REALTIME_ALLOWED_ORIGINS ?? "").split(",")].map((o) => o?.trim().replace(/\/$/, "")).filter(Boolean) as string[];

const http = createServer((req, res) => {
  if (req.url === "/health") {
    res.writeHead(200, { "content-type": "application/json" }).end('{"ok":true}');
    return;
  }
  res.writeHead(404).end();
});

const io = new Server(http, {
  path: "/socket.io",
  serveClient: false,
  // Code-along output can carry a plot of a few hundred KB, and a data file goes runner-side only.
  maxHttpBufferSize: 3e6,
  cors: { origin: origins.length ? origins : true, credentials: false },
});

io.use((socket, next) => {
  const userId = verifyRealtimeToken(socket.handshake.auth?.token);
  if (!userId) return next(new Error("unauthorized"));
  socket.data.userId = userId;
  next();
});

io.on("connection", (socket) => {
  registerHuddleEvents(io, socket, db, socket.data.userId as string);
  registerPairEvents(io, socket, db, socket.data.userId as string);
});

async function main() {
  if ((process.env.APP_SECRET ?? "").length < 16) throw new Error("APP_SECRET must be set (the same value as the app's).");
  await closeStaleHuddles(db);
  await closeStaleCodeAlongs(db);
  http.listen(port, () => console.log(`[realtime] listening on :${port}`));
}

main().catch((e) => {
  console.error("[realtime]", e);
  process.exit(1);
});

// Tell the operator about crashes (ALERT_WEBHOOK_URL); Docker restarts the service.
process.on("uncaughtException", (e) => {
  void alertNow({ source: "realtime", title: `crashed: ${e.message}`, detail: e.stack }).finally(() => process.exit(1));
});
process.on("unhandledRejection", (e) => void alertNow({ source: "realtime", title: `unhandled error: ${(e as Error)?.message ?? String(e)}`, detail: (e as Error)?.stack }));

for (const sig of ["SIGTERM", "SIGINT"] as const) process.on(sig, () => io.close(() => pool.end().then(() => process.exit(0))));
