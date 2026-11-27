import { NextRequest, NextResponse } from "next/server";
import { getBearerToken, revokeStudentSession } from "@/lib/student-auth";

/** POST /api/student/auth/sign-out — revoke the current bearer session. */
export async function POST(request: NextRequest) {
  try {
    const token = getBearerToken(request);
    if (token) await revokeStudentSession(token);
    return NextResponse.json({ message: "Signed out" });
  } catch {
    return NextResponse.json({ error: "Failed to sign out" }, { status: 500 });
  }
}
