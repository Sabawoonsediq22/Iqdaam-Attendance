import { sql } from "drizzle-orm";
import {
  pgTable,
  text,
  varchar,
  timestamp,
  date,
  boolean,
  unique,
  decimal,
  index,
  integer,
  uniqueIndex,
  foreignKey,
  jsonb,
} from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod";
import { isIsoDate, todayIsoDate } from "./dates";
import { parseTime, timeToMinutes } from "./time";

// Relationships: One-to-many with classes (a class belongs to at most one program)
export const programs = pgTable(
  "programs",
  {
    id: varchar("id")
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    // Display name, e.g. "Diploma in English Language". Uniqueness is
    // case-insensitive and enforced by programs_name_lower_idx below.
    name: text("name").notNull(),
    description: text("description"),
    createdAt: timestamp("created_at")
      .notNull()
      .default(sql`now()`),
    updatedAt: timestamp("updated_at")
      .notNull()
      .default(sql`now()`),
  },
  (table) => ({
    nameLowerIdx: uniqueIndex("programs_name_lower_idx").on(
      sql`lower(${table.name})`
    ),
  })
);

// Relationships: One-to-many with classes (a class belongs to at most one
// teacher). Teachers are proper records — the class forms select from this
// table instead of free-typing a name — so duplicate/inconsistent names
// cannot creep in. Deletion is guarded at the API level while classes are
// still assigned (deactivate instead); the FK falls back to SET NULL.
export const teachers = pgTable(
  "teachers",
  {
    id: varchar("id")
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    // Display name, e.g. "John Smith". Uniqueness is case-insensitive and
    // enforced by teachers_name_lower_idx below.
    name: text("name").notNull(),
    email: text("email"),
    phone: text("phone"),
    // Employment details, all optional. Stored as plain calendar dates
    // (`YYYY-MM-DD`) so they round-trip exactly as picked in the form.
    joiningDate: date("joining_date"),
    // Whole years of teaching experience (0–100); NULL when not recorded.
    experience: integer("experience"),
    contractExpiryDate: date("contract_expiry_date"),
    // UploadThing URL of the profile photo; NULL shows an initials fallback.
    avatar: text("avatar"),
    specialization: text("specialization"),
    notes: text("notes"),
    // Inactive teachers are hidden from new class assignments but keep their
    // existing classes and history.
    isActive: boolean("is_active").notNull().default(true),
    createdAt: timestamp("created_at")
      .notNull()
      .default(sql`now()`),
    updatedAt: timestamp("updated_at")
      .notNull()
      .default(sql`now()`),
  },
  (table) => ({
    nameLowerIdx: uniqueIndex("teachers_name_lower_idx").on(
      sql`lower(${table.name})`
    ),
    // NULLs are distinct in Postgres, so teachers without an email are fine.
    emailLowerIdx: uniqueIndex("teachers_email_lower_idx").on(
      sql`lower(${table.email})`
    ),
  })
);

// Relationships: Many-to-many with students via studentClasses, one-to-many with
// attendance; many-to-one with programs (nullable so legacy classes stay valid
// and deleting a program never deletes classes or attendance data);
// many-to-one with teachers (required, and a teacher who still teaches classes
// cannot be deleted, so class history always keeps a resolvable owner).
export const classes = pgTable(
  "classes",
  {
    id: varchar("id")
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    name: text("name").notNull(),
    // The only place the teacher is stored. Reads that need a display name
    // join `teachers` instead of keeping a denormalized snapshot (the API
    // still exposes it as `teacher`, see ClassWithTeacher).
    teacherId: varchar("teacher_id")
      .notNull()
      .references(() => teachers.id, { onDelete: "restrict" }),
    // Class start time — canonical `h:mm A` text format (e.g. "4:30 PM").
    time: text("time").notNull(),
    // Optional class end time, same text format as `time` (e.g. "6:00 PM").
    endTime: text("end_time"),
    startDate: date("start_date").notNull(),
    endDate: date("end_date"),
    description: text("description"),
    fee: decimal("fee", { precision: 10, scale: 2 }).notNull().default("0"),
    programId: varchar("program_id").references(() => programs.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at")
      .notNull()
      .default(sql`now()`),
  },
  (table) => ({
    // Postgres does not auto-index FK columns; filtering by program or
    // teacher, the program's ON DELETE SET NULL scan and the teacher join
    // all need these.
    programIdIdx: index("classes_program_id_idx").on(table.programId),
    teacherIdIdx: index("classes_teacher_id_idx").on(table.teacherId),
  })
);

// Relationships: Many-to-many with classes via studentClasses, one-to-many with attendance
export const students = pgTable("students", {
  id: varchar("id")
    .primaryKey()
    .default(sql`gen_random_uuid()`),
  studentId: text("student_id").unique(),
  name: text("name").notNull(),
  fatherName: text("father_name").notNull(),
  phone: text("phone"),
  gender: text("gender").notNull(),
  email: text("email"),
  avatar: text("avatar"),
});

// Relationships: Junction table for many-to-many between students and classes
export const studentClasses = pgTable(
  "student_classes",
  {
    id: varchar("id")
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    studentId: varchar("student_id")
      .notNull()
      .references(() => students.id, { onDelete: "cascade" }),
    classId: varchar("class_id")
      .notNull()
      .references(() => classes.id, { onDelete: "cascade" }),
    enrolledAt: timestamp("enrolled_at")
      .notNull()
      .default(sql`now()`),
  },
  (table) => ({
    uniqueStudentClass: unique("unique_student_class").on(
      table.studentId,
      table.classId
    ),
  })
);

// Relationships: Many-to-one with students, many-to-one with classes
export const attendance = pgTable(
  "attendance",
  {
    id: varchar("id")
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    studentId: varchar("student_id")
      .notNull()
      .references(() => students.id, {
        onDelete: "cascade",
        onUpdate: "cascade",
      }),
    classId: varchar("class_id")
      .notNull()
      .references(() => classes.id, {
        onDelete: "cascade",
        onUpdate: "cascade",
      }),
    date: date("date").notNull(),
    status: text("status").notNull(),
    recordedAt: timestamp("recorded_at")
      .notNull()
      .default(sql`now()`),
  },
  (table) => ({
    uniqueAttendance: unique("unique_attendance_class_student_date").on(
      table.classId,
      table.studentId,
      table.date
    ),
  })
);

// Relationships: Many-to-one with students, many-to-one with classes
export const fees = pgTable(
  "fees",
  {
    id: varchar("id")
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    studentId: varchar("student_id")
      .notNull()
      .references(() => students.id, {
        onDelete: "cascade",
        onUpdate: "cascade",
      }),
    classId: varchar("class_id")
      .notNull()
      .references(() => classes.id, {
        onDelete: "cascade",
        onUpdate: "cascade",
      }),
    feeToBePaid: decimal("fee_to_be_paid", {
      precision: 10,
      scale: 2,
    }).notNull(),
    feePaid: decimal("fee_paid", { precision: 10, scale: 2 }),
    discount: decimal("discount", { precision: 10, scale: 2 })
      .notNull()
      .default("0"),
    feeUnpaid: decimal("fee_unpaid", { precision: 10, scale: 2 }),
    paymentDate: date("payment_date"),
    createdAt: timestamp("created_at")
      .notNull()
      .default(sql`now()`),
  },
  (table) => ({
    uniqueStudentClassFee: unique("unique_student_class_fee").on(
      table.studentId,
      table.classId
    ),
  })
);

// Relationships: Many-to-one with fees and users (receivedBy). One receipt per
// payment event; receipt numbers are immutable and reprints reproduce original data.
export const receipts = pgTable(
  "receipts",
  {
    id: varchar("id")
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    feeId: varchar("fee_id")
      .notNull()
      .references(() => fees.id, { onDelete: "cascade" }),
    receiptNumber: varchar("receipt_number").notNull().unique(),
    amountPaid: decimal("amount_paid", { precision: 10, scale: 2 }).notNull(),
    paymentMethod: varchar("payment_method").notNull().default("cash"),
    receivedBy: varchar("received_by")
      .notNull()
      .references(() => users.id),
    notes: text("notes"),
    isRefund: boolean("is_refund").notNull().default(false),
    originalReceiptId: varchar("original_receipt_id"),
    printedAt: timestamp("printed_at"),
    printCount: integer("print_count").notNull().default(0),
    createdAt: timestamp("created_at")
      .notNull()
      .default(sql`now()`),
  },
  (table) => ({
    feeIdIdx: index("receipts_fee_id_idx").on(table.feeId),
    receiptNumberIdx: index("receipts_receipt_number_idx").on(table.receiptNumber),
    createdAtIdx: index("receipts_created_at_idx").on(table.createdAt),
    originalReceiptFk: foreignKey({
      columns: [table.originalReceiptId],
      foreignColumns: [table.id],
      name: "receipts_original_receipt_id_receipts_id_fk",
    }),
  })
);

// Relationships: One-to-many with reportAttendance, generatedBy references users.id
export const reports = pgTable("reports", {
  id: varchar("id")
    .primaryKey()
    .default(sql`gen_random_uuid()`),
  title: text("title").notNull(),
  description: text("description"),
  type: text("type").notNull(), // 'daily', 'weekly', 'monthly', 'custom'
  startDate: date("start_date").notNull(),
  endDate: date("end_date").notNull(),
  generatedBy: varchar("generated_by").notNull(), // User ID who generated the report
  createdAt: timestamp("created_at")
    .notNull()
    .default(sql`now()`),
  updatedAt: timestamp("updated_at")
    .notNull()
    .default(sql`now()`),
});

// Relationships: Junction table for many-to-many between reports and attendance
export const reportAttendance = pgTable("report_attendance", {
  id: varchar("id")
    .primaryKey()
    .default(sql`gen_random_uuid()`),
  reportId: varchar("report_id")
    .notNull()
    .references(() => reports.id, { onDelete: "cascade" }),
  attendanceId: varchar("attendance_id")
    .notNull()
    .references(() => attendance.id, { onDelete: "cascade" }),
  notes: text("notes"),
});

// Relationships: One-to-many with userPreferences, referenced by reports.generatedBy, notifications.userId.
// teacherId links a staff account to its teachers record (admins have none)
// so relationships like "teacher of this class" can be authorized server-side.
export const users = pgTable(
  "users",
  {
    id: varchar("id")
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    name: text("name").notNull(),
    email: text("email").notNull().unique(),
    password: text("password").notNull(),
    avatar: text("avatar"),
    role: text("role").notNull(), // 'admin', 'teacher'
    // Nullable — one user account per teacher record (unique index below);
    // Postgres treats NULLs as distinct, so admin accounts coexist fine.
    teacherId: varchar("teacher_id").references(() => teachers.id, {
      onDelete: "set null",
    }),
    isApproved: boolean("is_approved").notNull().default(false),
    createdAt: timestamp("created_at")
      .notNull()
      .default(sql`now()`),
  },
  (table) => ({
    teacherIdIdx: uniqueIndex("users_teacher_id_unique_idx").on(table.teacherId),
  })
);

// Relationships: Many-to-one with users (userId), entityId references various entities
export const notifications = pgTable("notifications", {
  id: varchar("id")
    .primaryKey()
    .default(sql`gen_random_uuid()`),
  title: text("title").notNull(),
  message: text("message").notNull(),
  type: text("type").notNull(), // 'success', 'error', 'warning', 'info', 'class', 'student', 'attendance', 'fee'
  entityType: text("entity_type"), // 'class', 'student', 'attendance'
  entityId: varchar("entity_id"),
  actorName: text("actor_name"),
  action: text("action"),
  isRead: boolean("is_read").default(false),
  createdAt: timestamp("created_at")
    .notNull()
    .default(sql`now()`),
  userId: varchar("user_id"), // For future multi-user support
});

// Relationships: References users.email (not foreign key)
export const passwordResetCodes = pgTable("password_reset_codes", {
  id: varchar("id")
    .primaryKey()
    .default(sql`gen_random_uuid()`),
  email: text("email").notNull(),
  code: text("code").notNull(), // 6-digit numeric code
  expiresAt: timestamp("expires_at").notNull(),
  isUsed: boolean("is_used").notNull().default(false),
  createdAt: timestamp("created_at")
    .notNull()
    .default(sql`now()`),
});

// Relationships: Many-to-one with users
export const userPreferences = pgTable("user_preferences", {
  id: varchar("id")
    .primaryKey()
    .default(sql`gen_random_uuid()`),
  userId: varchar("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  pushNotifications: boolean("push_notifications").notNull().default(true),
  emailUpdates: boolean("email_updates").notNull().default(false),
  createdAt: timestamp("created_at")
    .notNull()
    .default(sql`now()`),
  updatedAt: timestamp("updated_at")
    .notNull()
    .default(sql`now()`),
});

// ── Expense management ─────────────────────────────────────────────────────
// Expenses are a separate money-out ledger (they are never mixed into the
// fees/receipts income flow); they are only aggregated together with income
// at read time (financial summary). Categories are configurable, NOT
// hardcoded: the tables are seeded with defaults by the migration, and the
// UI always reads them from the API.

// Relationships: One-to-many with expenses (a category is referenced by many
// expenses). Deletion is guarded at the API level — a category that has
// expenses can only be deactivated; the FK falls back to RESTRICT so the
// database refuses a delete that would orphan financial records.
export const expenseCategories = pgTable(
  "expense_categories",
  {
    id: varchar("id")
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    // Display name, e.g. "Staff Salaries". Uniqueness is case-insensitive and
    // enforced by expense_categories_name_lower_idx below.
    name: text("name").notNull(),
    description: text("description"),
    // Inactive categories stay selectable in filters/history but are hidden
    // from the create-expense form (mirrors teachers.isActive semantics).
    isActive: boolean("is_active").notNull().default(true),
    createdAt: timestamp("created_at")
      .notNull()
      .default(sql`now()`),
    updatedAt: timestamp("updated_at")
      .notNull()
      .default(sql`now()`),
  },
  (table) => ({
    nameLowerIdx: uniqueIndex("expense_categories_name_lower_idx").on(
      sql`lower(${table.name})`
    ),
  })
);

// Relationships: Many-to-one with expenseCategories and users (recordedBy,
// cancelledBy). Expenses are never hard-deleted: wrong entries are CANCELLED
// (status change) so financial history is preserved; the RESTRICT foreign
// keys from expense_audits/expense_attachments back into this table make any
// manual hard delete fail loudly instead of silently destroying history.
export const expenses = pgTable(
  "expenses",
  {
    id: varchar("id")
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    title: text("title").notNull(),
    // numeric(10,2) — exact decimal, returned as a string, matching
    // classes.fee / fees / receipts. Never use floats for money.
    amount: decimal("amount", { precision: 10, scale: 2 }).notNull(),
    categoryId: varchar("category_id")
      .notNull()
      .references(() => expenseCategories.id, { onDelete: "restrict" }),
    // Canonical `YYYY-MM-DD` calendar date (lib/dates.ts), like
    // fees.paymentDate, so values round-trip exactly as picked.
    paymentDate: date("payment_date").notNull(),
    // Validated against PAYMENT_METHODS (shared with receipts).
    paymentMethod: varchar("payment_method").notNull().default("cash"),
    // Optional payee/vendor name — plain text is enough; no vendor table.
    recipient: text("recipient"),
    notes: text("notes"),
    // 'recorded' | 'cancelled'. Cancelled rows are excluded from all
    // financial totals but remain visible in the list/detail/audit.
    status: varchar("status").notNull().default("recorded"),
    // Always set server-side from the session user — never from the request
    // body (mirrors receipts.receivedBy).
    recordedBy: varchar("recorded_by")
      .notNull()
      .references(() => users.id),
    cancelledBy: varchar("cancelled_by").references(() => users.id),
    cancelledAt: timestamp("cancelled_at"),
    cancelReason: text("cancel_reason"),
    createdAt: timestamp("created_at")
      .notNull()
      .default(sql`now()`),
    updatedAt: timestamp("updated_at")
      .notNull()
      .default(sql`now()`),
  },
  (table) => ({
    // Postgres does not auto-index FK columns; category joins/filters, date
    // range reports and status filters all need these.
    categoryIdIdx: index("expenses_category_id_idx").on(table.categoryId),
    paymentDateIdx: index("expenses_payment_date_idx").on(table.paymentDate),
    statusIdx: index("expenses_status_idx").on(table.status),
    recordedByIdx: index("expenses_recorded_by_idx").on(table.recordedBy),
    createdAtIdx: index("expenses_created_at_idx").on(table.createdAt),
  })
);

// Relationships: Many-to-one with expenses and users (changedBy). Append-only
// audit trail — the per-change attribution mechanism for expenses. Rows are
// written in the same transaction as the mutation they describe.
export const expenseAudits = pgTable(
  "expense_audits",
  {
    id: varchar("id")
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    // RESTRICT (not cascade): an expense row must never disappear while its
    // audit history still exists.
    expenseId: varchar("expense_id")
      .notNull()
      .references(() => expenses.id, { onDelete: "restrict" }),
    // 'created' | 'updated' | 'cancelled'
    action: varchar("action").notNull(),
    changedBy: varchar("changed_by")
      .notNull()
      .references(() => users.id),
    changedAt: timestamp("changed_at")
      .notNull()
      .default(sql`now()`),
    // Field-level snapshots built by buildAuditDiff() (lib/finance.ts):
    // before = previous values of the changed fields (null for 'created'),
    // after = new values. JSON-serializable, kept small and diffable.
    before: jsonb("before"),
    after: jsonb("after"),
    note: text("note"),
  },
  (table) => ({
    expenseIdIdx: index("expense_audits_expense_id_idx").on(table.expenseId),
    changedAtIdx: index("expense_audits_changed_at_idx").on(table.changedAt),
  })
);

// Relationships: Many-to-one with expenses and users (uploadedBy). Receipt
// photos / supporting documents uploaded to UploadThing; URLs are stored the
// same way as avatars (plain text) and validated to point at utfs.io.
export const expenseAttachments = pgTable(
  "expense_attachments",
  {
    id: varchar("id")
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    // RESTRICT (not cascade): attachments must never vanish with the expense.
    expenseId: varchar("expense_id")
      .notNull()
      .references(() => expenses.id, { onDelete: "restrict" }),
    url: text("url").notNull(),
    name: text("name").notNull(),
    size: integer("size"),
    uploadedBy: varchar("uploaded_by")
      .notNull()
      .references(() => users.id),
    createdAt: timestamp("created_at")
      .notNull()
      .default(sql`now()`),
  },
  (table) => ({
    expenseIdIdx: index("expense_attachments_expense_id_idx").on(
      table.expenseId
    ),
  })
);

// ── Examination management ──────────────────────────────────────────────────
// Mirrors the expense module's design rules: configurable reference tables
// with isActive soft-retirement, an append-only audit table with a RESTRICT
// FK, status columns instead of deletions for anything with history, and
// server-set user columns (createdBy/publishedBy) that can never be spoofed
// through a request body. See plan/exam-management-plan.md §4.

// Relationships: One-to-many with exams (a type is referenced by many exams).
// Deletion is guarded at the API level — a type that has exams can only be
// deactivated; the RESTRICT FK makes a delete that would orphan exams fail
// loudly. Seeded with defaults by the migration; the UI reads them from the API.
export const examTypes = pgTable(
  "exam_types",
  {
    id: varchar("id")
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    // Display name, e.g. "Midterm". Uniqueness is case-insensitive and
    // enforced by exam_types_name_lower_idx below.
    name: text("name").notNull(),
    description: text("description"),
    // Inactive types stay selectable in filters/history but are hidden from
    // the create-exam form (mirrors teachers.isActive semantics).
    isActive: boolean("is_active").notNull().default(true),
    createdAt: timestamp("created_at")
      .notNull()
      .default(sql`now()`),
    updatedAt: timestamp("updated_at")
      .notNull()
      .default(sql`now()`),
  },
  (table) => ({
    nameLowerIdx: uniqueIndex("exam_types_name_lower_idx").on(
      sql`lower(${table.name})`
    ),
  })
);

// Relationships: One-to-many with exam_sessions (a room hosts many sessions
// over time). Deletion is guarded at the API level while sessions exist
// (deactivate instead); the FK falls back to SET NULL so past sessions keep
// a resolvable NULL rather than vanishing.
export const examRooms = pgTable(
  "exam_rooms",
  {
    id: varchar("id")
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    // Display name, e.g. "Room 101". Uniqueness is case-insensitive and
    // enforced by exam_rooms_name_lower_idx below.
    name: text("name").notNull(),
    // Seating capacity — the scheduling engine refuses to place more
    // participants than this into the room (hard constraint).
    capacity: integer("capacity").notNull(),
    location: text("location"),
    notes: text("notes"),
    isActive: boolean("is_active").notNull().default(true),
    createdAt: timestamp("created_at")
      .notNull()
      .default(sql`now()`),
    updatedAt: timestamp("updated_at")
      .notNull()
      .default(sql`now()`),
  },
  (table) => ({
    nameLowerIdx: uniqueIndex("exam_rooms_name_lower_idx").on(
      sql`lower(${table.name})`
    ),
  })
);

// Relationships: One-to-many with examSessions/examParticipants/examResults
// (CASCADE — sessions and rosters belong to the exam); one-to-many with
// examAudits (RESTRICT — audit history must survive); many-to-one with
// examTypes (RESTRICT), programs (SET NULL — scoping only, like classes),
// and users (createdBy/resultsPublishedBy, always set server-side).
// gradeBands is an optional array of { label, minPercent } sorted by
// minPercent; NULL means no grade column is computed anywhere.
export const exams = pgTable(
  "exams",
  {
    id: varchar("id")
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    // "English Level 1 Final Examination"
    title: text("title").notNull(),
    examTypeId: varchar("exam_type_id")
      .notNull()
      .references(() => examTypes.id, { onDelete: "restrict" }),
    programId: varchar("program_id").references(() => programs.id, {
      onDelete: "set null",
    }),
    // Free-text academic label (e.g. "Fall 2026") — Attendly has no term
    // entity and none is introduced (plan §3.1).
    term: text("term"),
    description: text("description"),
    // Scheduling window = the default generation range for the timetable.
    // Canonical YYYY-MM-DD text (lib/dates.ts), like all dates in the app.
    startDate: date("start_date").notNull(),
    endDate: date("end_date").notNull(),
    // Default per-session maximum; a session may override it (maxMarks).
    totalMarks: integer("total_marks").notNull().default(100),
    passingMarks: integer("passing_marks").notNull(),
    // Optional grade bands; NULL = pass/fail only.
    gradeBands: jsonb("grade_bands"),
    // Generator preferences persisted so regeneration reproduces intent
    // (breaks, daily limits, resource selection). Schema in
    // insertExamSchema; interpreted by lib/exams in later phases.
    schedulingPrefs: jsonb("scheduling_prefs"),
    // draft | scheduled | ongoing | completed | cancelled
    status: varchar("status").notNull().default("draft"),
    cancelReason: text("cancel_reason"),
    // Set once by the results-publication transaction; never reset.
    resultsPublishedAt: timestamp("results_published_at"),
    resultsPublishedBy: varchar("results_published_by").references(
      () => users.id
    ),
    // Always set server-side from the session user — never from the body.
    createdBy: varchar("created_by")
      .notNull()
      .references(() => users.id),
    createdAt: timestamp("created_at")
      .notNull()
      .default(sql`now()`),
    updatedAt: timestamp("updated_at")
      .notNull()
      .default(sql`now()`),
  },
  (table) => ({
    examTypeIdIdx: index("exams_exam_type_id_idx").on(table.examTypeId),
    programIdIdx: index("exams_program_id_idx").on(table.programId),
    statusIdx: index("exams_status_idx").on(table.status),
    startDateIdx: index("exams_start_date_idx").on(table.startDate),
    createdByIdx: index("exams_created_by_idx").on(table.createdBy),
  })
);

// Relationships: Many-to-one with exams (CASCADE), exam_rooms and teachers
// (SET NULL so past sessions keep a NULL room/invigilator rather than
// vanishing); one-to-many with examMarks (CASCADE). date/times are NULL
// while the session is unscheduled; times use the canonical `h:mm A` text
// format (lib/time.ts) and dates the canonical YYYY-MM-DD (lib/dates.ts).
export const examSessions = pgTable(
  "exam_sessions",
  {
    id: varchar("id")
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    examId: varchar("exam_id")
      .notNull()
      .references(() => exams.id, { onDelete: "cascade" }),
    // The paper/subject, e.g. "Grammar", "Listening" — the schedulable unit.
    title: text("title").notNull(),
    // Display order within the exam.
    sequence: integer("sequence").notNull().default(1),
    date: date("date"),
    startTime: text("start_time"),
    endTime: text("end_time"),
    durationMinutes: integer("duration_minutes").notNull().default(60),
    roomId: varchar("room_id").references(() => examRooms.id, {
      onDelete: "set null",
    }),
    // One primary invigilator in v1; a junction table is the later extension
    // point (plan §3.1). Conflict detection treats this as an exclusive
    // assignment for the whole session interval.
    invigilatorId: varchar("invigilator_id").references(() => teachers.id, {
      onDelete: "set null",
    }),
    // NULL → inherit exam.totalMarks.
    maxMarks: integer("max_marks"),
    // unscheduled | scheduled | completed | cancelled
    status: varchar("status").notNull().default("unscheduled"),
    notes: text("notes"),
    createdAt: timestamp("created_at")
      .notNull()
      .default(sql`now()`),
    updatedAt: timestamp("updated_at")
      .notNull()
      .default(sql`now()`),
  },
  (table) => ({
    examIdIdx: index("exam_sessions_exam_id_idx").on(table.examId),
    dateIdx: index("exam_sessions_date_idx").on(table.date),
    roomIdIdx: index("exam_sessions_room_id_idx").on(table.roomId),
    invigilatorIdIdx: index("exam_sessions_invigilator_id_idx").on(
      table.invigilatorId
    ),
    // Session titles are unique per exam, case-insensitively.
    examTitleLowerIdx: uniqueIndex("exam_sessions_exam_title_lower_idx").on(
      table.examId,
      sql`lower(${table.title})`
    ),
  })
);

// Relationships: Many-to-one with exams and students (both CASCADE — a
// roster belongs to its exam). Materialized from student_classes by the
// participant-sync endpoint; individual exclusions/exemptions mutate status
// only, so re-syncs never resurrect them. unique(examId, studentId) makes
// multi-class students dedupe naturally.
export const examParticipants = pgTable(
  "exam_participants",
  {
    id: varchar("id")
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    examId: varchar("exam_id")
      .notNull()
      .references(() => exams.id, { onDelete: "cascade" }),
    studentId: varchar("student_id")
      .notNull()
      .references(() => students.id, { onDelete: "cascade" }),
    // included | excluded | exempt
    status: varchar("status").notNull().default("included"),
    // auto (derived from enrollment) | manual (individually added).
    // Excluded auto rows keep source='auto' — re-sync adds missing rows only.
    source: varchar("source").notNull().default("auto"),
    // Required for exclusions/exemptions at the API level.
    note: text("note"),
    createdAt: timestamp("created_at")
      .notNull()
      .default(sql`now()`),
  },
  (table) => ({
    uniqueExamParticipant: unique("unique_exam_participant").on(
      table.examId,
      table.studentId
    ),
    examIdIdx: index("exam_participants_exam_id_idx").on(table.examId),
    studentIdIdx: index("exam_participants_student_id_idx").on(table.studentId),
  })
);

// Relationships: Many-to-one with examSessions and students (both CASCADE),
// users (enteredBy/updatedBy, server-set). Rows may exist with marks=NULL
// (roster pre-materialization for the marks grid); absent/exempt rows keep
// marks NULL by convention. unique(sessionId, studentId) enables the
// marks-grid bulk upsert.
export const examMarks = pgTable(
  "exam_marks",
  {
    id: varchar("id")
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    sessionId: varchar("session_id")
      .notNull()
      .references(() => examSessions.id, { onDelete: "cascade" }),
    studentId: varchar("student_id")
      .notNull()
      .references(() => students.id, { onDelete: "cascade" }),
    // numeric(6,2) exact decimal, returned as a string (house money/number
    // rule — never floats). NULL until entered; forced NULL when absent.
    marks: decimal("marks", { precision: 6, scale: 2 }),
    // present | absent | exempt (mirrors attendance's text statuses)
    status: varchar("status").notNull().default("present"),
    enteredBy: varchar("entered_by").references(() => users.id),
    enteredAt: timestamp("entered_at"),
    updatedBy: varchar("updated_by").references(() => users.id),
    updatedAt: timestamp("updated_at"),
    comment: text("comment"),
  },
  (table) => ({
    uniqueExamMark: unique("unique_exam_mark").on(
      table.sessionId,
      table.studentId
    ),
    sessionIdIdx: index("exam_marks_session_id_idx").on(table.sessionId),
    studentIdIdx: index("exam_marks_student_id_idx").on(table.studentId),
  })
);

// Relationships: Many-to-one with exams and students (both CASCADE), users
// (publishedBy). Immutable publication snapshot written by the results-
// publication transaction only; corrections update marks + this row and
// leave the original values in exam_audits. These are also the rows the
// future Expo student app reads (plan §14.1).
export const examResults = pgTable(
  "exam_results",
  {
    id: varchar("id")
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    examId: varchar("exam_id")
      .notNull()
      .references(() => exams.id, { onDelete: "cascade" }),
    studentId: varchar("student_id")
      .notNull()
      .references(() => students.id, { onDelete: "cascade" }),
    // Sum of session marks; absent/exempt sessions are excluded.
    obtained: decimal("obtained", { precision: 7, scale: 2 }).notNull(),
    percent: decimal("percent", { precision: 5, scale: 2 }).notNull(),
    // From exam.gradeBands; NULL when bands are undefined.
    grade: text("grade"),
    passed: boolean("passed").notNull(),
    totalSessions: integer("total_sessions").notNull(),
    // Drives the "result withheld" display when every session was missed.
    absentSessions: integer("absent_sessions").notNull(),
    publishedAt: timestamp("published_at").notNull(),
    publishedBy: varchar("published_by")
      .notNull()
      .references(() => users.id),
    createdAt: timestamp("created_at")
      .notNull()
      .default(sql`now()`),
  },
  (table) => ({
    uniqueExamResult: unique("unique_exam_result").on(
      table.examId,
      table.studentId
    ),
    examIdIdx: index("exam_results_exam_id_idx").on(table.examId),
    studentIdIdx: index("exam_results_student_id_idx").on(table.studentId),
  })
);

// Relationships: Many-to-one with exams (RESTRICT — never lose audit
// history) and users (changedBy). Append-only; rows are written in the same
// transaction as the mutation they describe (expense_audits pattern).
// sessionId is denormalized for filtering but deliberately carries no FK —
// it must survive even if the referenced session row is later deleted.
export const examAudits = pgTable(
  "exam_audits",
  {
    id: varchar("id")
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    examId: varchar("exam_id")
      .notNull()
      .references(() => exams.id, { onDelete: "restrict" }),
    sessionId: varchar("session_id"),
    // 'created' | 'updated' | 'cancelled' | 'scheduled' | 'rescheduled' |
    // 'published_timetable' | 'regenerated' | 'marks_entered' |
    // 'results_published' | 'result_corrected'
    action: varchar("action").notNull(),
    changedBy: varchar("changed_by")
      .notNull()
      .references(() => users.id),
    changedAt: timestamp("changed_at")
      .notNull()
      .default(sql`now()`),
    // Field-level snapshots built by buildAuditDiff() (lib/finance.ts).
    before: jsonb("before"),
    after: jsonb("after"),
    // Required for cancellations and post-publication corrections.
    note: text("note"),
  },
  (table) => ({
    examIdIdx: index("exam_audits_exam_id_idx").on(table.examId),
    changedAtIdx: index("exam_audits_changed_at_idx").on(table.changedAt),
  })
);

export const insertProgramSchema = createInsertSchema(programs, {
  name: (schema) =>
    schema
      .trim()
      .min(2, "Program name must be at least 2 characters")
      .max(100, "Program name must be 100 characters or fewer"),
  description: (schema) =>
    schema.trim().max(500, "Description must be 500 characters or fewer").optional().nullable(),
}).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});

export const insertTeacherSchema = createInsertSchema(teachers, {
  name: (schema) =>
    schema
      .trim()
      .min(2, "Teacher name must be at least 2 characters")
      .max(100, "Teacher name must be 100 characters or fewer"),
  // Empty input is allowed here and normalized to NULL by the API so the
  // case-insensitive unique email index only guards real addresses.
  email: (schema) =>
    schema
      .trim()
      .max(255, "Email must be 255 characters or fewer")
      .refine(
        (value) => value === "" || z.string().email().safeParse(value).success,
        { message: "Enter a valid email address" }
      ),
  phone: (schema) =>
    schema.trim().max(30, "Phone number must be 30 characters or fewer"),
  specialization: (schema) =>
    schema.trim().max(100, "Specialization must be 100 characters or fewer"),
  notes: (schema) =>
    schema.trim().max(500, "Notes must be 500 characters or fewer"),
  // Nullable date columns arrive as plain `YYYY-MM-DD` strings (or null when
  // left empty); the API normalizes "" to null before parsing.
  joiningDate: (schema) =>
    schema
      .refine((value) => !value || isIsoDate(value), "Enter a valid date")
      .refine(
        (value) => !value || value <= todayIsoDate(),
        "Joining date cannot be in the future"
      ),
  experience: (schema) =>
    schema
      .refine(
        (value) => value === null || Number.isInteger(value),
        "Experience must be a whole number of years"
      )
      .refine(
        (value) => value === null || (value >= 0 && value <= 100),
        "Experience must be between 0 and 100 years"
      ),
  contractExpiryDate: (schema) =>
    schema.refine(
      (value) => !value || isIsoDate(value),
      "Enter a valid date"
    ),
}).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});

/**
 * Cross-field check for the employment dates: the contract must not expire
 * before the teacher joined. Kept out of `insertTeacherSchema` so the schema
 * stays a plain ZodObject (the PATCH route calls `.partial()` on it); the API
 * routes and the teachers form both call this helper and surface the message
 * as a field-level error on `contractExpiryDate`.
 *
 * Returns an error message, or `null` when the values are consistent.
 */
export function teacherContractIssue(
  joiningDate: string | null | undefined,
  contractExpiryDate: string | null | undefined
): string | null {
  if (!joiningDate || !contractExpiryDate) return null;
  if (contractExpiryDate < joiningDate) {
    return "Contract expiry date cannot be before the joining date";
  }
  return null;
}

/**
 * Normalizes the raw request body before schema validation: `""` from the
 * form becomes NULL for the nullable date columns, and a numeric experience
 * string ("5") becomes a real number so the integer validation applies.
 */
export function normalizeTeacherBody(body: Record<string, unknown>) {
  const data = { ...body };
  for (const key of ["joiningDate", "contractExpiryDate"] as const) {
    if (data[key] === "") data[key] = null;
  }
  if (data.experience === "") data.experience = null;
  else if (typeof data.experience === "string" && data.experience.trim()) {
    const parsed = Number(data.experience);
    if (Number.isFinite(parsed)) data.experience = parsed;
  }
  return data;
}

export const insertClassSchema = createInsertSchema(classes, {
  // Class names are free text (e.g. "English Level 1", "Networking"); the
  // academic series list is only offered as suggestions in the UI.
  name: (schema) =>
    schema
      .trim()
      .min(1, "Class name is required")
      .max(100, "Class name must be 100 characters or fewer"),
  teacherId: (schema) =>
    schema.min(1, "Teacher is required").uuid("Invalid teacher ID"),
  time: (schema) => schema.min(1, "Time is required"),
  endTime: (schema) => schema.nullable().optional(),
  startDate: (schema) => schema.min(1, "Start date is required"),
  fee: (schema) => schema.min(0, "Fee must be non-negative"),
  programId: (schema) => schema.nullable().optional(),
})
  .omit({
    id: true,
  })
  .superRefine((data, ctx) => {
    // Times are plain `h:mm A` text — validate the format and make sure the
    // end time is actually later than the start time (server- and client-side).
    const start = parseTime(data.time);

    if (data.time && !start) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["time"],
        message: "Enter a valid time (e.g., 4:30 PM)",
      });
    }

    if (!data.endTime) return; // end time is optional

    const end = parseTime(data.endTime);
    if (!end) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["endTime"],
        message: "Enter a valid time (e.g., 6:00 PM)",
      });
      return;
    }

    if (start && timeToMinutes(end) <= timeToMinutes(start)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["endTime"],
        message: "End time must be later than start time",
      });
    }
  });

export const insertStudentSchema = createInsertSchema(students, {
  name: (schema) => schema.min(1, "Name is required"),
  fatherName: (schema) => schema.min(1, "Father's name is required"),
  gender: (schema) => schema.min(1, "Gender is required"),
  studentId: (schema) => schema.optional(),
}).omit({
  id: true,
});

export const insertStudentClassSchema = createInsertSchema(studentClasses).omit(
  {
    id: true,
    enrolledAt: true,
  }
);

export const insertAttendanceSchema = createInsertSchema(attendance).omit({
  id: true,
  recordedAt: true,
});

export const insertReportSchema = createInsertSchema(reports).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});

export const insertReportAttendanceSchema = createInsertSchema(
  reportAttendance
).omit({
  id: true,
});

export const insertUserSchema = createInsertSchema(users, {
  isApproved: (schema) => schema.optional().default(false),
}).omit({
  id: true,
  createdAt: true,
});

export const insertNotificationSchema = createInsertSchema(notifications).omit({
  id: true,
  createdAt: true,
});

export const insertPasswordResetCodeSchema = createInsertSchema(
  passwordResetCodes
).omit({
  id: true,
  createdAt: true,
});

export const insertUserPreferencesSchema = createInsertSchema(
  userPreferences
).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});

export const insertReceiptSchema = createInsertSchema(receipts, {
  amountPaid: (schema) =>
    schema.refine((val) => parseFloat(val) > 0, {
      message: "Amount paid must be greater than 0",
    }),
  // Shared list with expenses (lib/schema.ts PAYMENT_METHODS) so receipts and
  // expenses always accept the same set of methods. Additive: the historical
  // cash/card/online/other values remain valid; bank_transfer is new.
  paymentMethod: (schema) =>
    schema
      .optional()
      .refine(
        (val) =>
          val === undefined || PAYMENT_METHODS.includes(val as PaymentMethod),
        { message: "Invalid payment method" }
      ),
}).omit({
  id: true,
  receiptNumber: true,
  printedAt: true,
  printCount: true,
  createdAt: true,
});

export const insertFeeSchema = createInsertSchema(fees, {
  studentId: (schema) =>
    schema.min(1, "Student selection is required").uuid("Invalid student ID"),
  classId: (schema) =>
    schema.min(1, "Class selection is required").uuid("Invalid class ID"),
  feeToBePaid: (schema) =>
    schema
      .min(0.01, "Fee amount must be greater than 0")
      .max(99999999.99, "Fee amount is too large"),
  feePaid: (schema) =>
    schema
      .optional()
      .refine(
        (val) => val === undefined || val === "" || parseFloat(val) >= 0,
        {
          message: "Amount paid must be non-negative",
        }
      )
      .refine(
        (val) =>
          val === undefined || val === "" || parseFloat(val) <= 99999999.99,
        {
          message: "Amount paid is too large",
        }
      ),
  discount: (schema) =>
    schema
      .optional()
      .refine(
        (val) => val === undefined || val === "" || parseFloat(val) >= 0,
        {
          message: "Discount must be non-negative",
        }
      )
      .refine(
        (val) =>
          val === undefined || val === "" || parseFloat(val) <= 99999999.99,
        {
          message: "Discount is too large",
        }
      ),
  feeUnpaid: (schema) =>
    schema
      .optional()
      .refine(
        (val) => val === undefined || val === "" || parseFloat(val) >= 0,
        {
          message: "Unpaid amount must be non-negative",
        }
      )
      .refine(
        (val) =>
          val === undefined || val === "" || parseFloat(val) <= 99999999.99,
        {
          message: "Unpaid amount is too large",
        }
      ),
  paymentDate: (schema) =>
    schema.min(1, "Payment date is required").refine(
      (val) => {
        const paymentDate = new Date(val);
        const today = new Date();
        today.setHours(23, 59, 59, 999); // End of today
        return paymentDate <= today;
      },
      {
        message: "Payment date cannot be in the future",
      }
    ),
})
  .omit({
    id: true,
    createdAt: true,
  })
  .superRefine((data, ctx) => {
    const total = parseFloat(data.feeToBePaid || "0");
    const paid =
      data.feePaid != null && data.feePaid !== ""
        ? parseFloat(data.feePaid)
        : 0;
    const discount =
      data.discount != null && data.discount !== ""
        ? parseFloat(data.discount)
        : 0;

    if (discount > total) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Discount cannot exceed the fee amount",
        path: ["discount"],
      });
    }

    if (paid > total - discount) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Amount paid cannot exceed the payable amount",
        path: ["feePaid"],
      });
    }
  });

export const updateFeeSchema = createInsertSchema(fees, {
  feeToBePaid: (schema) =>
    schema
      .optional()
      .refine(
        (val) => val === undefined || val === "" || parseFloat(val) > 0,
        {
          message: "Fee amount must be greater than 0",
        }
      )
      .refine(
        (val) =>
          val === undefined || val === "" || parseFloat(val) <= 99999999.99,
        {
          message: "Fee amount is too large",
        }
      ),
  feePaid: (schema) =>
    schema
      .optional()
      .refine(
        (val) => val === undefined || val === "" || parseFloat(val) >= 0,
        {
          message: "Amount paid must be non-negative",
        }
      )
      .refine(
        (val) =>
          val === undefined || val === "" || parseFloat(val) <= 99999999.99,
        {
          message: "Amount paid is too large",
        }
      ),
  discount: (schema) =>
    schema
      .optional()
      .refine(
        (val) => val === undefined || val === "" || parseFloat(val) >= 0,
        {
          message: "Discount must be non-negative",
        }
      )
      .refine(
        (val) =>
          val === undefined || val === "" || parseFloat(val) <= 99999999.99,
        {
          message: "Discount is too large",
        }
      ),
  feeUnpaid: (schema) =>
    schema
      .optional()
      .refine(
        (val) => val === undefined || val === "" || parseFloat(val) >= 0,
        {
          message: "Unpaid amount must be non-negative",
        }
      )
      .refine(
        (val) =>
          val === undefined || val === "" || parseFloat(val) <= 99999999.99,
        {
          message: "Unpaid amount is too large",
        }
      ),
  paymentDate: (schema) =>
    schema.optional().refine(
      (val) => {
        if (!val || val === "") return true;
        const paymentDate = new Date(val);
        const today = new Date();
        today.setHours(23, 59, 59, 999); // End of today
        return paymentDate <= today;
      },
      {
        message: "Payment date cannot be in the future",
      }
    ),
}).omit({
  id: true,
  createdAt: true,
  studentId: true,
  classId: true,
});

// ── Expense management schemas ─────────────────────────────────────────────
// Shared payment-method list used by BOTH expenses and receipts
// (insertReceiptSchema above validates against it too).
export const PAYMENT_METHODS = [
  "cash",
  "bank_transfer",
  "card",
  "online",
  "other",
] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

export const EXPENSE_STATUSES = ["recorded", "cancelled"] as const;
export type ExpenseStatus = (typeof EXPENSE_STATUSES)[number];

export const insertExpenseCategorySchema = createInsertSchema(
  expenseCategories,
  {
    name: (schema) =>
      schema
        .trim()
        .min(2, "Category name must be at least 2 characters")
        .max(100, "Category name must be 100 characters or fewer"),
    description: (schema) =>
      schema
        .trim()
        .max(300, "Description must be 300 characters or fewer")
        .optional()
        .nullable(),
  }
).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});

export const updateExpenseCategorySchema = insertExpenseCategorySchema.partial();

/**
 * Amounts must be exact decimal strings with at most 2 decimal places, so
 * stored values are canonical ("1200" → stored as numeric and returned as
 * "1200.00" by Postgres anyway) and string comparisons/SUM aggregates never
 * see "1200.5" vs "1200.50" drift. Note this is stricter than the fee
 * schemas — expenses start clean, no legacy data is affected.
 */
export const insertExpenseSchema = createInsertSchema(expenses, {
  title: (schema) =>
    schema
      .trim()
      .min(2, "Expense title is required")
      .max(150, "Expense title must be 150 characters or fewer"),
  amount: (schema) =>
    schema
      .refine((val) => parseFloat(val) > 0, {
        message: "Amount must be greater than 0",
      })
      .refine((val) => parseFloat(val) <= 99999999.99, {
        message: "Amount is too large",
      })
      .refine((val) => /^\d+(\.\d{1,2})?$/.test(val), {
        message: "Amount must have at most 2 decimal places",
      }),
  categoryId: (schema) =>
    schema.min(1, "Category is required").uuid("Invalid category"),
  paymentDate: (schema) =>
    schema
      .refine((val) => isIsoDate(val), "Enter a valid date")
      .refine(
        (val) => !isIsoDate(val) || val <= todayIsoDate(),
        "Payment date cannot be in the future"
      ),
  paymentMethod: (schema) =>
    schema.refine(
      (val) => PAYMENT_METHODS.includes(val as PaymentMethod),
      { message: "Invalid payment method" }
    ),
  recipient: (schema) =>
    schema.trim().max(150, "Recipient must be 150 characters or fewer"),
  notes: (schema) =>
    schema.trim().max(500, "Notes must be 500 characters or fewer"),
})
  .omit({
    // Server-set columns can never be spoofed through the request body.
    id: true,
    status: true,
    recordedBy: true,
    cancelledBy: true,
    cancelledAt: true,
    cancelReason: true,
    createdAt: true,
    updatedAt: true,
  })
  .extend({
    // Duplicate-protection escape hatch: the API returns 409 with duplicate
    // details unless the client explicitly re-submits after user
    // confirmation (legitimate repeated expenses are never blocked).
    confirmDuplicate: z.boolean().optional(),
  });

export const updateExpenseSchema = insertExpenseSchema
  .partial()
  .omit({ confirmDuplicate: true });

export const cancelExpenseSchema = z.object({
  reason: z.string().trim().min(3, "A cancellation reason is required").max(300),
});

// Combined schema for creating students with class assignment
export const insertStudentWithClassSchema = insertStudentSchema.extend({
  classId: z.string().min(1, "Class selection is required"),
});

export type InsertUser = z.infer<typeof insertUserSchema>;
export type User = typeof users.$inferSelect;

export type InsertProgram = z.infer<typeof insertProgramSchema>;
export type Program = typeof programs.$inferSelect;

export type InsertTeacher = z.infer<typeof insertTeacherSchema>;
export type Teacher = typeof teachers.$inferSelect;

export type InsertClass = z.infer<typeof insertClassSchema>;
export type Class = typeof classes.$inferSelect;
/**
 * A class as the API returns it: the row plus the teacher's display name
 * joined from `teachers`. `teacher` is not a column anymore, so anything that
 * renders a class name/teacher pair must ask for this shape.
 */
export type ClassWithTeacher = Class & { teacher: string };

export type InsertStudent = z.infer<typeof insertStudentSchema>;
export type Student = typeof students.$inferSelect;

export type InsertStudentWithClass = z.infer<
  typeof insertStudentWithClassSchema
>;

export type InsertStudentClass = z.infer<typeof insertStudentClassSchema>;
export type StudentClass = typeof studentClasses.$inferSelect;

export type InsertAttendance = z.infer<typeof insertAttendanceSchema>;
export type Attendance = typeof attendance.$inferSelect;

export type InsertReport = z.infer<typeof insertReportSchema>;
export type Report = typeof reports.$inferSelect;

export type InsertReportAttendance = z.infer<
  typeof insertReportAttendanceSchema
>;
export type ReportAttendance = typeof reportAttendance.$inferSelect;

export type InsertNotification = z.infer<typeof insertNotificationSchema>;
export type Notification = typeof notifications.$inferSelect;

export type InsertPasswordResetCode = z.infer<
  typeof insertPasswordResetCodeSchema
>;
export type PasswordResetCode = typeof passwordResetCodes.$inferSelect;

export type InsertUserPreferences = z.infer<typeof insertUserPreferencesSchema>;
export type UserPreferences = typeof userPreferences.$inferSelect;

export type InsertFee = z.infer<typeof insertFeeSchema>;
export type UpdateFee = z.infer<typeof updateFeeSchema>;
export type Fee = typeof fees.$inferSelect;

export type InsertReceipt = z.infer<typeof insertReceiptSchema>;
export type Receipt = typeof receipts.$inferSelect;

export type ExpenseCategory = typeof expenseCategories.$inferSelect;
export type InsertExpenseCategory = z.infer<typeof insertExpenseCategorySchema>;
export type UpdateExpenseCategory = z.infer<typeof updateExpenseCategorySchema>;

export type Expense = typeof expenses.$inferSelect;
export type InsertExpense = z.infer<typeof insertExpenseSchema>;
export type UpdateExpense = z.infer<typeof updateExpenseSchema>;

export type ExpenseAudit = typeof expenseAudits.$inferSelect;
export type ExpenseAttachment = typeof expenseAttachments.$inferSelect;

// ── Examination management schemas ──────────────────────────────────────────

export const EXAM_STATUSES = [
  "draft",
  "scheduled",
  "ongoing",
  "completed",
  "cancelled",
] as const;
export type ExamStatus = (typeof EXAM_STATUSES)[number];

export const EXAM_SESSION_STATUSES = [
  "unscheduled",
  "scheduled",
  "completed",
  "cancelled",
] as const;
export type ExamSessionStatus = (typeof EXAM_SESSION_STATUSES)[number];

export const EXAM_PARTICIPANT_STATUSES = [
  "included",
  "excluded",
  "exempt",
] as const;
export type ExamParticipantStatus = (typeof EXAM_PARTICIPANT_STATUSES)[number];

export const EXAM_MARK_STATUSES = ["present", "absent", "exempt"] as const;
export type ExamMarkStatus = (typeof EXAM_MARK_STATUSES)[number];

export const EXAM_AUDIT_ACTIONS = [
  "created",
  "updated",
  "cancelled",
  "scheduled",
  "rescheduled",
  "published_timetable",
  "regenerated",
  "marks_entered",
  "results_published",
  "result_corrected",
] as const;
export type ExamAuditAction = (typeof EXAM_AUDIT_ACTIONS)[number];

/** One optional grade band, e.g. { label: "A", minPercent: 90 }. */
export const gradeBandSchema = z.object({
  label: z
    .string()
    .trim()
    .min(1, "Grade label is required")
    .max(20, "Grade label must be 20 characters or fewer"),
  minPercent: z
    .number()
    .min(0, "Minimum percent must be between 0 and 100")
    .max(100, "Minimum percent must be between 0 and 100"),
});
export type GradeBand = z.infer<typeof gradeBandSchema>;

export const insertExamTypeSchema = createInsertSchema(examTypes, {
  name: (schema) =>
    schema
      .trim()
      .min(2, "Exam type name must be at least 2 characters")
      .max(100, "Exam type name must be 100 characters or fewer"),
  description: (schema) =>
    schema
      .trim()
      .max(300, "Description must be 300 characters or fewer")
      .optional()
      .nullable(),
}).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});

export const updateExamTypeSchema = insertExamTypeSchema.partial();

export const insertExamRoomSchema = createInsertSchema(examRooms, {
  name: (schema) =>
    schema
      .trim()
      .min(1, "Room name is required")
      .max(100, "Room name must be 100 characters or fewer"),
  capacity: (schema) =>
    schema
      .refine(
        (value) => Number.isInteger(value) && value >= 1 && value <= 10000,
        "Capacity must be a whole number between 1 and 10000"
      ),
  location: (schema) =>
    schema
      .trim()
      .max(150, "Location must be 150 characters or fewer")
      .optional()
      .nullable(),
  notes: (schema) =>
    schema
      .trim()
      .max(300, "Notes must be 300 characters or fewer")
      .optional()
      .nullable(),
}).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});

export const updateExamRoomSchema = insertExamRoomSchema.partial();

/**
 * Normalizes the raw exam request body before schema validation: `""` from
 * the form becomes NULL for the nullable text columns (mirrors
 * normalizeTeacherBody).
 */
export function normalizeExamBody(body: Record<string, unknown>) {
  const data = { ...body };
  for (const key of ["programId", "term", "description"] as const) {
    if (data[key] === "") data[key] = null;
  }
  return data;
}

/**
 * Same treatment for exam-session bodies: `""` from the form becomes NULL
 * for the nullable reference/text columns (empty time strings included).
 */
export function normalizeExamSessionBody(body: Record<string, unknown>) {
  const data = { ...body };
  for (const key of [
    "date",
    "startTime",
    "endTime",
    "roomId",
    "invigilatorId",
    "maxMarks",
    "notes",
  ] as const) {
    if (data[key] === "") data[key] = null;
  }
  return data;
}

/**
 * Base schema without the cross-field refinements: `.partial()` needs the
 * plain ZodObject (ZodEffects has no .partial — same reason updateFeeSchema
 * is built separately from insertFeeSchema).
 */
const examBaseSchema = createInsertSchema(exams, {
  title: (schema) =>
    schema
      .trim()
      .min(3, "Exam title must be at least 3 characters")
      .max(150, "Exam title must be 150 characters or fewer"),
  examTypeId: (schema) =>
    schema.min(1, "Exam type is required").uuid("Invalid exam type"),
  programId: (schema) => schema.nullable().optional(),
  term: (schema) =>
    schema.trim().max(100, "Term must be 100 characters or fewer"),
  description: (schema) =>
    schema.trim().max(500, "Description must be 500 characters or fewer"),
  startDate: (schema) =>
    schema.refine((value) => isIsoDate(value), "Enter a valid start date"),
  endDate: (schema) =>
    schema.refine((value) => isIsoDate(value), "Enter a valid end date"),
  totalMarks: (schema) =>
    schema.refine(
      (value) => Number.isInteger(value) && value >= 1 && value <= 10000,
      "Total marks must be a whole number between 1 and 10000"
    ),
  passingMarks: (schema) =>
    schema.refine(
      (value) => Number.isInteger(value) && value >= 0 && value <= 10000,
      "Passing marks must be a whole number between 0 and 10000"
    ),
  gradeBands: () =>
    gradeBandSchema
      .array()
      .max(12, "At most 12 grade bands are supported")
      .nullable()
      .optional(),
}).omit({
  // Server-set columns can never be spoofed through the request body.
  id: true,
  status: true,
  cancelReason: true,
  resultsPublishedAt: true,
  resultsPublishedBy: true,
  createdBy: true,
  schedulingPrefs: true,
  createdAt: true,
  updatedAt: true,
});

export const insertExamSchema = examBaseSchema.superRefine((data, ctx) => {
    // ISO calendar strings compare lexicographically (lib/dates.ts rule).
    if (data.startDate && data.endDate && data.endDate < data.startDate) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["endDate"],
        message: "End date must be on or after the start date",
      });
    }

    if (
      typeof data.passingMarks === "number" &&
      typeof data.totalMarks === "number" &&
      data.passingMarks > data.totalMarks
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["passingMarks"],
        message: "Passing marks cannot exceed the total marks",
      });
    }

    if (data.gradeBands && data.gradeBands.length > 1) {
      const labels = new Set<string>();
      for (const band of data.gradeBands) {
        const key = band.label.toLowerCase();
        if (labels.has(key)) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ["gradeBands"],
            message: "Grade band labels must be unique",
          });
          break;
        }
        labels.add(key);
      }
    }
  });

/**
 * PATCH schema: all fields optional. Cross-field rules that span optional
 * fields are re-checked in the route after merging with the existing row
 * (a partial body alone cannot validate them).
 */
export const updateExamSchema = examBaseSchema.partial();

export const cancelExamSchema = z.object({
  reason: z.string().trim().min(3, "A cancellation reason is required").max(300),
});

/**
 * Base session schema without the cross-field refinement (see examBaseSchema).
 */
const examSessionBaseSchema = createInsertSchema(examSessions, {
  examId: (schema) =>
    schema.min(1, "Exam is required").uuid("Invalid exam ID"),
  title: (schema) =>
    schema
      .trim()
      .min(1, "Session title is required")
      .max(100, "Session title must be 100 characters or fewer"),
  sequence: (schema) =>
    schema.refine(
      (value) => Number.isInteger(value) && value >= 1 && value <= 50,
      "Sequence must be a whole number between 1 and 50"
    ),
  date: (schema) =>
    schema.refine(
      (value) => !value || isIsoDate(value),
      "Enter a valid date"
    ),
  startTime: (schema) =>
    schema.refine(
      (value) => !value || parseTime(value) !== null,
      "Enter a valid start time (e.g., 9:00 AM)"
    ),
  endTime: (schema) =>
    schema.refine(
      (value) => !value || parseTime(value) !== null,
      "Enter a valid end time (e.g., 10:00 AM)"
    ),
  durationMinutes: (schema) =>
    schema.refine(
      (value) => Number.isInteger(value) && value >= 15 && value <= 480,
      "Duration must be between 15 and 480 minutes"
    ),
  roomId: (schema) => schema.nullable().optional(),
  invigilatorId: (schema) => schema.nullable().optional(),
  maxMarks: (schema) =>
    schema.refine(
      (value) =>
        value === null ||
        (Number.isInteger(value) && value >= 1 && value <= 10000),
      "Max marks must be a whole number between 1 and 10000"
    ),
  notes: (schema) =>
    schema.trim().max(300, "Notes must be 300 characters or fewer"),
}).omit({
  id: true,
  // Session status is managed by the scheduling/publication flows.
  status: true,
  createdAt: true,
  updatedAt: true,
});

export const insertExamSessionSchema = examSessionBaseSchema.superRefine(
  (data, ctx) => {
    // Times are plain `h:mm A` text (lib/time.ts) — validate the format and
    // make sure the end time is actually later than the start time.
    if (!data.startTime || !data.endTime) return;

    const start = parseTime(data.startTime);
    const end = parseTime(data.endTime);
    if (start && end && timeToMinutes(end) <= timeToMinutes(start)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["endTime"],
        message: "End time must be later than start time",
      });
    }
  }
);

export const updateExamSessionSchema = examSessionBaseSchema.partial();

/**
 * The client form schema for a session: identical to insertExamSessionSchema
 * minus examId (the route derives it from the URL). The dialog computes the
 * end time from start + duration and submits both.
 */
export const examSessionFormSchema = examSessionBaseSchema
  .omit({ examId: true })
  .superRefine((data, ctx) => {
    if (!data.startTime || !data.endTime) return;

    const start = parseTime(data.startTime);
    const end = parseTime(data.endTime);
    if (start && end && timeToMinutes(end) <= timeToMinutes(start)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["endTime"],
        message: "End time must be later than start time",
      });
    }
  });

export type ExamSessionForm = z.infer<typeof examSessionFormSchema>;

/** One marks-grid cell as submitted by the marks entry UI. */

/**
 * Marks must fit numeric(6,2): at most two fraction digits. Checked on the
 * number's string form — `Number.isInteger(v * 100)` misfires on values
 * like 45.55 whose binary representation isn't exact.
 */
const marksBoundSchema = z
  .number()
  .min(0, "Marks cannot be negative")
  .max(9999.99, "Marks value is too large")
  .refine(
    (value) => !/\.\d{3,}/.test(String(value)),
    "Marks can have at most 2 decimal places"
  );

export const insertExamMarkSchema = z
  .object({
    studentId: z
      .string()
      .min(1, "Student is required")
      .uuid("Invalid student ID"),
    marks: marksBoundSchema.nullable().optional(),
    status: z.enum(EXAM_MARK_STATUSES).default("present"),
    comment: z
      .string()
      .trim()
      .max(300, "Comment must be 300 characters or fewer")
      .optional()
      .nullable(),
  })
  .superRefine((data, ctx) => {
    // Absent/exempt rows never carry marks (house convention, schema comment).
    if (
      (data.status === "absent" || data.status === "exempt") &&
      data.marks != null
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["marks"],
        message: "Marks must be empty for absent or exempt students",
      });
    }
  });

export const bulkExamMarksSchema = z.object({
  entries: z.array(insertExamMarkSchema).min(1).max(500),
});

export const examParticipantUpdateSchema = z.object({
  status: z.enum(EXAM_PARTICIPANT_STATUSES),
  note: z
    .string()
    .trim()
    .max(300, "Note must be 300 characters or fewer")
    .optional()
    .nullable(),
});

/**
 * POST /api/exams/[id]/participants/sync body. The derivation set defaults to
 * all classes of the exam's program (or the whole center when the exam has no
 * program); an explicit classIds list narrows it. The roster itself lives in
 * exam_participants — classIds is only the derivation input (plan §10.1).
 */
export const syncExamParticipantsSchema = z.object({
  classIds: z
    .array(z.string().uuid("Invalid class ID"))
    .max(200, "At most 200 classes can be selected")
    .optional(),
});

/** POST /api/exams/[id]/participants body — a manually added participant. */
export const addExamParticipantSchema = z.object({
  studentId: z.string().min(1, "Student is required").uuid("Invalid student ID"),
  note: z
    .string()
    .trim()
    .max(300, "Note must be 300 characters or fewer")
    .optional()
    .nullable(),
});

/* ── Smart scheduling (plan §5.1/§5.2/§13.3) ───────────────────────────── */

/** One daily time window, canonical `h:mm A` text (lib/time.ts). */
export const schedulingSlotSchema = z
  .object({
    start: z
      .string()
      .trim()
      .min(1, "Every time slot needs a start time")
      .refine((value) => parseTime(value) !== null, "Enter a valid start time (e.g., 8:00 AM)"),
    end: z
      .string()
      .trim()
      .min(1, "Every time slot needs an end time")
      .refine((value) => parseTime(value) !== null, "Enter a valid end time (e.g., 1:00 PM)"),
  })
  .refine(
    (slot) =>
      timeToMinutes(parseTime(slot.start)!) < timeToMinutes(parseTime(slot.end)!),
    "A slot's end time must be after its start time"
  );

/**
 * The generator inputs persisted in `exams.schedulingPrefs` (plan §5.2) so
 * regeneration reproduces intent. Every field is optional — the service
 * merges them over sensible defaults, and the participant sync writes
 * `classIds` (the roster derivation set).
 */
export const schedulePrefsSchema = z.object({
  classIds: z
    .array(z.string().uuid("Invalid class ID"))
    .max(200, "At most 200 classes can be selected")
    .optional(),
  /** Active rooms the generator may use; empty = every active room. */
  roomIds: z
    .array(z.string().uuid("Invalid room ID"))
    .max(200, "At most 200 rooms can be selected")
    .optional(),
  /** Active teachers the generator may assign as invigilators. */
  invigilatorIds: z
    .array(z.string().uuid("Invalid teacher ID"))
    .max(300, "At most 300 invigilators can be selected")
    .optional(),
  /** Weekdays inside the exam window that host exams (0 = Sunday … 6). */
  weekdays: z
    .array(z.number().int().min(0, "Invalid weekday").max(6, "Invalid weekday"))
    .max(7)
    .optional(),
  /** Daily time windows (the same windows on every available day). */
  dailySlots: z
    .array(schedulingSlotSchema)
    .max(4, "At most 4 daily time slots")
    .optional(),
  maxExamsPerStudentPerDay: z
    .number()
    .int("Daily exam limit must be a whole number")
    .min(1, "A student must be able to sit at least one exam per day")
    .max(12, "At most 12 exams per student per day")
    .optional(),
  minRestMinutes: z
    .number()
    .int("Minimum rest must be a whole number of minutes")
    .min(0, "Minimum rest cannot be negative")
    .max(480, "Minimum rest cannot exceed 8 hours")
    .optional(),
  roomTurnaroundMinutes: z
    .number()
    .int("Room turnaround must be a whole number of minutes")
    .min(0, "Room turnaround cannot be negative")
    .max(240, "Room turnaround cannot exceed 4 hours")
    .optional(),
  preferredPeriod: z.enum(["morning", "afternoon"]).nullable().optional(),
  classTeacherFirst: z.boolean().optional(),
});

export type SchedulePrefs = z.infer<typeof schedulePrefsSchema>;

/**
 * POST /api/exams/[id]/schedule/generate body: the wizard's current inputs
 * plus an optional seed (a different seed produces an equally valid
 * alternative arrangement — plan §6.3).
 */
export const generateScheduleSchema = schedulePrefsSchema.extend({
  seed: z
    .number()
    .int("Seed must be a whole number")
    .min(0)
    .max(2147483647)
    .optional(),
});

/** One placement of the Apply proposal (engine output, plan §8.3). */
export const schedulePlacementSchema = z.object({
  sessionId: z.string().min(1, "Session is required"),
  date: z
    .string()
    .refine((value) => isIsoDate(value), "Enter a valid date (YYYY-MM-DD)"),
  startMin: z
    .number()
    .int("Start must be a whole minute")
    .min(0, "Start cannot be before midnight")
    .max(1439, "Start must be within the day"),
  endMin: z
    .number()
    .int("End must be a whole minute")
    .min(1, "End must be after midnight")
    .max(1440, "End cannot be past midnight"),
  invigilatorId: z.string().min(1, "Invigilator is required").nullable(),
  roomId: z.string().min(1, "Room is required").nullable(),
});

/**
 * POST /api/exams/[id]/schedule/apply body: the full proposal (including
 * locked placements re-submitted as-is) plus the explicit replace
 * confirmation required when a timetable is already applied (plan §5.1).
 */
export const applyScheduleSchema = z.object({
  placements: z
    .array(schedulePlacementSchema)
    .max(500, "At most 500 placements can be applied"),
  confirmReplace: z.boolean().optional(),
});

/**
 * POST /api/exams/[id]/results/[studentId]/correct body — an authorized
 * post-publication correction: a required reason plus the student's
 * corrected marks rows (plan §11.1). Same absent/exempt rule as marks
 * entry; the transaction recomputes that student's exam_results row.
 */
export const correctResultSchema = z.object({
  reason: z
    .string()
    .trim()
    .min(3, "A correction reason is required")
    .max(300, "Reason must be 300 characters or fewer"),
  entries: z
    .array(
      z
        .object({
          sessionId: z.string().min(1, "Session is required"),
          studentId: z
            .string()
            .min(1, "Student is required")
            .uuid("Invalid student ID"),
          marks: marksBoundSchema.nullable().optional(),
          status: z.enum(EXAM_MARK_STATUSES).default("present"),
          comment: z
            .string()
            .trim()
            .max(300, "Comment must be 300 characters or fewer")
            .optional()
            .nullable(),
        })
        .superRefine((data, ctx) => {
          if (
            (data.status === "absent" || data.status === "exempt") &&
            data.marks != null
          ) {
            ctx.addIssue({
              code: z.ZodIssueCode.custom,
              path: ["marks"],
              message: "Absent and exempt students cannot carry marks",
            });
          }
        })
    )
    .min(1, "At least one correction entry is required")
    .max(100, "At most 100 entries per correction"),
});

export type InsertExamType = z.infer<typeof insertExamTypeSchema>;
export type UpdateExamType = z.infer<typeof updateExamTypeSchema>;
export type ExamType = typeof examTypes.$inferSelect;
export type ExamTypeWithCount = ExamType & { examCount: number };

export type InsertExamRoom = z.infer<typeof insertExamRoomSchema>;
export type UpdateExamRoom = z.infer<typeof updateExamRoomSchema>;
export type ExamRoom = typeof examRooms.$inferSelect;
export type ExamRoomWithCount = ExamRoom & { sessionCount: number };

export type InsertExam = z.infer<typeof insertExamSchema>;
export type UpdateExam = z.infer<typeof updateExamSchema>;
export type Exam = typeof exams.$inferSelect;
/** An exam as the list endpoint returns it: row + display names + counts. */
export type ExamWithDetails = Exam & {
  examType: string;
  program: string | null;
  createdByName: string;
  sessionCount: number;
  participantCount: number;
};

export type InsertExamSession = z.infer<typeof insertExamSessionSchema>;
export type UpdateExamSession = z.infer<typeof updateExamSessionSchema>;
export type ExamSession = typeof examSessions.$inferSelect;
/** A session as the detail endpoint returns it: row + display names. */
export type ExamSessionWithDetails = ExamSession & {
  room: string | null;
  invigilator: string | null;
};

export type ExamParticipant = typeof examParticipants.$inferSelect;
export type ExamParticipantWithStudent = ExamParticipant & {
  studentName: string;
  fatherName: string;
  studentCode: string | null;
  classNames: string[];
};

export type ExamMark = typeof examMarks.$inferSelect;
export type ExamMarkWithStudent = ExamMark & {
  studentName: string;
  fatherName: string;
  studentCode: string | null;
};

export type ExamResult = typeof examResults.$inferSelect;
export type ExamResultWithStudent = ExamResult & {
  studentName: string;
  fatherName: string;
  studentCode: string | null;
};

export type ExamAudit = typeof examAudits.$inferSelect;
export type ExamAuditWithUser = ExamAudit & { changedByName: string };

/**
 * One row of a student's exam history (GET /api/students/[id]/exams): the
 * exams the student participates in, their roster status, and the published
 * result when one exists. Also the shape the future Expo student app reads
 * (plan §14.1) — keep it stable and student-scoped.
 */
export type StudentExamHistoryItem = {
  examId: string;
  title: string;
  examType: string;
  program: string | null;
  term: string | null;
  examStatus: string;
  startDate: string;
  endDate: string;
  participantStatus: string;
  result: {
    obtained: string;
    percent: string;
    grade: string | null;
    passed: boolean;
    totalSessions: number;
    absentSessions: number;
  } | null;
};
