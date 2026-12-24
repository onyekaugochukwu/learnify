/**
 * Demo data for local development:  npm run db:seed
 * Creates a platform admin, one live school with two courses, a bundle, a batch
 * of access codes, a student who has redeemed one, and a school awaiting approval.
 * All demo accounts use the password in DEMO_PASSWORD (default: learnify-demo).
 */
import bcrypt from "bcryptjs";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import * as s from "../src/db/schema";
import { generateCode } from "../src/lib/code-utils";

const DAY = 86_400_000;

async function main() {
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  const db = drizzle(pool, { schema: s });
  const existing = await db.select().from(s.schools).limit(1);
  if (existing.length) {
    console.log("Database already has data; skipping seed.");
    await pool.end();
    return;
  }
  const pw = await bcrypt.hash(process.env.DEMO_PASSWORD ?? "learnify-demo", 12);
  const now = new Date();
  const mk = (email: string, firstName: string, lastName: string, extra: Partial<typeof s.users.$inferInsert> = {}) =>
    db.insert(s.users).values({ email, firstName, lastName, passwordHash: pw, emailVerifiedAt: now, ...extra }).returning().then((r) => r[0]);

  const admin = await mk("admin@learnify.local", "Platform", "Admin", { isSuperAdmin: true });
  const ada = await mk("ada@acme.local", "Ada", "Okafor");
  const tunde = await mk("tunde@acme.local", "Tunde", "Bello");
  const chiamaka = await mk("chiamaka@example.com", "Chiamaka", "Eze");
  const grace = await mk("grace@brightpath.local", "Grace", "Udo");

  const [acme] = await db
    .insert(s.schools)
    .values({
      slug: "acme",
      name: "Acme Academy",
      tagline: "Learn practical skills at your own pace.",
      description: "Self-paced courses with quizzes, graded assignments, live classes and a certificate when you finish.",
      contactInfo: "To get a code, transfer the course fee and send your receipt to hello@acme.local or WhatsApp 0800 000 0000.",
      status: "ACTIVE",
      reviewedAt: now,
    })
    .returning();
  const [bright] = await db
    .insert(s.schools)
    .values({ slug: "brightpath", name: "Bright Path Tutors", description: "WAEC and JAMB prep in maths and sciences, taught by secondary school teachers.", status: "PENDING" })
    .returning();

  await db.insert(s.memberships).values([
    { schoolId: acme.id, userId: ada.id, role: "OWNER" },
    { schoolId: acme.id, userId: tunde.id, role: "INSTRUCTOR" },
    { schoolId: acme.id, userId: chiamaka.id, role: "STUDENT" },
    { schoolId: bright.id, userId: grace.id, role: "OWNER" },
  ]);

  const [sheets] = await db
    .insert(s.courses)
    .values({
      schoolId: acme.id,
      slug: "spreadsheet-skills",
      title: "Spreadsheet Skills for Small Business",
      summary: "Budgets, invoices and lookups: the spreadsheet skills that save you hours every week.",
      description: "## What you'll learn\n- Formulas and references\n- Lookup functions\n- Pivot tables for quick reports\n\nNo experience needed. Works with Excel or Google Sheets.",
      status: "PUBLISHED",
      instructorId: ada.id,
      coverColor: "#0E6B5C",
    })
    .returning();
  const [design] = await db
    .insert(s.courses)
    .values({
      schoolId: acme.id,
      slug: "product-design-foundations",
      title: "Product Design Foundations",
      summary: "From sketch to clickable prototype.",
      status: "PUBLISHED",
      instructorId: tunde.id,
      coverColor: "#1E3A5F",
    })
    .returning();

  const [m1, m2, m3] = await db
    .insert(s.modules)
    .values([
      { courseId: sheets.id, title: "Module 1 · Formulas", position: 0 },
      { courseId: sheets.id, title: "Module 2 · Lookups", position: 1 },
      { courseId: sheets.id, title: "Module 3 · Pivot tables", position: 2 },
    ])
    .returning();
  const lessons = await db
    .insert(s.lessons)
    .values([
      { moduleId: m1.id, position: 0, type: "TEXT", title: "Welcome and how this course works", isPreview: true, body: "Welcome! Each module has short videos, a reading and a quiz.\n\nMark each lesson complete as you go. Finish them all to earn your certificate." },
      { moduleId: m1.id, position: 1, type: "VIDEO", title: "Relative vs absolute references", videoProvider: "YOUTUBE", videoUrl: "https://www.youtube.com/watch?v=dQw4w9WgXcQ", body: "Use `$A$1` to lock a cell reference when you copy a formula." },
      { moduleId: m1.id, position: 2, type: "QUIZ", title: "Formulas check", passMark: 70, maxAttempts: 3 },
      { moduleId: m2.id, position: 0, type: "TEXT", title: "Why lookups matter", body: "Lookups let you pull a price, name or rate from another table instead of typing it again." },
      { moduleId: m2.id, position: 1, type: "ASSIGNMENT", title: "Build an invoice lookup", maxPoints: 100, body: "Build an invoice sheet that looks up item prices from a price list.\n\nUpload your file when you're done." },
      { moduleId: m3.id, position: 0, type: "LIVE", title: "Pivot tables Q&A", liveStartsAt: new Date(now.getTime() + 4 * DAY), liveDurationMin: 60, liveUrl: "https://meet.jit.si/acme-pivot-tables-qa" },
    ])
    .returning();
  const quiz = lessons.find((l) => l.type === "QUIZ")!;
  await db.insert(s.quizQuestions).values([
    { lessonId: quiz.id, position: 0, prompt: "Which reference stays fixed when you copy a formula?", options: [{ id: "a", text: "A1", correct: false }, { id: "b", text: "$A$1", correct: true }, { id: "c", text: "A$1", correct: false }] },
    { lessonId: quiz.id, position: 1, prompt: "What does =SUM(B2:B5) add up?", options: [{ id: "a", text: "B2 and B5 only", correct: false }, { id: "b", text: "B2, B3, B4 and B5", correct: true }] },
  ]);
  const [dm] = await db.insert(s.modules).values({ courseId: design.id, title: "Module 1 · Thinking like a designer", position: 0 }).returning();
  await db.insert(s.lessons).values([
    { moduleId: dm.id, position: 0, type: "TEXT", title: "What product design is", isPreview: true, body: "Product design is solving a real problem for real people, then checking you did." },
    { moduleId: dm.id, position: 1, type: "ASSIGNMENT", title: "Wireframe a sign-up flow", body: "Sketch the screens for signing up to a service you use. Upload a photo or PDF." },
  ]);

  const [bundle] = await db.insert(s.bundles).values({ schoolId: acme.id, title: "Business Starter Bundle", description: "Both courses together", coverColor: "#9A3412" }).returning();
  await db.insert(s.bundleCourses).values([{ bundleId: bundle.id, courseId: sheets.id }, { bundleId: bundle.id, courseId: design.id }]);

  const [batch] = await db.insert(s.codeBatches).values({ schoolId: acme.id, label: "December transfers", courseId: sheets.id, createdById: ada.id }).returning();
  const codes = await db
    .insert(s.accessCodes)
    .values(Array.from({ length: 6 }, () => ({ batchId: batch.id, schoolId: acme.id, code: generateCode() })))
    .returning();
  const [bundleBatch] = await db.insert(s.codeBatches).values({ schoolId: acme.id, label: "January cohort", bundleId: bundle.id, createdById: ada.id }).returning();
  const bundleCodes = await db
    .insert(s.accessCodes)
    .values(Array.from({ length: 3 }, () => ({ batchId: bundleBatch.id, schoolId: acme.id, code: generateCode() })))
    .returning();

  // Chiamaka redeemed the first code 4 days ago.
  const redeemedAt = new Date(now.getTime() - 4 * DAY);
  await db.insert(s.redemptions).values({ codeId: codes[0].id, userId: chiamaka.id, redeemedAt });
  await db.update(s.accessCodes).set({ usesCount: 1 }).where(eq(s.accessCodes.id, codes[0].id));
  await db.insert(s.enrollments).values({ userId: chiamaka.id, courseId: sheets.id, schoolId: acme.id, startsAt: redeemedAt, expiresAt: new Date(redeemedAt.getTime() + 30 * DAY), lastCodeId: codes[0].id });
  await db.insert(s.lessonProgress).values([{ userId: chiamaka.id, lessonId: lessons[0].id }, { userId: chiamaka.id, lessonId: lessons[1].id }]);
  await db.insert(s.auditLogs).values({ schoolId: acme.id, actorId: chiamaka.id, action: "code.redeemed", summary: `redeemed ${codes[0].code} (Spreadsheet Skills for Small Business)` });

  console.log(`
Seeded demo data. Every account's password: ${process.env.DEMO_PASSWORD ?? "learnify-demo"}

  Platform admin   admin@learnify.local
  School owner     ada@acme.local        (Acme Academy, /s/acme)
  Instructor       tunde@acme.local
  Student          chiamaka@example.com  (redeemed ${codes[0].code})
  Pending school   grace@brightpath.local (Bright Path Tutors, awaiting approval)

Unused course codes:  ${codes.slice(1).map((c) => c.code).join("  ")}
Unused bundle codes:  ${bundleCodes.map((c) => c.code).join("  ")}
`);
  void admin;
  await pool.end();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
