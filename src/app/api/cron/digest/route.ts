import { sendDigests } from "@/lib/digest";
import { env } from "@/lib/env";

/**
 * Weekly summary emails for school staff. Safe to call every hour: it only sends at the set time
 * (DIGEST_DAY / DIGEST_HOUR, default Monday 07:00 in APP_TIMEZONE) and once a week per person.
 * Authorization: Bearer $CRON_SECRET. Add ?force=1 to send now (still once a week per person).
 */
export async function POST(req: Request) {
  if (!env.cronSecret || req.headers.get("authorization") !== `Bearer ${env.cronSecret}`) return new Response("Unauthorized", { status: 401 });
  return Response.json(await sendDigests({ force: new URL(req.url).searchParams.get("force") === "1" }));
}
