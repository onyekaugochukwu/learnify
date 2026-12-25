import "server-only";
import { and, eq, inArray, sql } from "drizzle-orm";
import { db } from "@/db";
import {
  accessCodes,
  bundleCourses,
  codeBatches,
  courses,
  enrollments,
  memberships,
  redemptions,
  schools,
  renewalRequests,
} from "@/db/schema";
import { audit } from "./audit";

import { DAY_MS, generateCode, nextAccessWindow, normalizeCode } from "./code-utils";

export { DAY_MS, generateCode, normalizeCode, nextAccessWindow };

export class RedeemError extends Error {}

export async function createBatch(opts: {
  schoolId: string;
  label: string;
  courseId?: string | null;
  bundleId?: string | null;
  quantity: number;
  usesPerCode: number;
  accessDays: number;
  redeemBy?: Date | null;
  createdById: string;
}) {
  return db.transaction(async (tx) => {
    const [batch] = await tx
      .insert(codeBatches)
      .values({
        schoolId: opts.schoolId,
        label: opts.label,
        courseId: opts.courseId ?? null,
        bundleId: opts.bundleId ?? null,
        usesPerCode: opts.usesPerCode,
        accessDays: opts.accessDays,
        redeemBy: opts.redeemBy ?? null,
        createdById: opts.createdById,
      })
      .returning();
    const codes = new Set<string>();
    while (codes.size < opts.quantity) codes.add(generateCode());
    await tx
      .insert(accessCodes)
      .values([...codes].map((code) => ({ batchId: batch.id, schoolId: opts.schoolId, code })))
      .onConflictDoNothing();
    return batch;
  });
}

/**
 * Redeems a code for a user. Locks the code row so concurrent redemptions
 * can't exceed its use limit. Returns the courses unlocked and their end date.
 */
export async function redeemCode(userId: string, rawCode: string, schoolId?: string) {
  const code = normalizeCode(rawCode);
  if (!code) throw new RedeemError("Enter an access code.");

  return db.transaction(async (tx) => {
    const [row] = await tx
      .select({ code: accessCodes, batch: codeBatches, school: schools })
      .from(accessCodes)
      .innerJoin(codeBatches, eq(codeBatches.id, accessCodes.batchId))
      .innerJoin(schools, eq(schools.id, accessCodes.schoolId))
      .where(eq(accessCodes.code, code))
      .for("update", { of: accessCodes })
      .limit(1);

    if (!row) throw new RedeemError("We couldn't find that code. Check it and try again.");
    const { batch, school } = row;
    if (schoolId && school.id !== schoolId) throw new RedeemError("This code belongs to a different school.");
    if (school.status !== "ACTIVE") throw new RedeemError("This school isn't accepting codes right now.");
    if (row.code.status === "VOID") throw new RedeemError("This code has been cancelled by the school.");
    if (batch.redeemBy && batch.redeemBy < new Date())
      throw new RedeemError(
        `This code expired on ${batch.redeemBy.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })}. Ask the school for a new one.`,
      );
    if (row.code.usesCount >= batch.usesPerCode) throw new RedeemError("This code has already been used.");

    const [already] = await tx
      .select({ id: redemptions.id })
      .from(redemptions)
      .where(and(eq(redemptions.codeId, row.code.id), eq(redemptions.userId, userId)))
      .limit(1);
    if (already) throw new RedeemError("You've already redeemed this code.");

    let courseIds: string[] = [];
    if (batch.courseId) courseIds = [batch.courseId];
    else if (batch.bundleId) {
      const bc = await tx.select().from(bundleCourses).where(eq(bundleCourses.bundleId, batch.bundleId));
      courseIds = bc.map((b) => b.courseId);
    }
    if (courseIds.length === 0) throw new RedeemError("This code isn't linked to any course yet. Contact the school.");

    const unlocked = await tx
      .select({ id: courses.id, title: courses.title, slug: courses.slug })
      .from(courses)
      .where(inArray(courses.id, courseIds));

    const now = new Date();
    let latestEnd = now;
    for (const course of unlocked) {
      const [existing] = await tx
        .select()
        .from(enrollments)
        .where(and(eq(enrollments.userId, userId), eq(enrollments.courseId, course.id)))
        .limit(1);
      const win = nextAccessWindow(existing ?? null, batch.accessDays, now);
      if (existing) {
        await tx
          .update(enrollments)
          .set({
            ...win,
            status: "ACTIVE",
            source: "CODE",
            lastCodeId: row.code.id,
            revokedReason: null,
            reminderSentAt: null,
          })
          .where(eq(enrollments.id, existing.id));
      } else {
        await tx.insert(enrollments).values({
          userId,
          courseId: course.id,
          schoolId: school.id,
          ...win,
          source: "CODE",
          lastCodeId: row.code.id,
        });
      }
      if (win.expiresAt > latestEnd) latestEnd = win.expiresAt;
    }

    await tx.insert(redemptions).values({ codeId: row.code.id, userId });
    await tx
      .update(accessCodes)
      .set({ usesCount: sql`${accessCodes.usesCount} + 1` })
      .where(eq(accessCodes.id, row.code.id));
    await tx
      .insert(memberships)
      .values({ schoolId: school.id, userId, role: "STUDENT" })
      .onConflictDoNothing();
    // A renewal request for these courses is settled now.
    await tx
      .update(renewalRequests)
      .set({ status: "DONE", handledAt: new Date(), codeId: sql`coalesce(${renewalRequests.codeId}, ${row.code.id}::uuid)` })
      .where(and(eq(renewalRequests.userId, userId), eq(renewalRequests.status, "OPEN"), inArray(renewalRequests.courseId, unlocked.map((c) => c.id))));

    await audit(
      {
        schoolId: school.id,
        actorId: userId,
        action: "code.redeemed",
        summary: `redeemed ${code} (${unlocked.map((c) => c.title).join(", ")})`,
        meta: { code, batchId: batch.id },
      },
      tx,
    );

    return { school, courses: unlocked, expiresAt: latestEnd, code };
  });
}

/** Look up a code without redeeming it (for the live "Valid · unlocks …" hint). */
export async function previewCode(rawCode: string) {
  const code = normalizeCode(rawCode);
  const [row] = await db
    .select({ code: accessCodes, batch: codeBatches, school: schools })
    .from(accessCodes)
    .innerJoin(codeBatches, eq(codeBatches.id, accessCodes.batchId))
    .innerJoin(schools, eq(schools.id, accessCodes.schoolId))
    .where(eq(accessCodes.code, code))
    .limit(1);
  if (!row) return null;
  return row;
}
