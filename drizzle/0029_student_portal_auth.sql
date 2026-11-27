-- Forward-only student portal schema.
--
-- The staff OTP migration (users.status, last_login_at, login_otp_codes and
-- removal of users.password/is_approved) was already applied to the live
-- database by an earlier hand-written migration. This file therefore adds only
-- the student-scoped objects that are still missing, and leaves staff tables
-- and password_reset_codes untouched.
CREATE TABLE IF NOT EXISTS "student_otp_codes" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"email" text NOT NULL,
	"code_hash" text NOT NULL,
	"expires_at" timestamp NOT NULL,
	"is_used" boolean DEFAULT false NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "student_sessions" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"student_id" varchar NOT NULL,
	"token_hash" text NOT NULL,
	"expires_at" timestamp NOT NULL,
	"revoked_at" timestamp,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'student_sessions_token_hash_unique'
  ) THEN
    ALTER TABLE "student_sessions"
      ADD CONSTRAINT "student_sessions_token_hash_unique" UNIQUE ("token_hash");
  END IF;
END $$;
--> statement-breakpoint
DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'student_sessions_student_id_students_id_fk'
  ) THEN
    ALTER TABLE "student_sessions"
      ADD CONSTRAINT "student_sessions_student_id_students_id_fk"
      FOREIGN KEY ("student_id") REFERENCES "public"."students"("id")
      ON DELETE cascade ON UPDATE no action;
  END IF;
END $$;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "student_otp_codes_email_idx" ON "student_otp_codes" USING btree ("email");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "student_sessions_student_idx" ON "student_sessions" USING btree ("student_id");--> statement-breakpoint
ALTER TABLE "students" ADD COLUMN IF NOT EXISTS "portal_password_hash" text;--> statement-breakpoint
ALTER TABLE "students" ADD COLUMN IF NOT EXISTS "portal_password_updated_at" timestamp;
