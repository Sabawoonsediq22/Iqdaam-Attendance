CREATE TABLE "class_promotion_steps" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"position" integer NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "class_promotion_steps_position_check" CHECK ("class_promotion_steps"."position" >= 0)
);
--> statement-breakpoint
CREATE UNIQUE INDEX "class_promotion_steps_position_idx" ON "class_promotion_steps" USING btree ("position");--> statement-breakpoint
CREATE UNIQUE INDEX "class_promotion_steps_name_lower_idx" ON "class_promotion_steps" USING btree (lower("name"));