CREATE TABLE "student_push_tokens" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"student_id" varchar NOT NULL,
	"token" text NOT NULL,
	"platform" varchar NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "student_push_tokens_token_unique" UNIQUE("token")
);
--> statement-breakpoint
ALTER TABLE "student_push_tokens" ADD CONSTRAINT "student_push_tokens_student_id_students_id_fk" FOREIGN KEY ("student_id") REFERENCES "public"."students"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "student_push_tokens_student_idx" ON "student_push_tokens" USING btree ("student_id");