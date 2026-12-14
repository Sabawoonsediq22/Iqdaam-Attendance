-- pass_percent replaces the old aggregate passing_marks: the threshold is now
-- a percentage of the scored papers, so convert the stored mark value before
-- dropping the old column.
ALTER TABLE "exams" ADD COLUMN "pass_percent" integer DEFAULT 50 NOT NULL;--> statement-breakpoint
UPDATE "exams"
SET "pass_percent" = LEAST(
  100,
  GREATEST(
    0,
    ROUND("passing_marks"::numeric * 100 / NULLIF("total_marks", 0))::integer
  )
);--> statement-breakpoint
ALTER TABLE "exams" DROP COLUMN "passing_marks";--> statement-breakpoint
ALTER TABLE "exam_results" ADD COLUMN "total_marks" numeric(7, 2) DEFAULT '0.00' NOT NULL;--> statement-breakpoint
ALTER TABLE "exam_results" ADD COLUMN "scored_sessions" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
-- Backfill the published rows so existing results show "obtained / total"
-- without a re-query: total = effective maxima of the papers that counted.
UPDATE "exam_results" r
SET
  "total_marks" = COALESCE(agg.total_marks, 0::numeric),
  "scored_sessions" = COALESCE(agg.scored_sessions, 0)
FROM (
  SELECT
    m.student_id,
    s.exam_id,
    SUM(COALESCE(s.max_marks, e.total_marks)) AS total_marks,
    COUNT(*) AS scored_sessions
  FROM "exam_marks" m
  INNER JOIN "exam_sessions" s
    ON s.id = m.session_id AND s.status <> 'cancelled'
  INNER JOIN "exams" e ON e.id = s.exam_id
  WHERE m.status = 'present' AND m.marks IS NOT NULL
  GROUP BY m.student_id, s.exam_id
) agg
WHERE r.exam_id = agg.exam_id AND r.student_id = agg.student_id;
