-- Migration: drop the `exams.scheduling_prefs` column.
-- The Smart Scheduling tab (auto-generator) was removed — no UI, hook,
-- route, or service code reads or writes these preferences anymore. The
-- manual placement validator uses built-in default rules instead.

ALTER TABLE "exams" DROP COLUMN IF EXISTS "scheduling_prefs";
