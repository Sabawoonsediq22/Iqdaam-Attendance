import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { auth } from "@/lib/auth";
import { db } from "@/lib/db";
import { userPreferences } from "@/lib/schema";
import { eq } from "drizzle-orm";
import { normalizeNotificationCategories } from "@/lib/notification-preferences";

const preferencesInputSchema = z
  .object({
    pushNotifications: z.boolean().optional(),
    emailUpdates: z.boolean().optional(),
    notificationCategories: z.record(z.boolean()).optional(),
  })
  .refine((value) => Object.keys(value).length > 0, {
    message: "No preferences provided",
  });

type StoredPreferences = typeof userPreferences.$inferSelect;

/** The API always returns a complete, ready-to-render preference object. */
function toResponse(preferences?: StoredPreferences) {
  return {
    pushNotifications: preferences?.pushNotifications ?? true,
    emailUpdates: preferences?.emailUpdates ?? false,
    notificationCategories: normalizeNotificationCategories(
      preferences?.notificationCategories
    ),
  };
}

export async function GET() {
  try {
    const session = await auth();

    if (!session?.user?.id) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const preferences = await db
      .select()
      .from(userPreferences)
      .where(eq(userPreferences.userId, session.user.id))
      .limit(1);

    return NextResponse.json(toResponse(preferences[0]));
  } catch (error) {
    console.error("Get preferences error:", error);
    return NextResponse.json(
      { error: "Failed to get preferences" },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  try {
    const session = await auth();

    if (!session?.user?.id) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const body = await request.json().catch(() => null);
    const parsed = preferencesInputSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid preferences data" },
        { status: 400 }
      );
    }

    const input = parsed.data;
    const existingPreferences = await db
      .select()
      .from(userPreferences)
      .where(eq(userPreferences.userId, session.user.id))
      .limit(1);

    let saved: StoredPreferences;

    if (existingPreferences.length > 0) {
      const existing = existingPreferences[0];
      const [updated] = await db
        .update(userPreferences)
        .set({
          pushNotifications:
            input.pushNotifications ?? existing.pushNotifications,
          emailUpdates: input.emailUpdates ?? existing.emailUpdates,
          notificationCategories: input.notificationCategories
            ? normalizeNotificationCategories({
                ...existing.notificationCategories,
                ...input.notificationCategories,
              })
            : normalizeNotificationCategories(existing.notificationCategories),
          updatedAt: new Date(),
        })
        .where(eq(userPreferences.userId, session.user.id))
        .returning();
      saved = updated;
    } else {
      const [created] = await db
        .insert(userPreferences)
        .values({
          userId: session.user.id,
          pushNotifications: input.pushNotifications ?? true,
          emailUpdates: input.emailUpdates ?? false,
          notificationCategories: normalizeNotificationCategories(
            input.notificationCategories
          ),
        })
        .returning();
      saved = created;
    }

    return NextResponse.json({
      message: "Preferences saved successfully",
      ...toResponse(saved),
    });
  } catch (error) {
    console.error("Save preferences error:", error);
    return NextResponse.json(
      { error: "Failed to save preferences" },
      { status: 500 }
    );
  }
}
