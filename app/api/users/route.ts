import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { hasRole } from "@/lib/guard";
import { db } from "@/lib/db";
import { teachers, users } from "@/lib/schema";
import { eq } from "drizzle-orm";

export async function GET() {
  try {
    const session = await auth();

    if (!session || !(await hasRole(session, ["admin"]))) {
      return NextResponse.json(
        { error: "Unauthorized" },
        { status: 403 }
      );
    }

    // Get all users (approved and pending), with the roster record each
    // teacher account is linked to — the link is what server-side class
    // scoping reads, so admins need to see (and fix) it here.
    const allUsers = await db
      .select({
        id: users.id,
        name: users.name,
        email: users.email,
        role: users.role,
        isApproved: users.isApproved,
        avatar: users.avatar,
        createdAt: users.createdAt,
        teacherId: users.teacherId,
        teacherName: teachers.name,
      })
      .from(users)
      .leftJoin(teachers, eq(users.teacherId, teachers.id))
      .orderBy(users.createdAt);

    return NextResponse.json({ users: allUsers });
  } catch (error) {
    console.error("Get all users error:", error);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 }
    );
  }
}