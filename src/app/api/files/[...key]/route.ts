import { and, eq, gt } from "drizzle-orm";
import { db } from "@/db";
import { enrollments, kbDocuments, schools } from "@/db/schema";
import { getCurrentUser } from "@/lib/auth";
import { loadLessonContext } from "@/lib/lesson-context";
import { contentTypeFor, openObject } from "@/lib/storage";
import { effectiveRole, isStaffRole } from "@/lib/tenancy";

const deny = () => new Response("Not found", { status: 404 });

/**
 * Serves stored files after checking who may see them (see the key layout in lib/storage.ts).
 * Local files stream from disk; S3 files redirect to a short-lived signed URL.
 */
export async function GET(_: Request, { params }: { params: Promise<{ key: string[] }> }) {
  const parts = (await params).key;
  if (parts.some((p) => p === ".." || p === "." || p === "")) return deny();
  const key = parts.join("/");
  const [kind] = parts;
  const user = await getCurrentUser();
  let cache = "private, max-age=300";

  if (kind === "public") {
    cache = "public, max-age=86400";
  } else if (kind === "course") {
    // course/<schoolId>/<courseId>/<lessonId>/<file>
    const [, schoolId, courseId, lessonId] = parts;
    const ctx = lessonId ? await loadLessonContext(lessonId, user) : null;
    if (!ctx || ctx.school.id !== schoolId || ctx.course.id !== courseId || !ctx.canView) return deny();
  } else if (kind === "submission") {
    // submission/<schoolId>/<lessonId>/<userId>/<file>
    const [, schoolId, , ownerId] = parts;
    if (!user) return deny();
    if (user.id !== ownerId) {
      const [school] = await db.select().from(schools).where(eq(schools.id, schoolId)).limit(1);
      if (!school || !isStaffRole(await effectiveRole(school, user))) return deny();
    }
  } else if (kind === "kb") {
    // kb/<schoolId>/<courseId|shared>/<file>: staff, or students with access (never staff-only sources)
    const [doc] = await db.select().from(kbDocuments).where(eq(kbDocuments.fileKey, key)).limit(1);
    if (!doc || !user) return deny();
    const [school] = await db.select().from(schools).where(eq(schools.id, doc.schoolId)).limit(1);
    const role = school ? await effectiveRole(school, user) : null;
    if (!isStaffRole(role)) {
      if (doc.staffOnly) return deny();
      const now = new Date();
      const active = await db
        .select({ id: enrollments.id })
        .from(enrollments)
        .where(and(eq(enrollments.userId, user.id), eq(enrollments.schoolId, doc.schoolId), eq(enrollments.status, "ACTIVE"), gt(enrollments.expiresAt, now), ...(doc.courseId ? [eq(enrollments.courseId, doc.courseId)] : [])))
        .limit(1);
      if (!active.length) return deny();
    }
  } else if (kind === "signature") {
    const [, ownerId] = parts;
    if (!user || (user.id !== ownerId && !user.isSuperAdmin)) return deny();
  } else {
    return deny();
  }

  const name = decodeURIComponent(parts[parts.length - 1]).replace(/^[0-9a-f-]{36}-/, "");
  const obj = await openObject(key, name);
  if (!obj) return deny();
  if (obj.kind === "redirect") return Response.redirect(obj.url, 302);
  const type = contentTypeFor(key);
  const inline = type.startsWith("image/") || type === "application/pdf" || type.startsWith("video/");
  return new Response(obj.stream, {
    headers: {
      "Content-Type": type,
      "Content-Length": String(obj.size),
      "Cache-Control": cache,
      "Content-Disposition": `${inline ? "inline" : "attachment"}; filename="${name.replace(/"/g, "")}"`,
      "X-Content-Type-Options": "nosniff",
      ...(type.startsWith("image/svg") ? { "Content-Security-Policy": "default-src 'none'" } : {}),
    },
  });
}
