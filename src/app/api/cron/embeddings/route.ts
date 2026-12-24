import { env } from "@/lib/env";
import { embedPending, schoolsWithPendingEmbeddings } from "@/lib/kb";

/**
 * Catches up on knowledge-base embeddings that couldn't run straight away (model still downloading,
 * provider down, server restarted). Called hourly by the maintenance container with the cron secret.
 */
export async function POST(req: Request) {
  if (!env.cronSecret || req.headers.get("authorization") !== `Bearer ${env.cronSecret}`) return new Response("Unauthorized", { status: 401 });
  const schools = await schoolsWithPendingEmbeddings();
  for (const id of schools) await embedPending(id, 60_000);
  return Response.json({ schools: schools.length });
}
