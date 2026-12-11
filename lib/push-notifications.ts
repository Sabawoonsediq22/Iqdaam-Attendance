import "server-only";

import { eq, inArray } from "drizzle-orm";
import { db } from "@/lib/db";
import { studentPushTokens } from "@/lib/schema";

const EXPO_PUSH_URL = "https://exp.host/--/api/v2/push/send";
const BATCH_SIZE = 100;
/** Must match the channel the mobile app creates (and the app config default). */
const CHANNEL_ID = "default-v2";

export type PushTarget =
  | "notifications"
  | "fees"
  | "exams"
  | "result"
  | "attendance"
  | "enrollment"
  | "profile";

export interface StudentPushMessage {
  studentId: string;
  title: string;
  body: string;
  target: PushTarget;
  targetId?: string;
}

type ExpoPushTicket = {
  status?: "ok" | "error";
  details?: { error?: string };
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
 * Drops tokens Expo reported as dead (uninstalled app, invalid token) so we
 * stop paying for them on every future event.
 */
async function pruneInvalidTokens(
  tokens: string[],
  tickets: ExpoPushTicket[]
): Promise<void> {
  const invalid = new Set<string>();
  const errors: string[] = [];

  tickets.forEach((ticket, index) => {
    const token = tokens[index];
    if (!token) return;
    if (ticket.status !== "error") return;

    const code = ticket.details?.error;
    if (code === "DeviceNotRegistered") {
      invalid.add(token);
      return;
    }
    // Log actionable errors (e.g. InvalidCredentials, MessageTooBig,
    // MismatchSenderId) so delivery issues are diagnosable from server logs.
    errors.push(code ?? "unknown");
  });

  if (errors.length > 0) {
    console.error("Expo push delivery errors:", [...new Set(errors)].join(", "));
  }

  if (invalid.size === 0) return;

  await db
    .delete(studentPushTokens)
    .where(inArray(studentPushTokens.token, [...invalid]))
    .catch(() => undefined);
}

/**
 * Best-effort delivery via Expo's push service. Failures never break the
 * mutation that triggered the notification and tokens are never logged.
 *
 * Batches the token lookup and payloads so bulk operations (attendance for a
 * whole class, a batch enrollment, publishing results) stay cheap.
 */
export async function sendStudentPushes(
  messages: StudentPushMessage[]
): Promise<void> {
  if (messages.length === 0) return;

  try {
    const studentIds = [...new Set(messages.map((item) => item.studentId))];
    const rows = await db
      .select({
        studentId: studentPushTokens.studentId,
        token: studentPushTokens.token,
      })
      .from(studentPushTokens)
      .where(inArray(studentPushTokens.studentId, studentIds));

    if (rows.length === 0) {
      console.warn("Push skipped: no registered device tokens for target student(s).");
      return;
    }

    const tokensByStudent = new Map<string, string[]>();
    for (const row of rows) {
      const tokens = tokensByStudent.get(row.studentId) ?? [];
      tokens.push(row.token);
      tokensByStudent.set(row.studentId, tokens);
    }

    const payloads = messages.flatMap((message) =>
      (tokensByStudent.get(message.studentId) ?? []).map((token) => ({
        token,
        body: {
          to: token,
          title: message.title,
          body: message.body,
          sound: "default",
          priority: "high" as const,
          channelId: CHANNEL_ID,
          data: {
            target: message.target,
            ...(message.targetId ? { targetId: message.targetId } : {}),
          },
        },
      }))
    );

    for (let index = 0; index < payloads.length; index += BATCH_SIZE) {
      const batch = payloads.slice(index, index + BATCH_SIZE);
      const response = await fetch(EXPO_PUSH_URL, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify(batch.map((item) => item.body)),
      }).catch(() => undefined);

      if (!response) {
        console.error("Expo push request failed: network error");
        continue;
      }
      if (!response.ok) {
        console.error("Expo push request failed:", response.status);
        continue;
      }

      const result = (await response.json().catch(() => null)) as {
        data?: ExpoPushTicket[];
      } | null;

      if (result?.data) {
        await pruneInvalidTokens(
          batch.map((item) => item.token),
          result.data
        );
      }
    }
  } catch {
    console.error("Failed to deliver student push notifications");
  }
}

/** Single-recipient convenience wrapper. */
export async function sendStudentPush(
  message: StudentPushMessage
): Promise<void> {
  await sendStudentPushes([message]);
}

/**
 * Emits a student-scoped push event by delivering a push notification
 * to the student's registered device token(s).
 *
 * This wraps sendStudentPushes with a student-focused API so that
 * student-relevant events (fee due, result published, exam scheduled,
 * attendance warning) trigger native push deliveries.
 */
export async function emitStudentEvent({
  studentId,
  title,
  body,
  target,
  targetId,
}: {
  studentId: string;
  title: string;
  body: string;
  target: PushTarget;
  targetId?: string;
}) {
  await sendStudentPushes([
    {
      studentId,
      title,
      body,
      target,
      targetId,
    },
  ]);
}
