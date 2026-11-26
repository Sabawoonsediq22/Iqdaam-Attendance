import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { roleAuditLogs, teachers, users } from "@/lib/schema";
import { eq } from "drizzle-orm";
import { auth } from "@/lib/auth";
import { hasRole } from "@/lib/guard";
import { isRole } from "@/lib/rbac";
import { isUniqueViolation } from "@/lib/pg-errors";
import { UTApi } from "uploadthing/server";
import { createNotification, notificationTemplates } from "@/lib/notifications";

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;

    const session = await auth();

    if (!session || !session.user) {
      return NextResponse.json(
        { error: "Unauthorized" },
        { status: 401 }
      );
    }

    const userId = session.user.id;

    if (userId !== id) {
      return NextResponse.json(
        { error: "Forbidden: You can only access your own data" },
        { status: 403 }
      );
    }

    const userData = await db
      .select({
        id: users.id,
        name: users.name,
        email: users.email,
        avatar: users.avatar,
        role: users.role,
        status: users.status,
        createdAt: users.createdAt,
      })
      .from(users)
      .where(eq(users.id, id))
      .limit(1);

    if (userData.length === 0) {
      return NextResponse.json(
        { error: "User not found" },
        { status: 404 }
      );
    }

    return NextResponse.json({
      user: userData[0],
    });
  } catch (error) {
    console.error("Get user error:", error);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 }
    );
  }
}

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const { avatar, name, role, teacherId } = await request.json();

    const session = await auth();

    if (!session || !session.user) {
      return NextResponse.json(
        { error: "Unauthorized" },
        { status: 401 }
      );
    }

    const userId = session.user.id;
    const isAdmin = await hasRole(session, ["admin"]);

    if (!isAdmin && userId !== id) {
      return NextResponse.json(
        { error: "Forbidden: You can only update your own profile" },
        { status: 403 }
      );
    }

    const currentUser = await db
      .select()
      .from(users)
      .where(eq(users.id, id))
      .limit(1);

    if (currentUser.length === 0) {
      return NextResponse.json(
        { error: "User not found" },
        { status: 404 }
      );
    }

    // Delete old avatar from UploadThing if it exists and is being replaced
    if (currentUser[0].avatar && avatar && currentUser[0].avatar !== avatar) {
      try {
        const utapi = new UTApi();
        const urlParts = currentUser[0].avatar.split('/');
        const fileKey = urlParts[urlParts.length - 1];

        if (fileKey) {
          await utapi.deleteFiles([fileKey]);
          console.log(`Deleted old avatar file: ${fileKey}`);
        }
      } catch (error) {
        console.error("Failed to delete old avatar from UploadThing:", error);
      }
    }

    const updateData: {
      avatar?: string;
      name?: string;
      role?: string;
      teacherId?: string | null;
    } = {};

    if (avatar !== undefined) updateData.avatar = avatar;
    if (name !== undefined) updateData.name = name;

    if (role !== undefined) {
      if (!isAdmin) {
        return NextResponse.json(
          { error: "Only admins can change roles" },
          { status: 403 }
        );
      }
      if (!isRole(role)) {
        return NextResponse.json(
          { error: "Invalid role: must be admin or teacher" },
          { status: 400 }
        );
      }
      if (id === userId) {
        return NextResponse.json(
          { error: "You cannot change your own role" },
          { status: 400 }
        );
      }

      const currentRole = currentUser[0].role;
      if (role !== currentRole) {
        if (currentRole === "admin") {
          return NextResponse.json(
            { error: "Admin accounts cannot be demoted to teacher" },
            { status: 400 }
          );
        }
        updateData.role = role;
        if (role === "admin") updateData.teacherId = null;
      }
    }

    if (teacherId !== undefined) {
      if (!isAdmin) {
        return NextResponse.json(
          { error: "Only admins can change the teacher link" },
          { status: 403 }
        );
      }
      if (teacherId !== null && typeof teacherId !== "string") {
        return NextResponse.json(
          { error: "teacherId must be a teacher id or null" },
          { status: 400 }
        );
      }

      const targetRole =
        role !== undefined && isRole(role) ? role : currentUser[0].role;
      if (teacherId !== null && targetRole === "admin") {
        return NextResponse.json(
          { error: "Admin accounts are not linked to a teacher record" },
          { status: 400 }
        );
      }

      if (typeof teacherId === "string") {
        const teacher = await db
          .select({ id: teachers.id })
          .from(teachers)
          .where(eq(teachers.id, teacherId))
          .limit(1);
        if (teacher.length === 0) {
          return NextResponse.json(
            { error: "Selected teacher no longer exists" },
            { status: 400 }
          );
        }
      }

      updateData.teacherId = teacherId;
    }

    try {
      await db
        .update(users)
        .set(updateData)
        .where(eq(users.id, id));
    } catch (error) {
      if (isUniqueViolation(error)) {
        return NextResponse.json(
          { error: "That teacher record is already linked to another account" },
          { status: 409 }
        );
      }
      throw error;
    }

    if (updateData.role !== undefined) {
      try {
        await db.insert(roleAuditLogs).values({
          actorId: session.user.id,
          actorName: session.user.name || "Unknown",
          targetId: id,
          targetName: currentUser[0].name,
          fromRole: currentUser[0].role,
          toRole: updateData.role,
        });

        const admins = await db
          .select({ id: users.id })
          .from(users)
          .where(eq(users.role, "admin"));
        const recipientIds = [...new Set([...admins.map((a) => a.id), id])];

        await createNotification(
          {
            ...notificationTemplates.roleChanged(
              currentUser[0].name,
              currentUser[0].role,
              updateData.role,
              session.user.name || "An admin"
            ),
          },
          recipientIds
        );
      } catch (error) {
        console.error("Failed to record role change:", error);
      }
    }

    return NextResponse.json({
      message: "Profile updated successfully",
      ...updateData,
    });
  } catch (error) {
    console.error("Update profile error:", error);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 }
    );
  }
}

export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;

    const session = await auth();

    if (!session || !session.user) {
      return NextResponse.json(
        { error: "Unauthorized" },
        { status: 401 }
      );
    }

    const userId = session.user.id;
    const isAdmin = await hasRole(session, ["admin"]);

    if (!isAdmin && userId !== id) {
      return NextResponse.json(
        { error: "Forbidden: You can only delete your own account" },
        { status: 403 }
      );
    }

    const user = await db
      .select()
      .from(users)
      .where(eq(users.id, id))
      .limit(1);

    if (user.length === 0) {
      return NextResponse.json(
        { error: "User not found" },
        { status: 404 }
      );
    }

    if (user[0].avatar) {
      try {
        const utapi = new UTApi();
        const urlParts = user[0].avatar.split('/');
        const fileKey = urlParts[urlParts.length - 1];

        if (fileKey) {
          await utapi.deleteFiles([fileKey]);
          console.log(`Deleted avatar file: ${fileKey}`);
        }
      } catch (error) {
        console.error("Failed to delete avatar from UploadThing:", error);
      }
    }

    await db.delete(users).where(eq(users.id, id));

    try {
      await createNotification({
        ...notificationTemplates.userDeleted(user[0].name, session.user.name),
      });
    } catch (error) {
      console.error("Failed to create notification for user deletion:", error);
    }

    return NextResponse.json({
      message: "Account deleted successfully",
    });
  } catch (error) {
    console.error("Delete account error:", error);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 }
    );
  }
}