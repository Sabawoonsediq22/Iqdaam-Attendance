-- Migration: drop the `exam_audits` table.
-- The exam History (audit) tab was removed — no UI, hook, route, or service
-- code reads or writes it anymore, so the append-only trail has no consumer.
-- Nothing references exam_audits (its own FKs to exams/users vanish with the
-- drop), so the table can be dropped outright.

DROP TABLE IF EXISTS "exam_audits";