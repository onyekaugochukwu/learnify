import { eq, inArray } from "drizzle-orm";
import { NextResponse, type NextRequest } from "next/server";
import { db } from "@/db";
import { bundleCourses, bundles, courses } from "@/db/schema";
import { previewCode } from "@/lib/codes";
import { clientIp, rateLimit } from "@/lib/ratelimit";

/** Lightweight check used by the redeem form to show "Valid · unlocks …" as you type. */
export async function GET(req: NextRequest) {
  const code = req.nextUrl.searchParams.get("code") ?? "";
  const school = req.nextUrl.searchParams.get("school") ?? "";
  if (!(await rateLimit(`code-check:${await clientIp()}`, 60, 600)))
    return NextResponse.json({ ok: false, message: "Too many checks. Wait a few minutes." }, { status: 429 });
  if (code.replace(/[^A-Za-z0-9]/g, "").length < 11) return NextResponse.json({ ok: false, message: "" });

  const row = await previewCode(code);
  const bad = (message: string) => NextResponse.json({ ok: false, message });
  if (!row) return bad("We couldn't find that code.");
  if (school && row.school.slug !== school) return bad("This code belongs to a different school.");
  if (row.school.status !== "ACTIVE") return bad("This school isn't accepting codes right now.");
  if (row.code.status === "VOID") return bad("This code has been cancelled by the school.");
  if (row.code.usesCount >= row.batch.usesPerCode) return bad("This code has already been used.");
  if (row.batch.redeemBy && row.batch.redeemBy < new Date()) return bad("This code has expired. Ask the school for a new one.");

  let unlocks = "";
  if (row.batch.courseId) {
    const [c] = await db.select({ title: courses.title }).from(courses).where(eq(courses.id, row.batch.courseId));
    unlocks = c?.title ?? "";
  } else if (row.batch.bundleId) {
    const [b] = await db.select({ title: bundles.title }).from(bundles).where(eq(bundles.id, row.batch.bundleId));
    const ids = (await db.select().from(bundleCourses).where(eq(bundleCourses.bundleId, row.batch.bundleId))).map((x) => x.courseId);
    const n = ids.length ? (await db.select({ id: courses.id }).from(courses).where(inArray(courses.id, ids))).length : 0;
    unlocks = `${b?.title ?? "a bundle"} (${n} course${n === 1 ? "" : "s"})`;
  }
  return NextResponse.json({ ok: true, message: `Valid · unlocks ${unlocks} for ${row.batch.accessDays} days`, school: row.school.name });
}
