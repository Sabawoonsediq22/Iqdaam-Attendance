-- Migration: add receipts table for thermal fee receipt printing.
CREATE TABLE "receipts" (
  "id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "fee_id" varchar NOT NULL,
  "receipt_number" varchar NOT NULL,
  "amount_paid" numeric(10, 2) NOT NULL,
  "payment_method" varchar DEFAULT 'cash' NOT NULL,
  "received_by" varchar NOT NULL,
  "notes" text,
  "is_refund" boolean DEFAULT false NOT NULL,
  "original_receipt_id" varchar,
  "printed_at" timestamp,
  "print_count" integer DEFAULT 0 NOT NULL,
  "created_at" timestamp DEFAULT now() NOT NULL,
  CONSTRAINT "receipts_receipt_number_unique" UNIQUE("receipt_number")
);
--> statement-breakpoint
ALTER TABLE "receipts" ADD CONSTRAINT "receipts_fee_id_fees_id_fk" FOREIGN KEY ("fee_id") REFERENCES "public"."fees"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "receipts" ADD CONSTRAINT "receipts_received_by_users_id_fk" FOREIGN KEY ("received_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "receipts" ADD CONSTRAINT "receipts_original_receipt_id_receipts_id_fk" FOREIGN KEY ("original_receipt_id") REFERENCES "public"."receipts"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
CREATE INDEX "receipts_fee_id_idx" ON "receipts" USING btree ("fee_id");
--> statement-breakpoint
CREATE INDEX "receipts_receipt_number_idx" ON "receipts" USING btree ("receipt_number");
--> statement-breakpoint
CREATE INDEX "receipts_created_at_idx" ON "receipts" USING btree ("created_at");