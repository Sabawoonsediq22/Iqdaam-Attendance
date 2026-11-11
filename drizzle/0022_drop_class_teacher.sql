-- Migration: drop the denormalized `classes.teacher` display snapshot.
-- `classes.teacher_id` is the single source of truth for the teacher now: it
-- becomes NOT NULL and its FK switches from SET NULL to RESTRICT, so a class
-- can never end up ownerless (which is exactly what the API already enforces
-- when a teacher still has classes). Every read that needs a display name
-- joins `teachers` instead of reading a stored copy of the name.

ALTER TABLE "classes" ALTER COLUMN "teacher_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "classes" DROP CONSTRAINT "classes_teacher_id_teachers_id_fk";--> statement-breakpoint
ALTER TABLE "classes" ADD CONSTRAINT "classes_teacher_id_teachers_id_fk" FOREIGN KEY ("teacher_id") REFERENCES "public"."teachers"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "classes" DROP COLUMN "teacher";
