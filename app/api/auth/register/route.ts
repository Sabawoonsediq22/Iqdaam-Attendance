import { NextRequest, NextResponse } from "next/server";
import { hash } from "bcryptjs";
import { ZodError } from "zod";
import { db } from "@/lib/db";
import { users, insertUserSchema } from "@/lib/schema";
import { eq, sql } from "drizzle-orm";
import { createNotification, notificationTemplates } from "@/lib/notifications";

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();

    // Only these fields are ever taken from the client. Everything else in
    // the payload — role, isApproved, teacherId, id … — is ignored on
    // purpose, so a crafted request can't self-approve or skip the queue.
    const { name, email, password } = insertUserSchema
      .pick({ name: true, email: true, password: true })
      .parse(body);

    // Bootstrap: while the instance has no admins at all, the first account
    // becomes an auto-approved admin (fallback if every admin is deleted).
    // Everyone else signs up as a pending teacher — the requested role is
    // never trusted, and admins promote through PATCH /api/users/[id].
    const adminUsers = await db
      .select({ count: sql<number>`count(*)` })
      .from(users)
      .where(eq(users.role, "admin"));

    const isNoAdmins = adminUsers[0].count === 0;
    const userRole = isNoAdmins ? "admin" : "teacher";
    const isApproved = isNoAdmins;

    // Hash password
    const hashedPassword = await hash(password, 12);

    // Create user
    const newUser = await db
      .insert(users)
      .values({
        name,
        email,
        role: userRole,
        isApproved,
        password: hashedPassword,
      })
      .returning();

    // Create notification for pending approval
    if (!isApproved) {
      try {
        // Get all admin user IDs
        const admins = await db
          .select({ id: users.id })
          .from(users)
          .where(eq(users.role, "admin"));

        const adminUserIds = admins.map((user) => user.id);

        await createNotification({
          ...notificationTemplates.userPendingApproval(newUser[0].name, newUser[0].email),
          entityId: newUser[0].id,
        }, adminUserIds);
      } catch (error) {
        console.error("Failed to create notification for pending user:", error);
        // Continue with registration even if notification fails
      }
    }

    return NextResponse.json(
      {
        message: isApproved
          ? "Account created successfully!"
          : "Account created successfully! Please wait for admin approval.",
        user: {
          id: newUser[0].id,
          email: newUser[0].email,
          name: newUser[0].name,
          role: newUser[0].role,
          isApproved: newUser[0].isApproved
        }
      },
      { status: 201 }
    );
  } catch (error) {
    // Validation failures are the client's fault, not a server error.
    if (error instanceof ZodError) {
      return NextResponse.json(
        { error: error.errors[0]?.message ?? "Invalid registration details" },
        { status: 400 }
      );
    }
    console.error("Registration error:", error);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 }
    );
  }
}
