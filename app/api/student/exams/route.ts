import { NextRequest, NextResponse } from "next/server";
import { getStudentExamHistory } from "@/lib/exams/service";
import { getRequestStudent } from "@/lib/student-auth";

/** GET /api/student/exams — the student's own exam history and results. */
export async function GET(request: NextRequest) {
  try {
    const student = await getRequestStudent(request);
    if (!student) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    return NextResponse.json(await getStudentExamHistory(student.id));
  } catch {
    return NextResponse.json({ error: "Failed to load exams" }, { status: 500 });
  }
}
