import {
  type Class,
  type InsertClass,
  type Student,
  type PublicStudent,
  type InsertStudent,
  type Attendance,
  type InsertAttendance,
  type Notification,
  type InsertNotification,
  type StudentClass,
  classes,
  students,
  publicStudentColumns,
  attendance,
  notifications,
  studentClasses,
} from "./schema";
import { db } from "./db";
import { eq, and, desc, sql, SQL } from "drizzle-orm";

/**
 * All storage reads and writes share the application's single `pg` pool
 * (lib/db.ts). This module used to create a second postgres-js client, which
 * doubled the connection pool and could exhaust Postgres under load.
 */
function getDb() {
  return db;
}

export interface IStorage {
  getClass(id: string): Promise<Class | undefined>;
  getAllClasses(): Promise<Class[]>;
  // Rows are written by FK only; reads that need a teacher display name join
  // `teachers` (see ClassWithTeacher).
  createClass(cls: InsertClass): Promise<Class>;
  updateClass(
    id: string,
    cls: Partial<InsertClass>
  ): Promise<Class | undefined>;
  deleteClass(id: string): Promise<boolean>;

  getStudent(id: string): Promise<PublicStudent | undefined>;
  getStudentsByClass(classId: string): Promise<PublicStudent[]>;
  getAllStudents(): Promise<PublicStudent[]>;
  getAllStudentClasses(): Promise<StudentClass[]>;
  createStudent(student: InsertStudent): Promise<Student>;
  updateStudent(
    id: string,
    student: Partial<InsertStudent>
  ): Promise<Student | undefined>;
  deleteStudent(id: string): Promise<boolean>;
  deleteStudentsByClass(classId: string): Promise<boolean>;

  getAttendance(id: string): Promise<Attendance | undefined>;
  getAttendanceByClassAndDate(
    classId: string,
    date: string
  ): Promise<Attendance[]>;
  getAttendanceByStudent(studentId: string): Promise<Attendance[]>;
  getFilteredAttendance(conditions: SQL[]): Promise<Attendance[]>;
  getAllAttendance(): Promise<Attendance[]>;
  createAttendance(attendance: InsertAttendance): Promise<Attendance>;
  updateAttendance(
    id: string,
    attendance: Partial<InsertAttendance>
  ): Promise<Attendance | undefined>;
  deleteAttendance(id: string): Promise<boolean>;
  deleteAttendanceByClass(classId: string): Promise<boolean>;
  bulkCreateAttendance(attendances: InsertAttendance[]): Promise<Attendance[]>;
  bulkUpsertAttendance(attendances: InsertAttendance[]): Promise<Attendance[]>;

  getAllNotifications(): Promise<Notification[]>;
  getNotificationsForUser(userId: string): Promise<Notification[]>;
  getUnreadNotificationsCount(): Promise<number>;
  getUnreadNotificationsCountForUser(userId: string): Promise<number>;
  createNotification(notification: InsertNotification): Promise<Notification>;
  markNotificationAsRead(id: string): Promise<boolean>;
  markAllNotificationsAsRead(): Promise<boolean>;
  markAllNotificationsAsReadForUser(userId: string): Promise<number>;
  deleteNotification(id: string): Promise<boolean>;
}

export class DrizzleStorage implements IStorage {
  async getClass(id: string): Promise<Class | undefined> {
    const result = await getDb()
      .select()
      .from(classes)
      .where(eq(classes.id, id))
      .limit(1);
    return result[0];
  }

  async getAllClasses(): Promise<Class[]> {
    return await getDb().select().from(classes);
  }

  async createClass(cls: InsertClass): Promise<Class> {
    const result = await getDb().insert(classes).values(cls).returning();
    return result[0];
  }

  async updateClass(
    id: string,
    cls: Partial<InsertClass>
  ): Promise<Class | undefined> {
    const result = await getDb()
      .update(classes)
      .set(cls)
      .where(eq(classes.id, id))
      .returning();
    return result[0];
  }

  async deleteClass(id: string): Promise<boolean> {
    const result = await getDb()
      .delete(classes)
      .where(eq(classes.id, id))
      .returning();
    return result.length > 0;
  }

  async getStudent(id: string): Promise<PublicStudent | undefined> {
    const result = await getDb()
      .select(publicStudentColumns)
      .from(students)
      .where(eq(students.id, id))
      .limit(1);
    return result[0];
  }

  async getStudentsByClass(classId: string): Promise<PublicStudent[]> {
    const result = await getDb()
      .select({
        id: students.id,
        studentId: students.studentId,
        name: students.name,
        fatherName: students.fatherName,
        phone: students.phone,
        gender: students.gender,
        email: students.email,
        avatar: students.avatar,
      })
      .from(students)
      .innerJoin(studentClasses, eq(students.id, studentClasses.studentId))
      .where(eq(studentClasses.classId, classId));
    return result;
  }

  async getAllStudents(): Promise<PublicStudent[]> {
    return await getDb().select(publicStudentColumns).from(students);
  }

  async getAllStudentClasses(): Promise<StudentClass[]> {
    return await getDb().select().from(studentClasses);
  }

  async createStudent(student: InsertStudent): Promise<Student> {
    // Filter out empty studentId to avoid unique constraint violation
    const studentData = { ...student };
    if (!studentData.studentId || studentData.studentId.trim() === "") {
      delete studentData.studentId;
    }
    const result = await getDb()
      .insert(students)
      .values(studentData)
      .returning();
    return result[0];
  }

  async updateStudent(
    id: string,
    student: Partial<InsertStudent>
  ): Promise<Student | undefined> {
    const result = await getDb()
      .update(students)
      .set(student)
      .where(eq(students.id, id))
      .returning();
    return result[0];
  }

  async deleteStudent(id: string): Promise<boolean> {
    const result = await getDb()
      .delete(students)
      .where(eq(students.id, id))
      .returning();
    return result.length > 0;
  }

  async deleteStudentsByClass(classId: string): Promise<boolean> {
    const result = await getDb()
      .delete(studentClasses)
      .where(eq(studentClasses.classId, classId))
      .returning();
    return result.length >= 0; // Always true since it can delete 0 or more
  }

  async getAttendance(id: string): Promise<Attendance | undefined> {
    const result = await getDb()
      .select()
      .from(attendance)
      .where(eq(attendance.id, id))
      .limit(1);
    return result[0];
  }

  async getAttendanceByClassAndDate(
    classId: string,
    date: string
  ): Promise<Attendance[]> {
    return await getDb()
      .select()
      .from(attendance)
      .where(and(eq(attendance.classId, classId), eq(attendance.date, date)));
  }

  async getAttendanceByStudent(studentId: string): Promise<Attendance[]> {
    return await getDb()
      .select()
      .from(attendance)
      .where(eq(attendance.studentId, studentId));
  }

  async getFilteredAttendance(conditions: SQL[]): Promise<Attendance[]> {
    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;
    return await getDb().select().from(attendance).where(whereClause);
  }

  async getAllAttendance(): Promise<Attendance[]> {
    return await getDb().select().from(attendance);
  }

  async createAttendance(
    attendanceData: InsertAttendance
  ): Promise<Attendance> {
    const result = await getDb()
      .insert(attendance)
      .values(attendanceData)
      .returning();
    return result[0];
  }

  async updateAttendance(
    id: string,
    attendanceData: Partial<InsertAttendance>
  ): Promise<Attendance | undefined> {
    const result = await getDb()
      .update(attendance)
      .set(attendanceData)
      .where(eq(attendance.id, id))
      .returning();
    return result[0];
  }

  async deleteAttendance(id: string): Promise<boolean> {
    const result = await getDb()
      .delete(attendance)
      .where(eq(attendance.id, id))
      .returning();
    return result.length > 0;
  }

  async deleteAttendanceByClass(classId: string): Promise<boolean> {
    const result = await getDb()
      .delete(attendance)
      .where(eq(attendance.classId, classId))
      .returning();
    return result.length >= 0; // Always true since it can delete 0 or more
  }

  async bulkCreateAttendance(
    attendances: InsertAttendance[]
  ): Promise<Attendance[]> {
    return await getDb().insert(attendance).values(attendances).returning();
  }

  async bulkUpsertAttendance(
    attendances: InsertAttendance[]
  ): Promise<Attendance[]> {
    if (attendances.length === 0) return [];

    // True upsert on the (classId, studentId, date) unique key: rows not
    // present in this payload keep their existing status, so a partial
    // update — the attendance page sends only the students the user
    // actually changed — updates those rows instead of wiping the rest of
    // the day's sheet. (The previous implementation deleted every record
    // for the class/date and re-inserted only the payload, which cleared
    // every other student on the second save.)
    return await getDb()
      .insert(attendance)
      .values(attendances)
      .onConflictDoUpdate({
        target: [attendance.classId, attendance.studentId, attendance.date],
        set: {
          status: sql`excluded.status`,
          // Keep the "last written" timestamp the dashboard's recent-
          // activity feed sorts by, matching the old delete-and-reinsert
          // behaviour where an update rewrote the row.
          recordedAt: sql`now()`,
        },
      })
      .returning();
  }

  async getAllNotifications(): Promise<Notification[]> {
    return await getDb()
      .select()
      .from(notifications)
      .orderBy(notifications.createdAt)
      .limit(100);
  }

  async getNotificationsForUser(userId: string): Promise<Notification[]> {
    // Newest first: every consumer is a feed. The cap keeps the payload and
    // the client-side filter work bounded while still covering the retention
    // window (notifications are deleted after 7 days).
    return await getDb()
      .select()
      .from(notifications)
      .where(eq(notifications.userId, userId))
      .orderBy(desc(notifications.createdAt))
      .limit(200);
  }

  async getUnreadNotificationsCount(): Promise<number> {
    const result = await getDb()
      .select()
      .from(notifications)
      .where(eq(notifications.isRead, false));
    return result.length;
  }

  async getUnreadNotificationsCountForUser(userId: string): Promise<number> {
    const result = await getDb()
      .select({ value: sql<number>`count(*)::int` })
      .from(notifications)
      .where(
        and(eq(notifications.userId, userId), eq(notifications.isRead, false))
      );
    return result[0]?.value ?? 0;
  }

  async createNotification(
    notification: InsertNotification
  ): Promise<Notification> {
    const result = await getDb()
      .insert(notifications)
      .values(notification)
      .returning();
    return result[0];
  }

  async markNotificationAsRead(id: string): Promise<boolean> {
    const result = await getDb()
      .update(notifications)
      .set({ isRead: true })
      .where(eq(notifications.id, id))
      .returning();
    return result.length > 0;
  }

  async markAllNotificationsAsRead(): Promise<boolean> {
    const result = await getDb()
      .update(notifications)
      .set({ isRead: true })
      .where(eq(notifications.isRead, false))
      .returning();
    return result.length > 0;
  }

  async markAllNotificationsAsReadForUser(userId: string): Promise<number> {
    // One UPDATE for the whole user, not one per row and not limited by the
    // feed's page size. Returns the number of rows that actually changed.
    const result = await getDb()
      .update(notifications)
      .set({ isRead: true })
      .where(
        and(eq(notifications.userId, userId), eq(notifications.isRead, false))
      )
      .returning({ id: notifications.id });
    return result.length;
  }

  async deleteNotification(id: string): Promise<boolean> {
    const result = await getDb()
      .delete(notifications)
      .where(eq(notifications.id, id))
      .returning();
    return result.length > 0;
  }
}

export const storage = new DrizzleStorage();
