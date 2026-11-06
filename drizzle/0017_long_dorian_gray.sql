CREATE TABLE "teachers" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"email" text,
	"phone" text,
	"specialization" text,
	"notes" text,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "classes" ADD COLUMN "teacher_id" varchar;--> statement-breakpoint
CREATE UNIQUE INDEX "teachers_name_lower_idx" ON "teachers" USING btree (lower("name"));--> statement-breakpoint
CREATE UNIQUE INDEX "teachers_email_lower_idx" ON "teachers" USING btree (lower("email"));--> statement-breakpoint
ALTER TABLE "classes" ADD CONSTRAINT "classes_teacher_id_teachers_id_fk" FOREIGN KEY ("teacher_id") REFERENCES "public"."teachers"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "classes_teacher_id_idx" ON "classes" USING btree ("teacher_id");--> statement-breakpoint
-- Backfill: turn every distinct free-text teacher name already on classes
-- into a proper teacher record (deduplicated case-insensitively), then link
-- the classes to it and normalise the display name to the canonical record.
INSERT INTO "teachers" ("name")
SELECT DISTINCT ON (lower(trim("teacher"))) trim("teacher")
FROM "classes"
WHERE "teacher" IS NOT NULL AND trim("teacher") <> ''
ORDER BY lower(trim("teacher"));--> statement-breakpoint
UPDATE "classes" AS c
SET "teacher_id" = t."id",
    "teacher" = t."name"
FROM "teachers" AS t
WHERE c."teacher_id" IS NULL
  AND trim(c."teacher") <> ''
  AND lower(t."name") = lower(trim(c."teacher"));