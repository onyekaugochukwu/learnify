import "server-only";
import { db, type Tx } from "@/db";
import { auditLogs } from "@/db/schema";

export async function audit(
  entry: {
    schoolId?: string | null;
    actorId?: string | null;
    action: string;
    summary: string;
    meta?: Record<string, unknown>;
  },
  tx?: Tx,
) {
  await (tx ?? db).insert(auditLogs).values({
    schoolId: entry.schoolId ?? null,
    actorId: entry.actorId ?? null,
    action: entry.action,
    summary: entry.summary,
    meta: entry.meta ?? null,
  });
}
