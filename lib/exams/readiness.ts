/**
 * Workflow readiness for an exam (plan §3.3, revised admin flow).
 *
 * The exam moves through four admin steps — plan (papers + roster),
 * timetable (every paper placed), marks (every participant × paper entry
 * present), results (published). Both the detail header and the list derive
 * their "next step" from this single pure helper so the two screens never
 * disagree about what remains.
 */

export type ExamReadinessStep =
  | "cancelled"
  | "papers"
  | "participants"
  | "timetable"
  | "marks"
  | "start"
  | "publish"
  | "done";

export interface ExamReadinessInput {
  status: string;
  resultsPublished: boolean;
  /** Non-cancelled papers. */
  activeSessionCount: number;
  /** Non-cancelled papers with a date and both times set. */
  placedCount: number;
  /** Included students. */
  participantCount: number;
  /** Included participant × non-cancelled paper pairs. */
  requiredMarkEntries: number;
  /** Pairs that already have a marks value or absent/exempt status. */
  recordedMarkEntries: number;
}

export interface ExamReadinessStage {
  key: "plan" | "timetable" | "marks" | "results";
  label: string;
  done: boolean;
  detail: string;
}

export interface ExamReadiness {
  stages: ExamReadinessStage[];
  firstPending: ExamReadinessStage | undefined;
  step: ExamReadinessStep;
}

export function examReadiness(input: ExamReadinessInput): ExamReadiness {
  if (input.status === "cancelled") {
    return { stages: [], firstPending: undefined, step: "cancelled" };
  }

  const planDone = input.activeSessionCount > 0 && input.participantCount > 0;
  const timetableDone =
    input.activeSessionCount > 0 && input.placedCount >= input.activeSessionCount;
  const marksDone =
    input.requiredMarkEntries > 0 &&
    input.recordedMarkEntries >= input.requiredMarkEntries;

  const stages: ExamReadinessStage[] = [
    {
      key: "plan",
      label: "Plan",
      done: planDone,
      detail: planDone
        ? `${input.activeSessionCount} paper${input.activeSessionCount === 1 ? "" : "s"} · ${input.participantCount} student${input.participantCount === 1 ? "" : "s"}`
        : input.activeSessionCount === 0
          ? "Add the first paper"
          : "Add participants",
    },
    {
      key: "timetable",
      label: "Timetable",
      done: timetableDone,
      detail: timetableDone
        ? "All papers placed"
        : `${input.placedCount}/${input.activeSessionCount} placed`,
    },
    {
      key: "marks",
      label: "Marks",
      done: marksDone,
      detail: marksDone
        ? "All entries ready"
        : `${input.recordedMarkEntries}/${input.requiredMarkEntries} entries`,
    },
    {
      key: "results",
      label: "Results",
      done: input.resultsPublished,
      detail: input.resultsPublished ? "Published" : "Not published",
    },
  ];

  const firstPending = stages.find((stage) => !stage.done);

  let step: ExamReadinessStep;
  if (!firstPending) {
    step = "done";
  } else if (firstPending.key === "results") {
    step =
      input.status === "ongoing" || input.status === "completed"
        ? "publish"
        : "start";
  } else if (firstPending.key === "plan") {
    step = input.activeSessionCount === 0 ? "papers" : "participants";
  } else if (firstPending.key === "timetable") {
    step = "timetable";
  } else {
    step = "marks";
  }

  return { stages, firstPending, step };
}
