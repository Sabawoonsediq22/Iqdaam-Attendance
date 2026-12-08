ALTER TABLE "scheduled_reports" DISABLE ROW LEVEL SECURITY;--> statement-breakpoint
DROP TABLE "scheduled_reports" CASCADE;--> statement-breakpoint
ALTER TABLE "user_preferences" ALTER COLUMN "notification_categories" SET DEFAULT '{"attendance":true,"classes":true,"students":true,"fees":true,"expenses":true,"exams":true,"staff":true,"programs":true,"users":true,"system":true}'::jsonb;