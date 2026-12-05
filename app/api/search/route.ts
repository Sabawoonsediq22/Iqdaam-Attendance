import { NextRequest, NextResponse } from "next/server";
import { and, asc, eq, ilike, or } from "drizzle-orm";
import { auth } from "@/lib/auth";
import { db } from "@/lib/db";
import { classScope, classScopeCondition, studentIdInScope } from "@/lib/guard";
import { classes, programs, students, teachers } from "@/lib/schema";
import { isRole } from "@/lib/rbac";

/**
 * GET /api/search?q=<term>
 *
 * Backs the top-bar command palette. Returns a small, grouped set of records
 * that match `q`, so one input can jump anywhere in the app.
 *
 * This is a *complement* to the per-page filter inputs, not a replacement:
 * page searches narrow the list already on screen (and combine with the other
 * filters), while this endpoint answers "where is this record?".
 *
 * Access:
 *   - Signed-in, active admins only. Teachers are confined to /attendance and
 *     /settings (see lib/rbac.ts) and have no list/detail pages to jump to, so
 *     there is nothing useful to return for them.
 *   - Class scope is still applied defensively. Admins currently resolve to
 *     `all`, but wiring the same conditions used by /api/students and
 *     /api/classes means a future role change cannot accidentally leak data.
 */
const GROUP_LIMIT = 5;

const emptyResults = () => ({
  students: [],
  teachers: [],
  classes: [],
  programs: [],
});

export async function GET(request: NextRequest) {
  try {
    const session = await auth();

    if (!session?.user?.id) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const status = (session.user as { status?: string }).status ?? "active";
    if (status !== "active") {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    if (!isRole(session.user.role) || session.user.role !== "admin") {
      return NextResponse.json(emptyResults());
    }

    // Ignore single-character queries: they match almost everything and would
    // turn every keystroke into a wasteful table scan.
    const query = (request.nextUrl.searchParams.get("q") ?? "").trim();
    if (query.length < 2) {
      return NextResponse.json(emptyResults());
    }

    const pattern = `%${query}%`;
    const scope = await classScope(session);

    const [studentRows, teacherRows, classRows, programRows] = await Promise.all([
      db
        .select({
          id: students.id,
          studentId: students.studentId,
          name: students.name,
          fatherName: students.fatherName,
          gender: students.gender,
          avatar: students.avatar,
        })
        .from(students)
        .where(
          and(
            studentIdInScope(students.id, scope),
            or(
              ilike(students.name, pattern),
              ilike(students.studentId, pattern),
              ilike(students.fatherName, pattern),
              ilike(students.phone, pattern)
            )
          )
        )
        .orderBy(asc(students.name))
        .limit(GROUP_LIMIT),

      db
        .select({
          id: teachers.id,
          name: teachers.name,
          email: teachers.email,
          specialization: teachers.specialization,
          avatar: teachers.avatar,
        })
        .from(teachers)
        .where(
          or(
            ilike(teachers.name, pattern),
            ilike(teachers.email, pattern),
            ilike(teachers.phone, pattern),
            ilike(teachers.specialization, pattern)
          )
        )
        .orderBy(asc(teachers.name))
        .limit(GROUP_LIMIT),

      db
        .select({
          id: classes.id,
          name: classes.name,
          time: classes.time,
          endTime: classes.endTime,
          teacher: teachers.name,
        })
        .from(classes)
        .innerJoin(teachers, eq(classes.teacherId, teachers.id))
        .where(
          and(
            classScopeCondition(scope),
            or(ilike(classes.name, pattern), ilike(teachers.name, pattern))
          )
        )
        .orderBy(asc(classes.name))
        .limit(GROUP_LIMIT),

      db
        .select({
          id: programs.id,
          name: programs.name,
          description: programs.description,
        })
        .from(programs)
        .where(ilike(programs.name, pattern))
        .orderBy(asc(programs.name))
        .limit(GROUP_LIMIT),
    ]);

    return NextResponse.json({
      students: studentRows,
      teachers: teacherRows,
      classes: classRows,
      programs: programRows,
    });
  } catch (error) {
    console.error("Global search error:", error);
    return NextResponse.json({ error: "Search failed" }, { status: 500 });
  }
}
