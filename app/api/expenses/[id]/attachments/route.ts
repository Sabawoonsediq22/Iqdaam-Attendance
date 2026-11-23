import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { hasRole } from "@/lib/guard";
import { db } from "@/lib/db";
import { expenseAttachments, expenses } from "@/lib/schema";
import { and, asc, eq } from "drizzle-orm";
import { avatarFileKeyFromUrl } from "@/lib/avatar-storage";
import { UTApi } from "uploadthing/server";
import { z } from "zod";

/** Attachment files live on UploadThing — reject anything else up front. */
function isUploadThingUrl(url: string): boolean {
  try {
    const { hostname } = new URL(url);
    return hostname === "utfs.io" || hostname.endsWith(".utfs.io");
  } catch {
    return false;
  }
}

const registerAttachmentSchema = z.object({
  url: z.string().url("A valid file URL is required"),
  name: z.string().trim().min(1, "File name is required").max(255),
  size: z.number().int().nonnegative().optional().nullable(),
});

/**
 * POST /api/expenses/:id/attachments
 * Registers an already-uploaded UploadThing file (image/PDF) against an
 * expense (admin only). The URL is host-validated so arbitrary external
 * links can never be stored. Cancelled expenses are frozen — no new
 * attachments (existing ones stay viewable, history is preserved).
 */
export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { params } = context;
  const { id } = await params;

  try {
    const session = await auth();

    if (!session || !(await hasRole(session, ["admin"]))) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 403 });
    }

    const [expense] = await db
      .select({ id: expenses.id, status: expenses.status })
      .from(expenses)
      .where(eq(expenses.id, id))
      .limit(1);

    if (!expense) {
      return NextResponse.json({ error: "Expense not found" }, { status: 404 });
    }

    if (expense.status === "cancelled") {
      return NextResponse.json(
        { error: "Attachments cannot be added to a cancelled expense" },
        { status: 409 }
      );
    }

    const body = await request.json();
    const result = registerAttachmentSchema.safeParse(body);

    if (!result.success) {
      return NextResponse.json(
        { error: result.error.issues[0]?.message ?? "Invalid attachment data" },
        { status: 400 }
      );
    }

    if (!isUploadThingUrl(result.data.url)) {
      return NextResponse.json(
        { error: "Attachments must be UploadThing files" },
        { status: 400 }
      );
    }

    const [attachment] = await db
      .insert(expenseAttachments)
      .values({
        expenseId: id,
        url: result.data.url,
        name: result.data.name,
        size: result.data.size ?? null,
        uploadedBy: session.user.id,
      })
      .returning();

    return NextResponse.json(attachment, { status: 201 });
  } catch (error) {
    console.error("Register expense attachment error:", error);
    return NextResponse.json(
      { error: "Failed to register attachment" },
      { status: 500 }
    );
  }
}

/**
 * GET /api/expenses/:id/attachments
 * Lists the attachments for an expense (admin only).
 */
export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { params } = context;
  const { id } = await params;

  try {
    const session = await auth();

    if (!session || !(await hasRole(session, ["admin"]))) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 403 });
    }

    const attachments = await db
      .select()
      .from(expenseAttachments)
      .where(eq(expenseAttachments.expenseId, id))
      .orderBy(asc(expenseAttachments.createdAt));

    return NextResponse.json(attachments);
  } catch (error) {
    console.error("List expense attachments error:", error);
    return NextResponse.json(
      { error: "Failed to fetch attachments" },
      { status: 500 }
    );
  }
}

/**
 * DELETE /api/expenses/:id/attachments?attachmentId=...
 * Detaches an attachment (admin only): the row is removed and the stored
 * file is deleted best-effort, mirroring the avatar cleanup pattern.
 */
export async function DELETE(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { params } = context;
  const { id } = await params;

  try {
    const session = await auth();

    if (!session || !(await hasRole(session, ["admin"]))) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 403 });
    }

    const attachmentId = request.nextUrl.searchParams.get("attachmentId");
    if (!attachmentId) {
      return NextResponse.json(
        { error: "attachmentId is required" },
        { status: 400 }
      );
    }

    const [attachment] = await db
      .select()
      .from(expenseAttachments)
      .where(
        and(
          eq(expenseAttachments.id, attachmentId),
          eq(expenseAttachments.expenseId, id)
        )
      )
      .limit(1);

    if (!attachment) {
      return NextResponse.json(
        { error: "Attachment not found" },
        { status: 404 }
      );
    }

    await db
      .delete(expenseAttachments)
      .where(eq(expenseAttachments.id, attachmentId));

    // Best-effort storage cleanup — a missing file beats a half-deleted row.
    const fileKey = avatarFileKeyFromUrl(attachment.url);
    if (fileKey) {
      try {
        await new UTApi().deleteFiles([fileKey]);
      } catch (storageError) {
        console.error("Failed to delete attachment file:", storageError);
      }
    }

    return new Response(null, { status: 204 });
  } catch (error) {
    console.error("Delete expense attachment error:", error);
    return NextResponse.json(
      { error: "Failed to delete attachment" },
      { status: 500 }
    );
  }
}
