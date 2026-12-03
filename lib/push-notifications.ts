import "server-only";

import { eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { studentPushTokens } from "@/lib/schema";

const EXPO_PUSH_URL = "https://exp.host/--/api/v2/push/send";
const BATCH_SIZE = 100;

export type PushTarget =
  | "notifications"
  | "fees"
  | "exams"
  | "result"
  | "attendance";

type StudentPushMessage = {
  studentId: string;
  title: string;
  body: string;
  target: PushTarget;
  targetId?: string;
};

/** Upserts a device token; the token itself identifies the registration. */
export async function registerStudentPushToken(
  studentId: string,
  token: string,
  platform: string
): Promise<void> {
  await db
    .insert(studentPushTokens)
    .values({ studentId, token, platform })
    .onConflictDoUpdate({
      target: studentPushTokens.token,
      set: { studentId, platform },
    });
}

export async function removeStudentPushTokens(studentId: string): Promise<void> {
  await db
    .delete(studentPushTokens)
    .where(eq(studentPushTokens.studentId, studentId));
}

/**
 * Best-effort delivery via Expo's push service. Failures never break the
 * mutation that triggered the notification and tokens are never logged.
 */
export async function sendStudentPush(message: StudentPushMessage): Promise<void> {
  try {
    const rows = await db
      .select({ token: studentPushTokens.token })
      .from(studentPushTokens)
      .where(eq(studentPushTokens.studentId, message.studentId));

    if (rows.length === 0) return;

    const payloads = rows.map(({ token }) => ({
      to: token,
      title: message.title,
      body: message.body,
      sound: "default",
      priority: "high" as const,
      data: {
        target: message.target,
        ...(message.targetId ? { targetId: message.targetId } : {}),
      },
    }));

    for (let index = 0; index < payloads.length; index += BATCH_SIZE) {
      const batch = payloads.slice(index, index + BATCH_SIZE);
      await fetch(EXPO_PUSH_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(batch),
      }).catch(() => undefined);
    }
  } catch {
    console.error("Failed to deliver student push notifications");
  }
}
