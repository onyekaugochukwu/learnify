import "server-only";
import nodemailer, { type Transporter } from "nodemailer";
import { env } from "./env";

let transport: Transporter | null | undefined;

function getTransport() {
  if (transport !== undefined) return transport;
  if (process.env.SMTP_URL) {
    transport = nodemailer.createTransport(process.env.SMTP_URL);
  } else if (process.env.SMTP_HOST) {
    transport = nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port: Number(process.env.SMTP_PORT ?? 587),
      secure: process.env.SMTP_SECURE === "true",
      auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS } : undefined,
    });
  } else {
    transport = null;
  }
  return transport;
}

function escapeHtml(s: string) {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}

/**
 * Sends a simple branded email. Without SMTP settings the message is
 * printed to the server log, which is handy in development.
 */
export async function sendMail(opts: { to: string; subject: string; lines: string[]; action?: { label: string; url: string } }) {
  const text = [...opts.lines, opts.action ? `\n${opts.action.label}: ${opts.action.url}` : ""].join("\n\n");
  const html = `<div style="font-family:Arial,sans-serif;max-width:520px;margin:auto;color:#16181D">
    <p style="font-size:18px;font-weight:bold">${escapeHtml(env.appName)}</p>
    ${opts.lines.map((l) => `<p style="font-size:15px;line-height:1.5">${escapeHtml(l)}</p>`).join("")}
    ${
      opts.action
        ? `<p><a href="${escapeHtml(opts.action.url)}" style="display:inline-block;background:#0E6B5C;color:#fff;padding:12px 18px;border-radius:8px;text-decoration:none;font-weight:bold">${escapeHtml(opts.action.label)}</a></p>
           <p style="font-size:12px;color:#5A5D66">Or paste this link into your browser: ${escapeHtml(opts.action.url)}</p>`
        : ""
    }</div>`;

  const t = getTransport();
  if (!t) {
    console.info(`\n[mail] To: ${opts.to}\n[mail] Subject: ${opts.subject}\n${text}\n`);
    return;
  }
  try {
    await t.sendMail({ from: env.mailFrom, to: opts.to, subject: opts.subject, text, html });
  } catch (err) {
    console.error("[mail] failed to send", err);
  }
}
