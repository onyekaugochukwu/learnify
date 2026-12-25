/**
 * Error and failure alerts to a chat webhook (Slack, Discord, Teams, or anything that takes JSON).
 * No Next.js imports, so the realtime service can use it too. Request data (forms, cookies) is never
 * included: only where it happened and the error message.
 */

const SAME_ALERT_GAP_MS = 15 * 60_000;
const MAX_PER_HOUR = 20;
const recent = new Map<string, number>();
let hourStart = 0;
let hourCount = 0;

export type Alert = { title: string; detail?: string; source: string };

/** Whether to send now: the same alert at most every 15 minutes, and at most 20 an hour overall. */
export function shouldSend(key: string, now = Date.now()): boolean {
  if (now - hourStart > 3600_000) {
    hourStart = now;
    hourCount = 0;
  }
  const last = recent.get(key);
  if (last && now - last < SAME_ALERT_GAP_MS) return false;
  if (hourCount >= MAX_PER_HOUR) return false;
  recent.set(key, now);
  hourCount++;
  if (recent.size > 500) for (const [k, t] of recent) if (now - t > SAME_ALERT_GAP_MS) recent.delete(k);
  return true;
}

/** For tests. */
export function resetAlertThrottle() {
  recent.clear();
  hourStart = 0;
  hourCount = 0;
}

export function alertText(a: Alert) {
  const host = process.env.APP_URL ? new URL(process.env.APP_URL).host : "Learnify";
  return `⚠️ ${host} · ${a.source}: ${a.title}${a.detail ? `\n${a.detail.slice(0, 1500)}` : ""}`;
}

export async function sendWebhookAlert(a: Alert) {
  const url = process.env.ALERT_WEBHOOK_URL;
  if (!url) return false;
  const text = alertText(a);
  try {
    const res = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ text, content: text.slice(0, 1900) }), signal: AbortSignal.timeout(8000) });
    return res.ok;
  } catch (e) {
    console.error("[alerts] couldn't reach ALERT_WEBHOOK_URL", (e as Error).message);
    return false;
  }
}

/** Alert by webhook only (for the realtime service). */
export async function alertNow(a: Alert) {
  console.error(`[alert] ${a.source}: ${a.title}${a.detail ? ` – ${a.detail.split("\n")[0]}` : ""}`);
  if (!shouldSend(`${a.source}|${a.title}`)) return;
  await sendWebhookAlert(a);
}
