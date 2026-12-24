CREATE TABLE "code_alongs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"school_id" uuid NOT NULL,
	"course_id" uuid NOT NULL,
	"lesson_id" uuid,
	"started_by_id" uuid,
	"lang" text DEFAULT 'python' NOT NULL,
	"sql_engine" text,
	"code" text DEFAULT '' NOT NULL,
	"shared" boolean DEFAULT true NOT NULL,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"ended_at" timestamp with time zone,
	"peak_people" integer DEFAULT 1 NOT NULL
);
--> statement-breakpoint
ALTER TABLE "code_alongs" ADD CONSTRAINT "code_alongs_school_id_schools_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."schools"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "code_alongs" ADD CONSTRAINT "code_alongs_course_id_courses_id_fk" FOREIGN KEY ("course_id") REFERENCES "public"."courses"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "code_alongs" ADD CONSTRAINT "code_alongs_lesson_id_lessons_id_fk" FOREIGN KEY ("lesson_id") REFERENCES "public"."lessons"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "code_alongs" ADD CONSTRAINT "code_alongs_started_by_id_users_id_fk" FOREIGN KEY ("started_by_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "code_alongs_live_idx" ON "code_alongs" USING btree ("course_id","ended_at");--> statement-breakpoint
CREATE INDEX "code_alongs_lesson_idx" ON "code_alongs" USING btree ("lesson_id","started_at");