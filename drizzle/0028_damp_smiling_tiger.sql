CREATE TABLE "role_audit_logs" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"actor_id" varchar,
	"actor_name" text NOT NULL,
	"target_id" varchar,
	"target_name" text NOT NULL,
	"from_role" varchar NOT NULL,
	"to_role" varchar NOT NULL,
	"changed_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "role_audit_logs_from_role_check" CHECK ("role_audit_logs"."from_role" in ('admin', 'teacher')),
	CONSTRAINT "role_audit_logs_to_role_check" CHECK ("role_audit_logs"."to_role" in ('admin', 'teacher'))
);
--> statement-breakpoint
ALTER TABLE "role_audit_logs" ADD CONSTRAINT "role_audit_logs_actor_id_users_id_fk" FOREIGN KEY ("actor_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "role_audit_logs" ADD CONSTRAINT "role_audit_logs_target_id_users_id_fk" FOREIGN KEY ("target_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "role_audit_logs_target_idx" ON "role_audit_logs" USING btree ("target_id");--> statement-breakpoint
CREATE INDEX "role_audit_logs_changed_at_idx" ON "role_audit_logs" USING btree ("changed_at");--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "users_role_check" CHECK ("users"."role" in ('admin', 'teacher'));