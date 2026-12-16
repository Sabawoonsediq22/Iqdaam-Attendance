import { NextRequest, NextResponse } from "next/server";
import { getRequestStudent } from "@/lib/student-auth";
import { getStudentProfile } from "@/lib/bff/student-portal";

/** GET /api/student/me - bootstrap the signed-in student's profile. */
export async function GET(request: NextRequest) {
  try {
    const student = await getRequestStudent(request);
    if (!student) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    return NextResponse.json(await getStudentProfile(student));
  } catch {
    return NextResponse.json({ error: "Failed to load profile" }, { status: 500 });
  }
}
