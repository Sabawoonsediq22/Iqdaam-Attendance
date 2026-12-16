import { NextRequest, NextResponse } from "next/server";
import { getRequestStudent } from "@/lib/student-auth";
import { listStudentAttendance } from "@/lib/bff/student-portal";

/** GET /api/student/attendance - only the signed-in student's records. */
export async function GET(request: NextRequest) {
  try {
    const student = await getRequestStudent(request);
    if (!student) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { searchParams } = new URL(request.url);
    const rows = await listStudentAttendance(student.id, {
      from: searchParams.get("from"),
      to: searchParams.get("to"),
    });

    return NextResponse.json(rows);
  } catch {
    return NextResponse.json(
      { error: "Failed to load attendance" },
      { status: 500 }
    );
  }
}
