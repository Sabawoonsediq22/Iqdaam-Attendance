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

// Relationships: One-to-many with userPreferences, referenced by reports.generatedBy, notifications.userId
export const users = pgTable("users", {
  id: varchar("id")
    .primaryKey()
    .default(sql`gen_random_uuid()`),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  password: text("password").notNull(),
  avatar: text("avatar"),
  role: text("role").notNull(), // 'admin', 'teacher'
  isApproved: boolean("is_approved").notNull().default(false),
  createdAt: timestamp("created_at")
    .notNull()
    .default(sql`now()`),
});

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
  paymentMethod: (schema) =>
    schema
      .optional()
      .refine(
        (val) =>
          val === undefined ||
          ["cash", "card", "online", "other"].includes(val),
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
