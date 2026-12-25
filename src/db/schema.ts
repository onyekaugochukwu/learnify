import {
 relations, sql } from "drizzle-orm";
import {
  bigserial,
  boolean,
  customType,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  real,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  date,
} from "drizzle-orm/pg-core";

const id = () => uuid("id").primaryKey().defaultRandom();
const createdAt = () => timestamp("created_at", { withTimezone: true }).notNull().defaultNow();
const ts = (name: string) => timestamp(name, { withTimezone: true });

/* ───────────── Enums ───────────── */

export const schoolStatus = pgEnum("school_status", ["PENDING", "ACTIVE", "REJECTED", "SUSPENDED"]);
export const memberRole = pgEnum("member_role", ["OWNER", "ADMIN", "INSTRUCTOR", "STUDENT"]);
export const courseStatus = pgEnum("course_status", ["DRAFT", "PUBLISHED"]);
export const lessonType = pgEnum("lesson_type", ["VIDEO", "TEXT", "PDF", "FILE", "QUIZ", "ASSIGNMENT", "LIVE"]);
export const videoProvider = pgEnum("video_provider", ["YOUTUBE", "VIMEO", "BUNNY", "UPLOAD"]);
export const tokenType = pgEnum("token_type", ["VERIFY_EMAIL", "RESET_PASSWORD"]);
export const codeStatus = pgEnum("code_status", ["ACTIVE", "VOID"]);
export const enrollmentStatus = pgEnum("enrollment_status", ["ACTIVE", "REVOKED"]);
export const enrollmentSource = pgEnum("enrollment_source", ["CODE", "MANUAL"]);

/* ───────────── Accounts ───────────── */

export const users = pgTable("users", {
  id: id(),
  email: text("email").notNull().unique(),
  passwordHash: text("password_hash").notNull(),
  firstName: text("first_name").notNull(),
  lastName: text("last_name").notNull(),
  emailVerifiedAt: ts("email_verified_at"),
  isSuperAdmin: boolean("is_super_admin").notNull().default(false),
  signatureKey: text("signature_key"),
  createdAt: createdAt(),
});

export const sessions = pgTable(
  "sessions",
  {
    id: text("id").primaryKey(), // sha256 of the cookie token
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    expiresAt: ts("expires_at").notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("sessions_user_idx").on(t.userId)],
);

export const authTokens = pgTable("auth_tokens", {
  id: text("id").primaryKey(), // sha256 of the emailed token
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  type: tokenType("type").notNull(),
  expiresAt: ts("expires_at").notNull(),
  usedAt: ts("used_at"),
  createdAt: createdAt(),
});

export const rateLimits = pgTable("rate_limits", {
  key: text("key").primaryKey(),
  count: integer("count").notNull().default(0),
  windowStart: ts("window_start").notNull().defaultNow(),
});

/* ───────────── Schools ───────────── */

export const schools = pgTable("schools", {
  id: id(),
  slug: text("slug").notNull().unique(),
  name: text("name").notNull(),
  tagline: text("tagline"),
  description: text("description"),
  logoKey: text("logo_key"),
  accentColor: text("accent_color").notNull().default("#0E6B5C"),
  contactInfo: text("contact_info"),
  /** The school's own wording for at-risk nudges (null: Learnify's default). */
  /** WhatsApp number for renewals (digits with country code), shown as a one-tap chat button. */
  whatsapp: text("whatsapp"),
  nudgeSubject: text("nudge_subject"),
  nudgeBody: text("nudge_body"),
  status: schoolStatus("status").notNull().default("PENDING"),
  reviewNote: text("review_note"),
  reviewedAt: ts("reviewed_at"),
  createdAt: createdAt(),
});

export const memberships = pgTable(
  "memberships",
  {
    id: id(),
    schoolId: uuid("school_id").notNull().references(() => schools.id, { onDelete: "cascade" }),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    role: memberRole("role").notNull(),
    createdAt: createdAt(),
    /** Last time this person used this school's learning pages (updated at most every few minutes). */
    lastSeenAt: ts("last_seen_at"),
    /** Emails this person agreed to from this school: nudges from staff, and the weekly digest (staff). */
    emailNudges: boolean("email_nudges").notNull().default(true),
    emailDigest: boolean("email_digest").notNull().default(true),
    digestSentAt: ts("digest_sent_at"),
  },
  (t) => [uniqueIndex("memberships_school_user_uq").on(t.schoolId, t.userId)],
);

/* ───────────── Courses ───────────── */

export const courses = pgTable(
  "courses",
  {
    id: id(),
    schoolId: uuid("school_id").notNull().references(() => schools.id, { onDelete: "cascade" }),
    slug: text("slug").notNull(),
    title: text("title").notNull(),
    summary: text("summary"),
    description: text("description"),
    coverKey: text("cover_key"),
    coverColor: text("cover_color").notNull().default("#0E6B5C"),
    status: courseStatus("status").notNull().default("DRAFT"),
    instructorId: uuid("instructor_id").references(() => users.id, { onDelete: "set null" }),
    certificateEnabled: boolean("certificate_enabled").notNull().default(true),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("courses_school_slug_uq").on(t.schoolId, t.slug)],
);

export const modules = pgTable(
  "modules",
  {
    id: id(),
    courseId: uuid("course_id").notNull().references(() => courses.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    position: integer("position").notNull().default(0),
  },
  (t) => [index("modules_course_idx").on(t.courseId)],
);

export const lessons = pgTable(
  "lessons",
  {
    id: id(),
    moduleId: uuid("module_id").notNull().references(() => modules.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    type: lessonType("type").notNull(),
    position: integer("position").notNull().default(0),
    body: text("body"), // markdown notes / text lesson / assignment brief
    videoProvider: videoProvider("video_provider"),
    videoUrl: text("video_url"),
    fileKey: text("file_key"), // PDF / FILE / uploaded video
    fileName: text("file_name"),
    isPreview: boolean("is_preview").notNull().default(false),
    discussionEnabled: boolean("discussion_enabled").notNull().default(true),
    // quiz settings
    passMark: integer("pass_mark").notNull().default(70),
    maxAttempts: integer("max_attempts"),
    // assignment settings
    maxPoints: integer("max_points").notNull().default(100),
    // live class settings
    liveStartsAt: ts("live_starts_at"),
    liveDurationMin: integer("live_duration_min"),
    liveUrl: text("live_url"),
    createdAt: createdAt(),
  },
  (t) => [index("lessons_module_idx").on(t.moduleId)],
);

export const attachments = pgTable("attachments", {
  id: id(),
  lessonId: uuid("lesson_id").notNull().references(() => lessons.id, { onDelete: "cascade" }),
  key: text("key").notNull(),
  name: text("name").notNull(),
  size: integer("size").notNull().default(0),
  createdAt: createdAt(),
});

export const quizQuestions = pgTable("quiz_questions", {
  id: id(),
  lessonId: uuid("lesson_id").notNull().references(() => lessons.id, { onDelete: "cascade" }),
  prompt: text("prompt").notNull(),
  position: integer("position").notNull().default(0),
  // [{ id, text, correct }]
  options: jsonb("options").$type<{ id: string; text: string; correct: boolean }[]>().notNull(),
});

/* ───────────── Bundles ───────────── */

export const bundles = pgTable("bundles", {
  id: id(),
  schoolId: uuid("school_id").notNull().references(() => schools.id, { onDelete: "cascade" }),
  title: text("title").notNull(),
  description: text("description"),
  coverColor: text("cover_color").notNull().default("#9A3412"),
  published: boolean("published").notNull().default(true),
  createdAt: createdAt(),
});

export const bundleCourses = pgTable(
  "bundle_courses",
  {
    bundleId: uuid("bundle_id").notNull().references(() => bundles.id, { onDelete: "cascade" }),
    courseId: uuid("course_id").notNull().references(() => courses.id, { onDelete: "cascade" }),
  },
  (t) => [primaryKey({ columns: [t.bundleId, t.courseId] })],
);

/* ───────────── Access codes & enrollments ───────────── */

export const codeBatches = pgTable("code_batches", {
  id: id(),
  schoolId: uuid("school_id").notNull().references(() => schools.id, { onDelete: "cascade" }),
  label: text("label").notNull(),
  courseId: uuid("course_id").references(() => courses.id, { onDelete: "cascade" }),
  bundleId: uuid("bundle_id").references(() => bundles.id, { onDelete: "cascade" }),
  accessDays: integer("access_days").notNull().default(30),
  usesPerCode: integer("uses_per_code").notNull().default(1),
  redeemBy: ts("redeem_by"),
  createdById: uuid("created_by_id").references(() => users.id, { onDelete: "set null" }),
  createdAt: createdAt(),
});

export const accessCodes = pgTable(
  "access_codes",
  {
    id: id(),
    batchId: uuid("batch_id").notNull().references(() => codeBatches.id, { onDelete: "cascade" }),
    schoolId: uuid("school_id").notNull().references(() => schools.id, { onDelete: "cascade" }),
    code: text("code").notNull().unique(),
    usesCount: integer("uses_count").notNull().default(0),
    status: codeStatus("status").notNull().default("ACTIVE"),
    createdAt: createdAt(),
  },
  (t) => [index("access_codes_batch_idx").on(t.batchId)],
);

export const redemptions = pgTable(
  "redemptions",
  {
    id: id(),
    codeId: uuid("code_id").notNull().references(() => accessCodes.id, { onDelete: "cascade" }),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    redeemedAt: ts("redeemed_at").notNull().defaultNow(),
  },
  (t) => [uniqueIndex("redemptions_code_user_uq").on(t.codeId, t.userId)],
);

export const enrollments = pgTable(
  "enrollments",
  {
    id: id(),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    courseId: uuid("course_id").notNull().references(() => courses.id, { onDelete: "cascade" }),
    schoolId: uuid("school_id").notNull().references(() => schools.id, { onDelete: "cascade" }),
    startsAt: ts("starts_at").notNull().defaultNow(),
    expiresAt: ts("expires_at").notNull(),
    status: enrollmentStatus("status").notNull().default("ACTIVE"),
    source: enrollmentSource("source").notNull().default("CODE"),
    lastCodeId: uuid("last_code_id").references(() => accessCodes.id, { onDelete: "set null" }),
    revokedReason: text("revoked_reason"),
    reminderSentAt: ts("reminder_sent_at"),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex("enrollments_user_course_uq").on(t.userId, t.courseId),
    index("enrollments_school_idx").on(t.schoolId),
  ],
);

/* ───────────── Learning activity ───────────── */

export const lessonProgress = pgTable(
  "lesson_progress",
  {
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    lessonId: uuid("lesson_id").notNull().references(() => lessons.id, { onDelete: "cascade" }),
    completedAt: ts("completed_at").notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.lessonId] })],
);

export const quizAttempts = pgTable(
  "quiz_attempts",
  {
    id: id(),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    lessonId: uuid("lesson_id").notNull().references(() => lessons.id, { onDelete: "cascade" }),
    score: integer("score").notNull(),
    total: integer("total").notNull(),
    passed: boolean("passed").notNull(),
    answers: jsonb("answers").$type<Record<string, string>>().notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("quiz_attempts_user_lesson_idx").on(t.userId, t.lessonId)],
);

export const submissions = pgTable(
  "submissions",
  {
    id: id(),
    lessonId: uuid("lesson_id").notNull().references(() => lessons.id, { onDelete: "cascade" }),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    fileKey: text("file_key"),
    fileName: text("file_name"),
    note: text("note"),
    submittedAt: ts("submitted_at").notNull().defaultNow(),
    grade: integer("grade"),
    feedback: text("feedback"),
    gradedAt: ts("graded_at"),
    gradedById: uuid("graded_by_id").references(() => users.id, { onDelete: "set null" }),
  },
  (t) => [uniqueIndex("submissions_lesson_user_uq").on(t.lessonId, t.userId)],
);

export const comments = pgTable(
  "comments",
  {
    id: id(),
    lessonId: uuid("lesson_id").notNull().references(() => lessons.id, { onDelete: "cascade" }),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    parentId: uuid("parent_id"),
    body: text("body").notNull(),
    /** Replies drafted by AI and approved by a staff member (userId) show a label and their sources. */
    aiAssisted: boolean("ai_assisted").notNull().default(false),
    citations: jsonb("citations").$type<Citation[]>().notNull().default([]),
    deletedAt: ts("deleted_at"),
    createdAt: createdAt(),
  },
  (t) => [index("comments_lesson_idx").on(t.lessonId)],
);

export const certificates = pgTable(
  "certificates",
  {
    id: id(),
    code: text("code").notNull().unique(),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    courseId: uuid("course_id").notNull().references(() => courses.id, { onDelete: "cascade" }),
    schoolId: uuid("school_id").notNull().references(() => schools.id, { onDelete: "cascade" }),
    learnerName: text("learner_name").notNull(),
    courseTitle: text("course_title").notNull(),
    schoolName: text("school_name").notNull(),
    instructorName: text("instructor_name"),
    instructorId: uuid("instructor_id").references(() => users.id, { onDelete: "set null" }),
    issuedAt: ts("issued_at").notNull().defaultNow(),
    revokedAt: ts("revoked_at"),
  },
  (t) => [uniqueIndex("certificates_user_course_uq").on(t.userId, t.courseId)],
);

export const auditLogs = pgTable(
  "audit_logs",
  {
    id: id(),
    schoolId: uuid("school_id").references(() => schools.id, { onDelete: "cascade" }),
    actorId: uuid("actor_id").references(() => users.id, { onDelete: "set null" }),
    action: text("action").notNull(),
    summary: text("summary").notNull(),
    meta: jsonb("meta").$type<Record<string, unknown>>(),
    createdAt: createdAt(),
  },
  (t) => [index("audit_school_idx").on(t.schoolId, t.createdAt)],
);

/* ───────────── AI: providers & knowledge base ───────────── */

export const aiKind = pgEnum("ai_kind", ["chat", "embedding", "search"]);

/** One row per school and kind. API keys are encrypted with APP_SECRET and never sent to browsers. */
export const aiProviders = pgTable(
  "ai_providers",
  {
    schoolId: uuid("school_id").notNull().references(() => schools.id, { onDelete: "cascade" }),
    kind: aiKind("kind").notNull(),
    provider: text("provider").notNull(),
    baseUrl: text("base_url").notNull().default(""),
    model: text("model").notNull().default(""),
    apiKeyEnc: text("api_key_enc"),
    extra: jsonb("extra").$type<Record<string, unknown>>().notNull().default({}),
    updatedAt: ts("updated_at").notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.schoolId, t.kind] })],
);

const tsvector = customType<{ data: string }>({ dataType: () => "tsvector" });

export const kbDocuments = pgTable(
  "kb_documents",
  {
    id: id(),
    schoolId: uuid("school_id").notNull().references(() => schools.id, { onDelete: "cascade" }),
    /** Null: shared with every course in the school. */
    courseId: uuid("course_id").references(() => courses.id, { onDelete: "cascade" }),
    /** Set for documents generated from a lesson; they are rebuilt whenever the lesson changes. */
    lessonId: uuid("lesson_id").references(() => lessons.id, { onDelete: "cascade" }).unique(),
    title: text("title").notNull(),
    sourceType: text("source_type").notNull(), // lesson | course | text | pdf | url | transcript
    sourceUrl: text("source_url"),
    fileKey: text("file_key"),
    fileName: text("file_name"),
    /** Used for drafted replies only; never quoted to students (answer keys, marking notes). */
    staffOnly: boolean("staff_only").notNull().default(false),
    createdById: uuid("created_by_id").references(() => users.id, { onDelete: "set null" }),
    chunkCount: integer("chunk_count").notNull().default(0),
    createdAt: createdAt(),
    updatedAt: ts("updated_at").notNull().defaultNow(),
  },
  (t) => [index("kb_documents_scope_idx").on(t.schoolId, t.courseId)],
);

export const kbChunks = pgTable(
  "kb_chunks",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    documentId: uuid("document_id").notNull().references(() => kbDocuments.id, { onDelete: "cascade" }),
    schoolId: uuid("school_id").notNull().references(() => schools.id, { onDelete: "cascade" }),
    ord: integer("ord").notNull(),
    text: text("text").notNull(),
    /** page (PDFs), start/end seconds (transcripts) */
    meta: jsonb("meta").$type<{ page?: number; start?: number; end?: number }>().notNull().default({}),
    tsv: tsvector("tsv").generatedAlwaysAs(sql`to_tsvector('english', "text")`),
    embedding: real("embedding").array(),
    embeddingModel: text("embedding_model"),
  },
  (t) => [
    index("kb_chunks_document_idx").on(t.documentId),
    index("kb_chunks_school_model_idx").on(t.schoolId, t.embeddingModel),
    index("kb_chunks_tsv_idx").using("gin", t.tsv),
  ],
);

/* ───────────── AI tutor ───────────── */

export type TutorSettings = {
  enabled: boolean;
  /** What students see the tutor called. */
  name: string;
  personality: string;
  /** AI answers per student per rolling 24 hours (0 = no limit). */
  dailyLimit: number;
  /** AI answers for the whole school per rolling 24 hours, to cap the bill (0 = no limit). */
  schoolDailyLimit: number;
  /** Web search for tutor answers: off by default, so answers stay with the course material. */
  webSearch: boolean;
  /** Sites the tutor may search; they narrow the school's web search list. */
  webDomains: string[];
  /** Web searches per student per 24 hours (0 = no cap). */
  webDailyLimit: number;
};

/** School-level AI behaviour (the tutor now; drafted replies later). */
export type DraftSettings = {
  /** Draft a reply when a student starts a discussion thread. */
  enabled: boolean;
  /** How long a reviewer's claim lasts before someone else may take the draft. */
  claimMinutes: number;
  /** Drafts per school per rolling 24 hours (0 = no limit). */
  dailyLimit: number;
};

export const aiSettings = pgTable("ai_settings", {
  schoolId: uuid("school_id").primaryKey().references(() => schools.id, { onDelete: "cascade" }),
  tutor: jsonb("tutor").$type<Partial<TutorSettings>>().notNull().default({}),
  drafts: jsonb("drafts").$type<Partial<DraftSettings>>().notNull().default({}),
  updatedAt: ts("updated_at").notNull().defaultNow(),
});

export type Citation = {
  label: string; // S1, W1
  kind: "kb" | "web";
  title: string;
  url?: string | null;
  lessonId?: string | null;
  fileKey?: string | null;
  page?: number;
  start?: number;
  excerpt: string;
};

export const tutorRole = pgEnum("tutor_role", ["student", "tutor", "staff"]);

/** One private chat per student per course: the student's questions, the AI's answers, and staff replies. */
export const tutorMessages = pgTable(
  "tutor_messages",
  {
    id: id(),
    schoolId: uuid("school_id").notNull().references(() => schools.id, { onDelete: "cascade" }),
    courseId: uuid("course_id").notNull().references(() => courses.id, { onDelete: "cascade" }),
    studentId: uuid("student_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    /** Who wrote it: the student, the AI, or a staff member (authorId). */
    role: tutorRole("role").notNull(),
    authorId: uuid("author_id").references(() => users.id, { onDelete: "set null" }),
    /** The lesson the student was on. */
    lessonId: uuid("lesson_id").references(() => lessons.id, { onDelete: "set null" }),
    body: text("body").notNull(),
    citations: jsonb("citations").$type<Citation[]>().notNull().default([]),
    /** For AI answers: the question it answers. */
    replyToId: uuid("reply_to_id"),
    createdAt: createdAt(),
  },
  (t) => [index("tutor_messages_chat_idx").on(t.studentId, t.courseId, t.createdAt), index("tutor_messages_school_idx").on(t.schoolId, t.createdAt)],
);

export const escalationStatus = pgEnum("escalation_status", ["OPEN", "ANSWERED", "CLOSED"]);

/** "Ask my instructor": a tutor answer the student wants a person to check. */
export const tutorEscalations = pgTable(
  "tutor_escalations",
  {
    id: id(),
    schoolId: uuid("school_id").notNull().references(() => schools.id, { onDelete: "cascade" }),
    courseId: uuid("course_id").notNull().references(() => courses.id, { onDelete: "cascade" }),
    studentId: uuid("student_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    questionId: uuid("question_id").notNull().references(() => tutorMessages.id, { onDelete: "cascade" }),
    answerId: uuid("answer_id").notNull().unique().references(() => tutorMessages.id, { onDelete: "cascade" }),
    note: text("note"),
    status: escalationStatus("status").notNull().default("OPEN"),
    handledById: uuid("handled_by_id").references(() => users.id, { onDelete: "set null" }),
    handledAt: ts("handled_at"),
    createdAt: createdAt(),
  },
  (t) => [index("tutor_escalations_queue_idx").on(t.schoolId, t.status, t.createdAt)],
);

/** Tokens and searches per answer, for daily limits and the usage summary. */
export const aiUsage = pgTable(
  "ai_usage",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    schoolId: uuid("school_id").notNull().references(() => schools.id, { onDelete: "cascade" }),
    userId: uuid("user_id").references(() => users.id, { onDelete: "set null" }),
    kind: text("kind").notNull(), // tutor | web | draft
    model: text("model"),
    tokensIn: integer("tokens_in").notNull().default(0),
    tokensOut: integer("tokens_out").notNull().default(0),
    createdAt: createdAt(),
  },
  (t) => [index("ai_usage_school_idx").on(t.schoolId, t.kind, t.createdAt), index("ai_usage_user_idx").on(t.userId, t.kind, t.createdAt)],
);

/* ───────────── AI-drafted discussion replies ───────────── */

export const draftStatus = pgEnum("draft_status", ["DRAFTING", "READY", "CLAIMED", "PUBLISHED", "REJECTED", "FAILED"]);

/** A reply drafted for staff to review. Never shown to students until a staff member approves it. */
export const discussionDrafts = pgTable(
  "discussion_drafts",
  {
    id: id(),
    schoolId: uuid("school_id").notNull().references(() => schools.id, { onDelete: "cascade" }),
    courseId: uuid("course_id").notNull().references(() => courses.id, { onDelete: "cascade" }),
    lessonId: uuid("lesson_id").notNull().references(() => lessons.id, { onDelete: "cascade" }),
    questionId: uuid("question_id").notNull().unique().references(() => comments.id, { onDelete: "cascade" }),
    status: draftStatus("status").notNull().default("DRAFTING"),
    draft: text("draft"),
    citations: jsonb("citations").$type<(Citation & { staffOnly?: boolean })[]>().notNull().default([]),
    model: text("model"),
    error: text("error"),
    claimedById: uuid("claimed_by_id").references(() => users.id, { onDelete: "set null" }),
    claimedAt: ts("claimed_at"),
    decidedById: uuid("decided_by_id").references(() => users.id, { onDelete: "set null" }),
    decidedAt: ts("decided_at"),
    replyId: uuid("reply_id"),
    createdAt: createdAt(),
    updatedAt: ts("updated_at").notNull().defaultNow(),
  },
  (t) => [index("discussion_drafts_queue_idx").on(t.schoolId, t.status, t.createdAt)],
);

/* ───────────── Live huddles ───────────── */

/** A staff-led live session (audio, camera, screen) for a course. The realtime service keeps who is
 *  in it in memory; this row lets pages show "Live now" and keeps a history of sessions. */
export const huddles = pgTable(
  "huddles",
  {
    id: id(),
    schoolId: uuid("school_id").notNull().references(() => schools.id, { onDelete: "cascade" }),
    courseId: uuid("course_id").notNull().references(() => courses.id, { onDelete: "cascade" }),
    lessonId: uuid("lesson_id").references(() => lessons.id, { onDelete: "set null" }),
    startedById: uuid("started_by_id").references(() => users.id, { onDelete: "set null" }),
    startedAt: ts("started_at").notNull().defaultNow(),
    endedAt: ts("ended_at"),
    peakPeople: integer("peak_people").notNull().default(1),
  },
  (t) => [index("huddles_live_idx").on(t.courseId, t.endedAt)],
);

/** Code-alongs (PairPal): a shared code editor for a course, led by staff. The code is kept when it ends. */
export const codeAlongs = pgTable(
  "code_alongs",
  {
    id: id(),
    schoolId: uuid("school_id").notNull().references(() => schools.id, { onDelete: "cascade" }),
    courseId: uuid("course_id").notNull().references(() => courses.id, { onDelete: "cascade" }),
    lessonId: uuid("lesson_id").references(() => lessons.id, { onDelete: "set null" }),
    startedById: uuid("started_by_id").references(() => users.id, { onDelete: "set null" }),
    lang: text("lang").notNull().default("python"),
    sqlEngine: text("sql_engine"),
    code: text("code").notNull().default(""),
    /** Whether students see this session's code on the lesson afterwards. */
    shared: boolean("shared").notNull().default(true),
    startedAt: ts("started_at").notNull().defaultNow(),
    endedAt: ts("ended_at"),
    peakPeople: integer("peak_people").notNull().default(1),
  },
  (t) => [index("code_alongs_live_idx").on(t.courseId, t.endedAt), index("code_alongs_lesson_idx").on(t.lessonId, t.startedAt)],
);

/* ───────────── Relations (for db.query) ───────────── */

export const usersRelations = relations(users, ({ many }) => ({
  memberships: many(memberships),
  enrollments: many(enrollments),
}));
export const schoolsRelations = relations(schools, ({ many }) => ({
  memberships: many(memberships),
  courses: many(courses),
}));
export const membershipsRelations = relations(memberships, ({ one }) => ({
  school: one(schools, { fields: [memberships.schoolId], references: [schools.id] }),
  user: one(users, { fields: [memberships.userId], references: [users.id] }),
}));
export const coursesRelations = relations(courses, ({ one, many }) => ({
  school: one(schools, { fields: [courses.schoolId], references: [schools.id] }),
  instructor: one(users, { fields: [courses.instructorId], references: [users.id] }),
  modules: many(modules),
}));
export const modulesRelations = relations(modules, ({ one, many }) => ({
  course: one(courses, { fields: [modules.courseId], references: [courses.id] }),
  lessons: many(lessons),
}));
export const lessonsRelations = relations(lessons, ({ one, many }) => ({
  module: one(modules, { fields: [lessons.moduleId], references: [modules.id] }),
  attachments: many(attachments),
  questions: many(quizQuestions),
}));
export const attachmentsRelations = relations(attachments, ({ one }) => ({
  lesson: one(lessons, { fields: [attachments.lessonId], references: [lessons.id] }),
}));
export const quizQuestionsRelations = relations(quizQuestions, ({ one }) => ({
  lesson: one(lessons, { fields: [quizQuestions.lessonId], references: [lessons.id] }),
}));
export const enrollmentsRelations = relations(enrollments, ({ one }) => ({
  user: one(users, { fields: [enrollments.userId], references: [users.id] }),
  course: one(courses, { fields: [enrollments.courseId], references: [courses.id] }),
}));

export const nowSql = sql`now()`;

export type User = typeof users.$inferSelect;
export type School = typeof schools.$inferSelect;
export type Course = typeof courses.$inferSelect;
export type Lesson = typeof lessons.$inferSelect;
export type Module = typeof modules.$inferSelect;
export type Role = (typeof memberRole.enumValues)[number];
export type LessonType = (typeof lessonType.enumValues)[number];

/* ───────────── Activity (for reports) ───────────── */

/** One row per learner, lesson and day: when they opened it, how often, and roughly how long it was in view. */
export const lessonActivity = pgTable(
  "lesson_activity",
  {
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    lessonId: uuid("lesson_id").notNull().references(() => lessons.id, { onDelete: "cascade" }),
    courseId: uuid("course_id").notNull().references(() => courses.id, { onDelete: "cascade" }),
    schoolId: uuid("school_id").notNull().references(() => schools.id, { onDelete: "cascade" }),
    day: date("day").notNull(),
    views: integer("views").notNull().default(0),
    /** Seconds the lesson was open in a visible tab, counted from heartbeats (at most 60 per beat). */
    seconds: integer("seconds").notNull().default(0),
    firstAt: ts("first_at").notNull().defaultNow(),
    lastAt: ts("last_at").notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.userId, t.lessonId, t.day] }),
    index("lesson_activity_course_day_idx").on(t.courseId, t.day),
    index("lesson_activity_school_day_idx").on(t.schoolId, t.day),
  ],
);

/** Who was in each huddle or code-along, and for how long. */
export const liveAttendance = pgTable(
  "live_attendance",
  {
    id: id(),
    kind: text("kind").$type<"huddle" | "codealong">().notNull(),
    /** huddles.id or code_alongs.id */
    sessionId: uuid("session_id").notNull(),
    schoolId: uuid("school_id").notNull().references(() => schools.id, { onDelete: "cascade" }),
    courseId: uuid("course_id").notNull().references(() => courses.id, { onDelete: "cascade" }),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    staff: boolean("staff").notNull().default(false),
    joinedAt: ts("joined_at").notNull().defaultNow(),
    leftAt: ts("left_at"),
  },
  (t) => [index("live_attendance_session_idx").on(t.sessionId), index("live_attendance_course_idx").on(t.courseId, t.joinedAt)],
);

/** A nudge email staff sent a learner about a course (for "nudged 2 days ago" and not repeating too soon). */
export const nudges = pgTable(
  "nudges",
  {
    id: id(),
    schoolId: uuid("school_id").notNull().references(() => schools.id, { onDelete: "cascade" }),
    courseId: uuid("course_id").notNull().references(() => courses.id, { onDelete: "cascade" }),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    sentById: uuid("sent_by_id").references(() => users.id, { onDelete: "set null" }),
    subject: text("subject").notNull(),
    sentAt: ts("sent_at").notNull().defaultNow(),
  },
  (t) => [index("nudges_learner_idx").on(t.userId, t.courseId, t.sentAt), index("nudges_school_idx").on(t.schoolId, t.sentAt)],
);

/** A learner asking to renew (or extend) access to a course; staff send a code once they're paid. */
export const renewalRequests = pgTable(
  "renewal_requests",
  {
    id: id(),
    schoolId: uuid("school_id").notNull().references(() => schools.id, { onDelete: "cascade" }),
    courseId: uuid("course_id").notNull().references(() => courses.id, { onDelete: "cascade" }),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    message: text("message"),
    status: text("status").$type<"OPEN" | "DONE" | "DISMISSED">().notNull().default("OPEN"),
    createdAt: createdAt(),
    /** When the learner last pressed "Let the school know" (asking again updates this). */
    askedAt: ts("asked_at").notNull().defaultNow(),
    handledById: uuid("handled_by_id").references(() => users.id, { onDelete: "set null" }),
    handledAt: ts("handled_at"),
    /** The code sent, when staff sent one from here. */
    codeId: uuid("code_id").references(() => accessCodes.id, { onDelete: "set null" }),
  },
  (t) => [
    uniqueIndex("renewal_requests_open_uq").on(t.userId, t.courseId).where(sql`status = 'OPEN'`),
    index("renewal_requests_school_idx").on(t.schoolId, t.status, t.askedAt),
  ],
);
