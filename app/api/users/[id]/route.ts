import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { roleAuditLogs, teachers, users } from "@/lib/schema";
import { and, eq, ne } from "drizzle-orm";
import { auth } from "@/lib/auth"; // <-- IMPORTANT for NextAuth v5
import { hasRole } from "@/lib/guard";
import { isRole } from "@/lib/rbac";
import { isUniqueViolation } from "@/lib/pg-errors";
import { UTApi } from "uploadthing/server";
import { hash, compare } from "bcryptjs";
import { createNotification, notificationTemplates } from "@/lib/notifications";

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;

    // Get the currently logged-in user from NextAuth (v5)
    const session = await auth();

    if (!session || !session.user) {
      return NextResponse.json(
        { error: "Unauthorized" },
        { status: 401 }
      );
    }

    const userId = session.user.id;

    // Prevent accessing other users' data
    if (userId !== id) {
      return NextResponse.json(
        { error: "Forbidden: You can only access your own data" },
        { status: 403 }
      );
    }

    // Get user data from database
    const userData = await db
      .select({
        id: users.id,
        name: users.name,
        email: users.email,
        avatar: users.avatar,
        role: users.role,
        isApproved: users.isApproved,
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
    const { avatar, name, currentPassword, newPassword, role, teacherId } =
      await request.json();

    // Get the currently logged-in user from NextAuth (v5)
    const session = await auth();

    if (!session || !session.user) {
      return NextResponse.json(
        { error: "Unauthorized" },
        { status: 401 }
      );
    }

    const userId = session.user.id;
    // Admins may update anyone, others only themselves. The role is re-read
    // from the database so a just-demoted admin can't keep acting on a stale
    // token until their JWT expires.
    const isAdmin = await hasRole(session, ["admin"]);

    // Allow admins to update any user, others can only update themselves
    if (!isAdmin && userId !== id) {
      return NextResponse.json(
        { error: "Forbidden: You can only update your own profile" },
        { status: 403 }
      );
    }

    // Get current user data to check for old avatar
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
        // Extract file key from UploadThing URL
        // URL format: https://utfs.io/f/{fileKey}
        const urlParts = currentUser[0].avatar.split('/');
        const fileKey = urlParts[urlParts.length - 1];

        if (fileKey) {
          await utapi.deleteFiles([fileKey]);
          console.log(`Deleted old avatar file: ${fileKey}`);
        }
      } catch (error) {
        console.error("Failed to delete old avatar from UploadThing:", error);
        // Continue with update even if old avatar deletion fails
      }
    }

    // Prepare update data
    const updateData: {
      avatar?: string;
      name?: string;
      password?: string;
      role?: string;
      teacherId?: string | null;
    } = {};

    // Handle password change
    if (currentPassword && newPassword) {
      if (typeof newPassword !== "string" || newPassword.length < 6) {
        return NextResponse.json(
          { error: "New password must be at least 6 characters" },
          { status: 400 }
        );
      }

      if (!currentUser[0].password) {
        return NextResponse.json(
          { error: "Current password not found" },
          { status: 400 }
        );
      }

      const isCurrentPasswordValid = await compare(currentPassword, currentUser[0].password);
      if (!isCurrentPasswordValid) {
        return NextResponse.json(
          { error: "Current password is incorrect" },
          { status: 400 }
        );
      }

      // Hash the new password
      const hashedNewPassword = await hash(newPassword, 12);
      updateData.password = hashedNewPassword;
    }

    if (avatar !== undefined) updateData.avatar = avatar;
    if (name !== undefined) updateData.name = name;

    // Role changes are admin-only, validated against the closed set of roles,
    // and can never be applied to your own account (no self-promotion, no
    // accidental self-lockout). Demoting the last admin is refused outright —
    // otherwise the instance could end up with nobody able to promote anyone.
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
          const otherAdmins = await db
            .select({ id: users.id })
            .from(users)
            .where(and(eq(users.role, "admin"), ne(users.id, id)))
            .limit(1);
          if (otherAdmins.length === 0) {
            return NextResponse.json(
              { error: "Cannot demote the last admin" },
              { status: 400 }
            );
          }
        }
        updateData.role = role;
        // Admins carry no roster record: promotion drops the link so the
        // record is free for the teacher account that should hold it.
        if (role === "admin") updateData.teacherId = null;
      }
    }

    // Teacher link management: an admin links an account to a roster record
    // (or clears the link with null) so server-side class scoping knows which
    // classes the account may touch. The id is validated against the roster
    // here — the client never writes the FK unchecked.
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

      // Effective role after this request: linking and promotion must not
      // contradict each other in the same payload.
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

    // Update the user
    try {
      await db
        .update(users)
        .set(updateData)
        .where(eq(users.id, id));
    } catch (error) {
      // users_teacher_id_unique_idx: the roster record is already linked to
      // another account (one account per teacher).
      if (isUniqueViolation(error)) {
        return NextResponse.json(
          { error: "That teacher record is already linked to another account" },
          { status: 409 }
        );
      }
      throw error;
    }

    // Append-only audit trail for the role change, plus a notification to
    // every admin and to the user affected. Failures here never fail the
    // update itself — the role change is already committed.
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

    // The response mirrors what changed — minus the password hash, which
    // must never leave the server even for the account that owns it.
    const changedFields: typeof updateData = { ...updateData };
    delete changedFields.password;

    return NextResponse.json({
      message: "Profile updated successfully",
      ...changedFields,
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

    // Get the currently logged-in user from NextAuth (v5)
    const session = await auth();

    if (!session || !session.user) {
      return NextResponse.json(
        { error: "Unauthorized" },
        { status: 401 }
      );
    }

    const userId = session.user.id;
    // Fresh role read: a demoted admin must not be able to delete accounts
    // with a token issued before the demotion.
    const isAdmin = await hasRole(session, ["admin"]);

    // Allow admins to delete any user, or users to delete themselves
    if (!isAdmin && userId !== id) {
      return NextResponse.json(
        { error: "Forbidden: You can only delete your own account" },
        { status: 403 }
      );
    }

    // Check if the user exists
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

    // Delete avatar from UploadThing if it exists
    if (user[0].avatar) {
      try {
        const utapi = new UTApi();
        // Extract file key from UploadThing URL
        // URL format: https://utfs.io/f/{fileKey}
        const urlParts = user[0].avatar.split('/');
        const fileKey = urlParts[urlParts.length - 1];

        if (fileKey) {
          await utapi.deleteFiles([fileKey]);
          console.log(`Deleted avatar file: ${fileKey}`);
        }
      } catch (error) {
        console.error("Failed to delete avatar from UploadThing:", error);
        // Continue with user deletion even if avatar deletion fails
      }
    }

    // Delete the user
    await db.delete(users).where(eq(users.id, id));

    // Create notification for user deletion
    try {
      await createNotification({
        ...notificationTemplates.userDeleted(user[0].name, session.user.name),
      });
    } catch (error) {
      console.error("Failed to create notification for user deletion:", error);
    }

    // NextAuth v5 automatically removes the session when the user is deleted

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
