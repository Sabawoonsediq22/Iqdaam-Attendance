import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { hasRole } from "@/lib/guard";
import { db } from "@/lib/db";
import { cancelExpenseSchema, expenseAudits, expenses } from "@/lib/schema";
import { eq } from "drizzle-orm";
import { createNotification, notificationTemplates } from "@/lib/notifications";
import { buildAuditDiff, type ExpenseSnapshot } from "@/lib/finance";

/**
 * POST /api/expenses/:id/cancel
 * Cancels an expense (admin only) — the ONLY way a wrong entry is removed.
 * The row is never deleted: it becomes status='cancelled', is excluded from
 * all financial totals, and stays visible with its reason, actor, and
 * timestamp. The audit row is written in the same transaction.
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

    const [existing] = await db
      .select()
      .from(expenses)
      .where(eq(expenses.id, id))
      .limit(1);

    if (!existing) {
      return NextResponse.json({ error: "Expense not found" }, { status: 404 });
    }

    if (existing.status === "cancelled") {
      return NextResponse.json(
        { error: "This expense is already cancelled" },
        { status: 409 }
      );
    }

    const body = await request.json();
    const result = cancelExpenseSchema.safeParse(body);

    if (!result.success) {
      return NextResponse.json(
        { error: result.error.issues[0]?.message ?? "A reason is required" },
        { status: 400 }
      );
    }

    const { reason } = result.data;
    const cancelledAt = new Date();
    const beforeSnapshot: ExpenseSnapshot = {
      title: existing.title,
      amount: existing.amount,
      categoryId: existing.categoryId,
      paymentDate: existing.paymentDate,
      paymentMethod: existing.paymentMethod,
      recipient: existing.recipient,
      notes: existing.notes,
      status: existing.status,
      cancelReason: existing.cancelReason,
      cancelledAt: null,
      cancelledBy: existing.cancelledBy,
    };

    const updated = await db.transaction(async (tx) => {
      const [row] = await tx
        .update(expenses)
        .set({
          status: "cancelled",
          cancelledBy: session.user.id,
          cancelledAt,
          cancelReason: reason,
          updatedAt: cancelledAt,
        })
        .where(eq(expenses.id, id))
        .returning();

      const diff = buildAuditDiff(beforeSnapshot, {
        ...beforeSnapshot,
        status: "cancelled",
        cancelReason: reason,
        cancelledAt: cancelledAt.toISOString(),
        cancelledBy: session.user.id,
      });

      await tx.insert(expenseAudits).values({
        expenseId: row.id,
        action: "cancelled",
        changedBy: session.user.id,
        before: diff.before,
        after: diff.after,
        note: reason,
      });

      return row;
    });

    // Notify all admins (best-effort, after the transaction).
    try {
      await createNotification({
        ...notificationTemplates.expenseCancelled(
          updated.title,
          reason,
          session.user.name
        ),
        entityId: updated.id,
      });
    } catch (error) {
      console.error(
        "Failed to create notification for expense cancellation:",
        error
      );
    }

    return NextResponse.json(updated);
  } catch (error) {
    console.error("Cancel expense error:", error);
    return NextResponse.json(
      { error: "Failed to cancel expense" },
      { status: 500 }
    );
  }
}
