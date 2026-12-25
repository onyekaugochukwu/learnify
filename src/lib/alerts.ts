import "server-only";
import { env } from "./env";
import { sendMail } from "./mail";
import { type Alert, alertText, sendWebhookAlert, shouldSend } from "./alerts-core";

export const alertsConfigured = () => !!(process.env.ALERT_WEBHOOK_URL || process.env.ALERT_EMAIL);

/** Tell the operator something went wrong: webhook and/or email, throttled. */
export async function alert(a: Alert, opts: { force?: boolean } = {}) {
  console.error(`[alert] ${a.source}: ${a.title}${a.detail ? ` – ${a.detail.split("\n")[0]}` : ""}`);
  if (!opts.force && !shouldSend(`${a.source}|${a.title}`)) return { webhook: false, email: false };
  const webhook = await sendWebhookAlert(a);
  let email = false;
  if (process.env.ALERT_EMAIL) {
    email = await sendMail({
      to: process.env.ALERT_EMAIL,
      subject: `[${env.appName}] ${a.source}: ${a.title}`.slice(0, 180),
      lines: alertText(a).split("\n"),
      footer: { text: "Sent because ALERT_EMAIL is set on this server. Repeats of the same error are held back for 15 minutes." },
    });
  }
  return { webhook, email };
}
