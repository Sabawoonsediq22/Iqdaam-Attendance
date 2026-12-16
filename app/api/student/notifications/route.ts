import { NextRequest, NextResponse } from "next/server";
import { getRequestStudent } from "@/lib/student-auth";
import { getStudentNotifications } from "@/lib/bff/student-notifications";

/** GET /api/student/notifications - alerts derived from the student's records. */
export async function GET(request: NextRequest) {
  try {
    const student = await getRequestStudent(request);
    if (!student) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    return NextResponse.json(await getStudentNotifications(student.id));
  } catch {
    return NextResponse.json(
      { error: "Failed to load notifications" },
      { status: 500 }
    );
  }
}
