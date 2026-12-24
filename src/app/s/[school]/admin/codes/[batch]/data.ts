import "server-only";
import { and, asc, desc, eq, inArray } from "drizzle-orm";
import { notFound } from "next/navigation";
import { db } from "@/db";
import { accessCodes, bundles, codeBatches, courses, enrollments, redemptions, users } from "@/db/schema";
import { ADMIN_ROLES, requireSchoolRole } from "@/lib/tenancy";

export async function loadBatch(slug: string, batchId: string) {
  const ctx = await requireSchoolRole(slug, ADMIN_ROLES);
  if (!/^[0-9a-f-]{36}$/.test(batchId)) notFound();
  const [row] = await db
    .select({ b: codeBatches, course: courses, bundle: bundles })
    .from(codeBatches)
    .leftJoin(courses, eq(courses.id, codeBatches.courseId))
    .leftJoin(bundles, eq(bundles.id, codeBatches.bundleId))
    .where(and(eq(codeBatches.id, batchId), eq(codeBatches.schoolId, ctx.school.id)))
    .limit(1);
  if (!row) notFound();
  const codes = await db.select().from(accessCodes).where(eq(accessCodes.batchId, batchId)).orderBy(asc(accessCodes.createdAt), asc(accessCodes.code));
  const reds = codes.length
    ? await db
        .select({ r: redemptions, u: users })
        .from(redemptions)
        .innerJoin(users, eq(users.id, redemptions.userId))
        .where(inArray(redemptions.codeId, codes.map((c) => c.id)))
        .orderBy(desc(redemptions.redeemedAt))
    : [];
  // Current enrollment for each redeemer whose latest code is in this batch.
  const ens = codes.length
    ? await db.select().from(enrollments).where(inArray(enrollments.lastCodeId, codes.map((c) => c.id)))
    : [];
  return { ...ctx, ...row, codes, reds, ens };
}
