/** Nudge messages: the default wording and filling in placeholders. Pure, so it can be unit-tested. */

export const NUDGE_PLACEHOLDERS = {
  first_name: "Learner's first name",
  course: "Course title",
  progress: "How far through they are, e.g. 40%",
  days_left: "Access left, e.g. 6 days",
  ends_on: "Date access ends",
  school: "School name",
  link: "Link back to the course",
} as const;
export type NudgeVars = Record<keyof typeof NUDGE_PLACEHOLDERS, string>;

export const DEFAULT_NUDGE_SUBJECT = "Keep going with {course}";
export const DEFAULT_NUDGE_BODY = `Hi {first_name},

You're {progress} of the way through {course}, and your access ends on {ends_on}, {days_left} from now.

Even 20 minutes today makes a difference. Pick up where you left off: {link}

If something is getting in the way, just reply to this email and we'll help.

{school}`;

/** Replaces {placeholders}. Unknown ones are left as they are, so a typo is visible in the preview. */
export function fillTemplate(template: string, vars: Partial<NudgeVars>): string {
  return template.replace(/\{([a-z_]+)\}/g, (whole, key: string) => (key in vars && vars[key as keyof NudgeVars] !== undefined ? String(vars[key as keyof NudgeVars]) : whole));
}

/** Placeholders in a template that aren't known, to warn before sending. */
export function unknownPlaceholders(template: string): string[] {
  return [...new Set([...template.matchAll(/\{([a-z_]+)\}/g)].map((m) => m[1]!).filter((k) => !(k in NUDGE_PLACEHOLDERS)))];
}

/** Nudging the same learner about the same course again is skipped for this long. */
export const NUDGE_GAP_DAYS = 3;
/** Most nudges one member of staff can send in a day, and in one go. */
export const NUDGE_DAILY_LIMIT = 500;
export const NUDGE_BATCH_LIMIT = 300;

export const recentlyNudged = (c: { lastNudgedAt: Date | null }, now = Date.now()) => !!c.lastNudgedAt && now - c.lastNudgedAt.getTime() < NUDGE_GAP_DAYS * 86_400_000;

/** "less than a day", "1 day", "6 days". */
export const daysText = (days: number) => (days <= 0 ? "less than a day" : days === 1 ? "1 day" : `${days} days`);
