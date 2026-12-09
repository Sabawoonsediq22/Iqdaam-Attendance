import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { classScope, classScopeCondition, hasRole } from "@/lib/guard";
import { db } from "@/lib/db";
import { classes, programs, teachers, users, insertClassSchema } from "@/lib/schema";
import { getPromotionSeries, validateSeriesEndDate } from "@/lib/class-promotions";
import { desc, eq, getTableColumns } from "drizzle-orm";
import { createNotification, notificationTemplates } from "@/lib/notifications";

export async function GET() {
  try {
    const session = await auth();

    if (!session || session.user.status !== "active") {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    // Admins see every class; a teacher sees only the classes assigned to
    // their linked roster record. An account with no link (or an unknown
    // role) resolves to a `none` scope and gets an empty list — fail closed,
    // never "show everything until we figure it out".
    const scope = await classScope(session);

    const result = await db
      .select({ ...getTableColumns(classes), teacher: teachers.name })
      .from(classes)
      .innerJoin(teachers, eq(classes.teacherId, teachers.id))
      .where(classScopeCondition(scope))
      .orderBy(desc(classes.createdAt));
    return NextResponse.json(result);
  } catch (error) {
    console.error("Get classes error:", error);
    return NextResponse.json(
      { error: "Failed to fetch classes" },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  try {
    const session = await auth();

    if (!session || !(await hasRole(session, ["admin"]))) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 403 });
    }

    const body = await request.json();
    const result = insertClassSchema.safeParse(body);

    if (!result.success) {
      return NextResponse.json(
        { error: result.error.issues[0]?.message ?? "Invalid class data" },
        { status: 400 }
      );
    }

    // A class in the promotion series is moved by the monthly cron, so it must
    // be month-scoped with a recorded end date.
    const endDateError = validateSeriesEndDate(
      result.data.name,
      result.data.endDate,
      await getPromotionSeries()
    );

    if (endDateError) {
      return NextResponse.json({ error: endDateError }, { status: 400 });
    }

    // Friendly error when the selected program no longer exists (the FK
    // would otherwise surface as a generic 500).
    if (result.data.programId) {
      const program = await db
        .select({ id: programs.id })
        .from(programs)
        .where(eq(programs.id, result.data.programId))
        .limit(1);

      if (program.length === 0) {
        return NextResponse.json(
          { error: "Selected program no longer exists" },
          { status: 400 }
        );
      }
    }

    // The class must reference a registered teacher record: the row stores
    // only the FK, and the display name is joined from that record on every
    // read so class cards, search and fee reports can never drift from the
    // teacher roster.
    const teacher = await db
      .select({ id: teachers.id, name: teachers.name })
      .from(teachers)
      .where(eq(teachers.id, result.data.teacherId))
      .limit(1);

    if (teacher.length === 0) {
      return NextResponse.json(
        { error: "Selected teacher no longer exists" },
        { status: 400 }
      );
    }

    const newClass = await db
      .insert(classes)
      .values(result.data)
      .returning();

    // Create notification for all admin users
    try {
      const adminUsers = await db
        .select({ id: users.id })
        .from(users)
        .where(eq(users.role, "admin"));

      const adminUserIds = adminUsers.map((user) => user.id);

      await createNotification(
        {
          ...notificationTemplates.classAdded(
            newClass[0].name,
            session.user.name
          ),
          entityId: newClass[0].id,
        },
        adminUserIds
      );
    } catch (error) {
      console.error("Failed to create notification for class creation:", error);
    }

    // Keep the response shape identical to GET (row + `teacher` display name).
    return NextResponse.json(
      { ...newClass[0], teacher: teacher[0].name },
      { status: 201 }
    );
  } catch (error) {
    console.error("Create class error:", error);
    return NextResponse.json(
      { error: "Failed to create class" },
      { status: 500 }
    );
  }
}