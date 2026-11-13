-- Migration: add expense management (categories, expenses, audit trail,
-- attachments) + seed default expense categories.
CREATE TABLE "expense_categories" (
  "id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "name" text NOT NULL,
  "description" text,
  "is_active" boolean DEFAULT true NOT NULL,
  "created_at" timestamp DEFAULT now() NOT NULL,
  "updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX "expense_categories_name_lower_idx" ON "expense_categories" USING btree (lower("name"));
--> statement-breakpoint
CREATE TABLE "expenses" (
  "id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "title" text NOT NULL,
  "amount" numeric(10, 2) NOT NULL,
  "category_id" varchar NOT NULL,
  "payment_date" date NOT NULL,
  "payment_method" varchar DEFAULT 'cash' NOT NULL,
  "recipient" text,
  "notes" text,
  "status" varchar DEFAULT 'recorded' NOT NULL,
  "recorded_by" varchar NOT NULL,
  "cancelled_by" varchar,
  "cancelled_at" timestamp,
  "cancel_reason" text,
  "created_at" timestamp DEFAULT now() NOT NULL,
  "updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_category_id_expense_categories_id_fk" FOREIGN KEY ("category_id") REFERENCES "public"."expense_categories"("id") ON DELETE restrict ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_recorded_by_users_id_fk" FOREIGN KEY ("recorded_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_cancelled_by_users_id_fk" FOREIGN KEY ("cancelled_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
CREATE INDEX "expenses_category_id_idx" ON "expenses" USING btree ("category_id");
--> statement-breakpoint
CREATE INDEX "expenses_payment_date_idx" ON "expenses" USING btree ("payment_date");
--> statement-breakpoint
CREATE INDEX "expenses_status_idx" ON "expenses" USING btree ("status");
--> statement-breakpoint
CREATE INDEX "expenses_recorded_by_idx" ON "expenses" USING btree ("recorded_by");
--> statement-breakpoint
CREATE INDEX "expenses_created_at_idx" ON "expenses" USING btree ("created_at");
--> statement-breakpoint
CREATE TABLE "expense_audits" (
  "id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "expense_id" varchar NOT NULL,
  "action" varchar NOT NULL,
  "changed_by" varchar NOT NULL,
  "changed_at" timestamp DEFAULT now() NOT NULL,
  "before" jsonb,
  "after" jsonb,
  "note" text
);
--> statement-breakpoint
-- RESTRICT (never cascade): audit history must survive as long as the
-- expense exists, and a manual hard delete of an expense must fail loudly.
ALTER TABLE "expense_audits" ADD CONSTRAINT "expense_audits_expense_id_expenses_id_fk" FOREIGN KEY ("expense_id") REFERENCES "public"."expenses"("id") ON DELETE restrict ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "expense_audits" ADD CONSTRAINT "expense_audits_changed_by_users_id_fk" FOREIGN KEY ("changed_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
CREATE INDEX "expense_audits_expense_id_idx" ON "expense_audits" USING btree ("expense_id");
--> statement-breakpoint
CREATE INDEX "expense_audits_changed_at_idx" ON "expense_audits" USING btree ("changed_at");
--> statement-breakpoint
CREATE TABLE "expense_attachments" (
  "id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "expense_id" varchar NOT NULL,
  "url" text NOT NULL,
  "name" text NOT NULL,
  "size" integer,
  "uploaded_by" varchar NOT NULL,
  "created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
-- RESTRICT (never cascade): attachments must never vanish with the expense.
ALTER TABLE "expense_attachments" ADD CONSTRAINT "expense_attachments_expense_id_expenses_id_fk" FOREIGN KEY ("expense_id") REFERENCES "public"."expenses"("id") ON DELETE restrict ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "expense_attachments" ADD CONSTRAINT "expense_attachments_uploaded_by_users_id_fk" FOREIGN KEY ("uploaded_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
CREATE INDEX "expense_attachments_expense_id_idx" ON "expense_attachments" USING btree ("expense_id");
--> statement-breakpoint
-- Seed default categories (idempotent; the UI always reads from the API,
-- nothing is hardcoded client-side).
INSERT INTO "expense_categories" ("name") VALUES
  ('Staff Salaries'),
  ('Rent'),
  ('Electricity and Water'),
  ('Internet'),
  ('Teaching Materials'),
  ('Office Supplies'),
  ('Equipment and Maintenance'),
  ('Transportation'),
  ('Marketing and Advertising'),
  ('Other Expenses')
ON CONFLICT DO NOTHING;
