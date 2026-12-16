import { NextRequest, NextResponse } from "next/server";
import { getRequestStudent } from "@/lib/student-auth";
import { listStudentFees } from "@/lib/bff/student-portal";

/** GET /api/student/fees - only the signed-in student's fee records. */
export async function GET(request: NextRequest) {
  try {
    const student = await getRequestStudent(request);
    if (!student) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    return NextResponse.json(await listStudentFees(student.id));
  } catch {
    return NextResponse.json({ error: "Failed to load fees" }, { status: 500 });
  }
}
