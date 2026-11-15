-- Migration: add examination management (exam types, rooms, exams, sessions,
-- participants, marks, results, audit trail) + seed default exam types +
-- link teacher user accounts to teacher records (users.teacher_id).
--
-- Design mirrors the expense module: configurable reference tables with
-- isActive soft-retirement, an append-only audit table with a RESTRICT FK,
-- and status columns instead of deletions for anything with history.
--
-- Related: plan/exam-management-plan.md §4.

-- ── exam_types ──────────────────────────────────────────────────────────────
-- Configurable exam categories (Monthly, Midterm, Final, …). Seeded below;
-- the UI always reads them from the API, nothing is hardcoded client-side.
CREATE TABLE "exam_types" (
  "id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "name" text NOT NULL,
  "description" text,
  "is_active" boolean DEFAULT true NOT NULL,
  "created_at" timestamp DEFAULT now() NOT NULL,
  "updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX "exam_types_name_lower_idx" ON "exam_types" USING btree (lower("name"));
--> statement-breakpoint
-- ── exam_rooms ──────────────────────────────────────────────────────────────
-- Physical examination rooms with seating capacity. Referenced by exam
-- sessions (ON DELETE SET NULL so history keeps a NULL room rather than
-- vanishing); deletion is guarded at the API level while sessions exist.
CREATE TABLE "exam_rooms" (
  "id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "name" text NOT NULL,
  "capacity" integer NOT NULL,
  "location" text,
  "notes" text,
  "is_active" boolean DEFAULT true NOT NULL,
  "created_at" timestamp DEFAULT now() NOT NULL,
  "updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX "exam_rooms_name_lower_idx" ON "exam_rooms" USING btree (lower("name"));
--> statement-breakpoint
-- ── exams ───────────────────────────────────────────────────────────────────
-- The exam header. program_id is scoping only (SET NULL, like classes) — the
-- real participant link is exam_participants. created_by / results_published_by
-- are always set server-side from the session user.
CREATE TABLE "exams" (
  "id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "title" text NOT NULL,
  "exam_type_id" varchar NOT NULL,
  "program_id" varchar,
  "term" text,
  "description" text,
  "start_date" date NOT NULL,
  "end_date" date NOT NULL,
  "total_marks" integer DEFAULT 100 NOT NULL,
  "passing_marks" integer NOT NULL,
  "grade_bands" jsonb,
  "scheduling_prefs" jsonb,
  "status" varchar DEFAULT 'draft' NOT NULL,
  "cancel_reason" text,
  "results_published_at" timestamp,
  "results_published_by" varchar,
  "created_by" varchar NOT NULL,
  "created_at" timestamp DEFAULT now() NOT NULL,
  "updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "exams" ADD CONSTRAINT "exams_exam_type_id_exam_types_id_fk" FOREIGN KEY ("exam_type_id") REFERENCES "public"."exam_types"("id") ON DELETE restrict ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "exams" ADD CONSTRAINT "exams_program_id_programs_id_fk" FOREIGN KEY ("program_id") REFERENCES "public"."programs"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "exams" ADD CONSTRAINT "exams_results_published_by_users_id_fk" FOREIGN KEY ("results_published_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "exams" ADD CONSTRAINT "exams_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
CREATE INDEX "exams_exam_type_id_idx" ON "exams" USING btree ("exam_type_id");
--> statement-breakpoint
CREATE INDEX "exams_program_id_idx" ON "exams" USING btree ("program_id");
--> statement-breakpoint
CREATE INDEX "exams_status_idx" ON "exams" USING btree ("status");
--> statement-breakpoint
CREATE INDEX "exams_start_date_idx" ON "exams" USING btree ("start_date");
--> statement-breakpoint
CREATE INDEX "exams_created_by_idx" ON "exams" USING btree ("created_by");
--> statement-breakpoint
-- ── exam_sessions ───────────────────────────────────────────────────────────
-- The schedulable unit (a paper/subject slot). date/times are NULL while the
-- session is unscheduled. room_id/invigilator_id use SET NULL so an old
-- session keeps its history when a room is removed or a teacher is deleted.
CREATE TABLE "exam_sessions" (
  "id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "exam_id" varchar NOT NULL,
  "title" text NOT NULL,
  "sequence" integer DEFAULT 1 NOT NULL,
  "date" date,
  "start_time" text,
  "end_time" text,
  "duration_minutes" integer DEFAULT 60 NOT NULL,
  "room_id" varchar,
  "invigilator_id" varchar,
  "max_marks" integer,
  "status" varchar DEFAULT 'unscheduled' NOT NULL,
  "notes" text,
  "created_at" timestamp DEFAULT now() NOT NULL,
  "updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "exam_sessions" ADD CONSTRAINT "exam_sessions_exam_id_exams_id_fk" FOREIGN KEY ("exam_id") REFERENCES "public"."exams"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "exam_sessions" ADD CONSTRAINT "exam_sessions_room_id_exam_rooms_id_fk" FOREIGN KEY ("room_id") REFERENCES "public"."exam_rooms"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "exam_sessions" ADD CONSTRAINT "exam_sessions_invigilator_id_teachers_id_fk" FOREIGN KEY ("invigilator_id") REFERENCES "public"."teachers"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
CREATE INDEX "exam_sessions_exam_id_idx" ON "exam_sessions" USING btree ("exam_id");
--> statement-breakpoint
CREATE INDEX "exam_sessions_date_idx" ON "exam_sessions" USING btree ("date");
--> statement-breakpoint
CREATE INDEX "exam_sessions_room_id_idx" ON "exam_sessions" USING btree ("room_id");
--> statement-breakpoint
CREATE INDEX "exam_sessions_invigilator_id_idx" ON "exam_sessions" USING btree ("invigilator_id");
--> statement-breakpoint
-- Session titles are unique per exam, case-insensitively ("Grammar" vs
-- "grammar" must not both exist under one exam).
CREATE UNIQUE INDEX "exam_sessions_exam_title_lower_idx" ON "exam_sessions" USING btree ("exam_id", lower("title"));
--> statement-breakpoint
-- ── exam_participants ───────────────────────────────────────────────────────
-- Materialized exam roster. Rows are derived from student_classes (source
-- 'auto') and can be individually excluded/exempted without touching
-- enrollment; re-syncs only add net-new enrollments.
CREATE TABLE "exam_participants" (
  "id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "exam_id" varchar NOT NULL,
  "student_id" varchar NOT NULL,
  "status" varchar DEFAULT 'included' NOT NULL,
  "source" varchar DEFAULT 'auto' NOT NULL,
  "note" text,
  "created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "exam_participants" ADD CONSTRAINT "exam_participants_exam_id_exams_id_fk" FOREIGN KEY ("exam_id") REFERENCES "public"."exams"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "exam_participants" ADD CONSTRAINT "exam_participants_student_id_students_id_fk" FOREIGN KEY ("student_id") REFERENCES "public"."students"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
CREATE UNIQUE INDEX "unique_exam_participant" ON "exam_participants" USING btree ("exam_id", "student_id");
--> statement-breakpoint
CREATE INDEX "exam_participants_student_id_idx" ON "exam_participants" USING btree ("student_id");
--> statement-breakpoint
CREATE INDEX "exam_participants_exam_id_idx" ON "exam_participants" USING btree ("exam_id");
--> statement-breakpoint
-- ── exam_marks ──────────────────────────────────────────────────────────────
-- Per (session, student) marks entry. Rows may exist with marks=NULL (roster
-- pre-materialization for the marks grid); status present|absent|exempt.
CREATE TABLE "exam_marks" (
  "id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "session_id" varchar NOT NULL,
  "student_id" varchar NOT NULL,
  "marks" numeric(6, 2),
  "status" varchar DEFAULT 'present' NOT NULL,
  "entered_by" varchar,
  "entered_at" timestamp,
  "updated_by" varchar,
  "updated_at" timestamp,
  "comment" text
);
--> statement-breakpoint
ALTER TABLE "exam_marks" ADD CONSTRAINT "exam_marks_session_id_exam_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."exam_sessions"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "exam_marks" ADD CONSTRAINT "exam_marks_student_id_students_id_fk" FOREIGN KEY ("student_id") REFERENCES "public"."students"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "exam_marks" ADD CONSTRAINT "exam_marks_entered_by_users_id_fk" FOREIGN KEY ("entered_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "exam_marks" ADD CONSTRAINT "exam_marks_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
CREATE UNIQUE INDEX "unique_exam_mark" ON "exam_marks" USING btree ("session_id", "student_id");
--> statement-breakpoint
CREATE INDEX "exam_marks_student_id_idx" ON "exam_marks" USING btree ("student_id");
--> statement-breakpoint
CREATE INDEX "exam_marks_session_id_idx" ON "exam_marks" USING btree ("session_id");
--> statement-breakpoint
-- ── exam_results ────────────────────────────────────────────────────────────
-- Immutable per-student publication snapshot, written by the publication
-- transaction only. Historical results survive later marks corrections
-- (corrections update the row and leave the original in the audit trail).
-- These are also the rows the future Expo student app reads.
CREATE TABLE "exam_results" (
  "id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "exam_id" varchar NOT NULL,
  "student_id" varchar NOT NULL,
  "obtained" numeric(7, 2) NOT NULL,
  "percent" numeric(5, 2) NOT NULL,
  "grade" text,
  "passed" boolean NOT NULL,
  "total_sessions" integer NOT NULL,
  "absent_sessions" integer NOT NULL,
  "published_at" timestamp NOT NULL,
  "published_by" varchar NOT NULL,
  "created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "exam_results" ADD CONSTRAINT "exam_results_exam_id_exams_id_fk" FOREIGN KEY ("exam_id") REFERENCES "public"."exams"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "exam_results" ADD CONSTRAINT "exam_results_student_id_students_id_fk" FOREIGN KEY ("student_id") REFERENCES "public"."students"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "exam_results" ADD CONSTRAINT "exam_results_published_by_users_id_fk" FOREIGN KEY ("published_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
CREATE UNIQUE INDEX "unique_exam_result" ON "exam_results" USING btree ("exam_id", "student_id");
--> statement-breakpoint
CREATE INDEX "exam_results_student_id_idx" ON "exam_results" USING btree ("student_id");
--> statement-breakpoint
CREATE INDEX "exam_results_exam_id_idx" ON "exam_results" USING btree ("exam_id");
--> statement-breakpoint
-- ── exam_audits ─────────────────────────────────────────────────────────────
-- Append-only trail for scheduling/publication/correction events, written in
-- the same transaction as the change (expense_audits pattern).
CREATE TABLE "exam_audits" (
  "id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "exam_id" varchar NOT NULL,
  "session_id" varchar,
  "action" varchar NOT NULL,
  "changed_by" varchar NOT NULL,
  "changed_at" timestamp DEFAULT now() NOT NULL,
  "before" jsonb,
  "after" jsonb,
  "note" text
);
--> statement-breakpoint
-- RESTRICT (never cascade): audit history must survive as long as the exam
-- exists; a manual hard delete of an exam must fail loudly (draft-exam
-- deletion removes its audit rows explicitly inside the delete transaction).
ALTER TABLE "exam_audits" ADD CONSTRAINT "exam_audits_exam_id_exams_id_fk" FOREIGN KEY ("exam_id") REFERENCES "public"."exams"("id") ON DELETE restrict ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "exam_audits" ADD CONSTRAINT "exam_audits_changed_by_users_id_fk" FOREIGN KEY ("changed_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
CREATE INDEX "exam_audits_exam_id_idx" ON "exam_audits" USING btree ("exam_id");
--> statement-breakpoint
CREATE INDEX "exam_audits_changed_at_idx" ON "exam_audits" USING btree ("changed_at");
--> statement-breakpoint
-- ── users.teacher_id ────────────────────────────────────────────────────────
-- Links a staff user account to its teacher record so the API can authorize
-- class-teacher relationships (e.g. marks entry) server-side. Nullable —
-- admin accounts have no teacher record; unique — one user per teacher.
ALTER TABLE "users" ADD COLUMN "teacher_id" varchar;
--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "users_teacher_id_teachers_id_fk" FOREIGN KEY ("teacher_id") REFERENCES "public"."teachers"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
CREATE UNIQUE INDEX "users_teacher_id_unique_idx" ON "users" USING btree ("teacher_id");
--> statement-breakpoint
-- Seed default exam types (idempotent).
INSERT INTO "exam_types" ("name") VALUES
  ('Monthly'),
  ('Midterm'),
  ('Final'),
  ('Placement'),
  ('Quiz')
ON CONFLICT DO NOTHING;
