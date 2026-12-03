import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import {
  registerStudentPushToken,
  removeStudentPushTokens,
} from "@/lib/push-notifications";
import { getRequestStudent } from "@/lib/student-auth";

const registerSchema = z.object({
  token: z.string().min(1).max(4096),
  platform: z.enum(["ios", "android"]),
});

/** POST /api/student/push-token — register this student's Expo push token. */
export async function POST(request: NextRequest) {
  try {
    const student = await getRequestStudent(request);
    if (!student) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const parsed = registerSchema.safeParse(await request.json());
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid push token" }, { status: 400 });
    }

    await registerStudentPushToken(
      student.id,
      parsed.data.token,
      parsed.data.platform
    );
    return NextResponse.json({ message: "Push notifications enabled" });
  } catch {
    return NextResponse.json(
      { error: "Failed to register push token" },
      { status: 500 }
    );
  }
}

/** DELETE /api/student/push-token — called on sign-out. */
export async function DELETE(request: NextRequest) {
  try {
    const student = await getRequestStudent(request);
    if (!student) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    await removeStudentPushTokens(student.id);
    return NextResponse.json({ message: "Push notifications disabled" });
  } catch {
    return NextResponse.json(
      { error: "Failed to remove push token" },
      { status: 500 }
    );
  }
}
