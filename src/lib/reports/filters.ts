/** Report filters: pure, so they can be unit-tested. */

export type Bucket = "day" | "week" | "month";
export const RANGES = { "7d": "Last 7 days", "30d": "Last 30 days", "90d": "Last 90 days", "12m": "Last 12 months", custom: "Custom dates" } as const;
export type RangeKey = keyof typeof RANGES;

export type ReportFilters = {
  range: RangeKey;
  from: Date;
  to: Date;
  bucket: Bucket;
  /** One course picked in the filter, or null for all the courses this person may see. */
  courseId: string | null;
  batchId: string | null;
};

const DAY = 86_400_000;
const uuidOrNull = (v: unknown) => (typeof v === "string" && /^[0-9a-f-]{36}$/.test(v) ? v : null);
const dateOrNull = (v: unknown) => {
  if (typeof v !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return null;
  const d = new Date(`${v}T00:00:00Z`);
  return Number.isNaN(d.getTime()) ? null : d;
};

/** Daily for a month or less, weekly up to about six months, monthly beyond. */
export function bucketFor(from: Date, to: Date): Bucket {
  const days = (to.getTime() - from.getTime()) / DAY;
  return days <= 31 ? "day" : days <= 190 ? "week" : "month";
}

export function parseFilters(sp: Record<string, string | string[] | undefined>, now = new Date()): ReportFilters {
  const one = (k: string) => (Array.isArray(sp[k]) ? sp[k]![0] : sp[k]);
  const range = (Object.keys(RANGES) as RangeKey[]).includes(one("range") as RangeKey) ? (one("range") as RangeKey) : "30d";
  let to = now;
  let from: Date;
  if (range === "custom") {
    const f = dateOrNull(one("from"));
    const t = dateOrNull(one("to"));
    to = t ? new Date(Math.min(t.getTime() + DAY - 1, now.getTime())) : now;
    from = f && f < to ? f : new Date(to.getTime() - 30 * DAY);
    // At most two years in one report.
    if (to.getTime() - from.getTime() > 731 * DAY) from = new Date(to.getTime() - 731 * DAY);
  } else {
    const days = range === "7d" ? 7 : range === "30d" ? 30 : range === "90d" ? 90 : 365;
    from = new Date(now.getTime() - days * DAY);
  }
  return { range, from, to, bucket: bucketFor(from, to), courseId: uuidOrNull(one("course")), batchId: uuidOrNull(one("batch")) };
}

/** The same filters as query-string parameters, for links and CSV downloads. */
export function filterQuery(f: ReportFilters, extra: Record<string, string> = {}) {
  const q = new URLSearchParams({ range: f.range });
  if (f.range === "custom") {
    q.set("from", f.from.toISOString().slice(0, 10));
    q.set("to", f.to.toISOString().slice(0, 10));
  }
  if (f.courseId) q.set("course", f.courseId);
  if (f.batchId) q.set("batch", f.batchId);
  for (const [k, v] of Object.entries(extra)) q.set(k, v);
  return q.toString();
}

/** A CSV cell. Cells that a spreadsheet would run as a formula are prefixed with an apostrophe. */
export function csvCell(v: unknown): string {
  let s = v === null || v === undefined ? "" : v instanceof Date ? v.toISOString() : String(v);
  if (/^[=+\-@\t\r]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s)) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function toCsv(header: string[], rows: unknown[][]): string {
  return [header, ...rows].map((r) => r.map(csvCell).join(",")).join("\r\n") + "\r\n";
}

/** "1 h 20 min", "45 min", "under a minute". */
export function fmtDuration(seconds: number | null | undefined): string {
  const s = Math.max(0, Math.round(Number(seconds) || 0));
  if (s < 60) return s ? "under a minute" : "—";
  // Round to whole minutes first, so 1 h 59.6 min reads "2 h", never "1 h 60 min".
  const total = Math.round(s / 60);
  const h = Math.floor(total / 60);
  const m = total % 60;
  return h ? `${h} h${m ? ` ${m} min` : ""}` : `${m} min`;
}

export const pctText = (part: number, whole: number) => (whole > 0 ? `${Math.round((part / whole) * 100)}%` : "—");

/** "24 Dec", "w/c 22 Dec" or "Dec 2026" for a period that starts on `bucket` (YYYY-MM-DD). */
export function periodLabel(bucket: string, b: Bucket) {
  const d = new Date(`${bucket}T12:00:00Z`);
  const day = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "UTC" }).format(d);
  if (b === "day") return day;
  if (b === "week") return `w/c ${day}`;
  return new Intl.DateTimeFormat("en-GB", { month: "short", year: "numeric", timeZone: "UTC" }).format(d);
}

/** Whether a period ended before activity tracking began, so it has no activity figures (blank, not zero). */
export function beforeTracking(bucket: string, b: Bucket, since: Date | null): boolean {
  if (!since) return true;
  const end = new Date(`${bucket}T00:00:00Z`);
  if (b === "day") end.setUTCDate(end.getUTCDate() + 1);
  else if (b === "week") end.setUTCDate(end.getUTCDate() + 7);
  else end.setUTCMonth(end.getUTCMonth() + 1);
  return end <= since;
}
