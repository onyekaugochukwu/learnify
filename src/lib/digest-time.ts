/** When the weekly digest goes out. Pure, so it can be unit-tested. */

/** Weekday (0 = Sunday) and hour, in the app's timezone, when the digest goes out. */
export function digestSchedule() {
  const day = Number(process.env.DIGEST_DAY ?? 1);
  const hour = Number(process.env.DIGEST_HOUR ?? 7);
  return { day: day >= 0 && day <= 6 ? day : 1, hour: hour >= 0 && hour <= 23 ? hour : 7 };
}

/** Whether it's digest time now: the right weekday, at or after the hour. Pure for tests. */
export function isDigestTime(now: Date, timeZone: string, schedule = digestSchedule()) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-GB", { timeZone, weekday: "short", hour: "numeric", hourCycle: "h23" }).formatToParts(now).map((p) => [p.type, p.value]));
  const day = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(parts.weekday ?? "");
  return day === schedule.day && Number(parts.hour) >= schedule.hour;
}
