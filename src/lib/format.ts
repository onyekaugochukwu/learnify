import { env } from "./env";

const tz = () => env.timezone;

export function fmtDate(d: Date | null | undefined, style: "short" | "long" = "short") {
  if (!d) return "—";
  return new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: style === "long" ? "long" : "short",
    year: "numeric",
    timeZone: tz(),
  }).format(d);
}

export function fmtDateTime(d: Date | null | undefined) {
  if (!d) return "—";
  return new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZone: tz(),
    timeZoneName: "short",
  }).format(d);
}

export function fmtTime(d: Date) {
  return new Intl.DateTimeFormat("en-GB", { hour: "numeric", minute: "2-digit", timeZone: tz(), timeZoneName: "short" }).format(d);
}

export function monthDay(d: Date) {
  const parts = new Intl.DateTimeFormat("en-GB", { day: "2-digit", month: "short", timeZone: tz() }).formatToParts(d);
  return {
    month: parts.find((p) => p.type === "month")?.value.toUpperCase() ?? "",
    day: parts.find((p) => p.type === "day")?.value ?? "",
  };
}

export function relative(d: Date, now = new Date()) {
  const diff = (now.getTime() - d.getTime()) / 1000;
  if (diff < 60) return "just now";
  if (diff < 3600) return `${Math.floor(diff / 60)} min ago`;
  if (diff < 86400) return `${Math.floor(diff / 3600)} h ago`;
  if (diff < 86400 * 7) return `${Math.floor(diff / 86400)} days ago`;
  return fmtDate(d);
}

/** Value for <input type="datetime-local"> in the app timezone. */
export function toLocalInput(d: Date | null | undefined) {
  if (!d) return "";
  const parts = new Intl.DateTimeFormat("en-CA", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
    timeZone: tz(),
  }).formatToParts(d);
  const g = (t: string) => parts.find((p) => p.type === t)?.value ?? "00";
  return `${g("year")}-${g("month")}-${g("day")}T${g("hour") === "24" ? "00" : g("hour")}:${g("minute")}`;
}

/** Parse a datetime-local value as wall-clock time in the app timezone. */
export function fromLocalInput(value: string | null | undefined): Date | null {
  if (!value) return null;
  const asUtc = new Date(`${value}:00Z`);
  if (Number.isNaN(asUtc.getTime())) return null;
  // Find the timezone offset at that moment and correct for it.
  const shown = new Date(toLocalInput(asUtc) + ":00Z");
  return new Date(asUtc.getTime() - (shown.getTime() - asUtc.getTime()));
}

export function slugify(s: string) {
  return s
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
}
