-- OTP Authentication Migration
-- Removes password column, adds status and last_login_at to users
-- Creates login_otp_codes table for passwordless authentication

-- Create login_otp_codes table for OTP-based authentication
CREATE TABLE "login_otp_codes" (
	"id" varchar PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"email" text NOT NULL,
	"code_hash" text NOT NULL,
	"expires_at" timestamp NOT NULL,
	"is_used" boolean DEFAULT false NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "login_otp_codes_email_idx" ON "login_otp_codes" USING btree ("email");
--> statement-breakpoint

-- Add status and last_login_at columns to users
ALTER TABLE "users" ADD COLUMN "status" text DEFAULT 'pending_verification' NOT NULL;
--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "last_login_at" timestamp;
--> statement-breakpoint

-- Add status check constraint
ALTER TABLE "users" ADD CONSTRAINT "users_status_check" CHECK ("users"."status" in ('pending_verification', 'active', 'disabled'));
--> statement-breakpoint

-- Drop password column (no longer needed for OTP auth)
ALTER TABLE "users" DROP COLUMN "password";
--> statement-breakpoint

-- Drop is_approved column (replaced by status)
ALTER TABLE "users" DROP COLUMN "is_approved";