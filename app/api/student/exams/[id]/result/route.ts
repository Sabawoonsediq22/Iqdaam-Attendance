import { NextRequest, NextResponse } from "next/server";
import { getRequestStudent } from "@/lib/student-auth";
import { getStudentExamResultDetail } from "@/lib/bff/student-portal";

/** GET /api/student/exams/[id]/result - only this student's published result. */
export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const student = await getRequestStudent(request);
    if (!student) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { id: examId } = await context.params;
    const result = await getStudentExamResultDetail(student.id, examId);
    if (!result) {
      return NextResponse.json({ error: "Result not found" }, { status: 404 });
    }

    return NextResponse.json(result);
  } catch {
    return NextResponse.json({ error: "Failed to load result" }, { status: 500 });
  }
}
