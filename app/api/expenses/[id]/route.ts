import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { hasRole } from "@/lib/guard";
import { db } from "@/lib/db";
import {
  expenseAttachments,
  expenseAudits,
  expenseCategories,
  expenses,
  updateExpenseSchema,
  users,
} from "@/lib/schema";
import { asc, desc, eq, getTableColumns } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { createNotification, notificationTemplates } from "@/lib/notifications";
import { buildAuditDiff, type ExpenseSnapshot } from "@/lib/finance";

const recorder = alias(users, "expense_recorder");
const canceller = alias(users, "expense_canceller");
const editor = alias(users, "expense_editor");

/**
 * GET /api/expenses/:id
 * Full detail (admin only): the expense with joined display names, its
 * attachments, and its complete audit trail (who changed what, when).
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

    const [expense] = await db
      .select({
        ...getTableColumns(expenses),
        category: { id: expenseCategories.id, name: expenseCategories.name },
        recordedByName: recorder.name,
        cancelledByName: canceller.name,
      })
      .from(expenses)
      .innerJoin(
        expenseCategories,
        eq(expenses.categoryId, expenseCategories.id)
      )
      .innerJoin(recorder, eq(expenses.recordedBy, recorder.id))
      .leftJoin(canceller, eq(expenses.cancelledBy, canceller.id))
      .where(eq(expenses.id, id));

    if (!expense) {
      return NextResponse.json({ error: "Expense not found" }, { status: 404 });
    }

    const [attachments, auditTrail] = await Promise.all([
      db
        .select({
          id: expenseAttachments.id,
          url: expenseAttachments.url,
          name: expenseAttachments.name,
          size: expenseAttachments.size,
          uploadedBy: expenseAttachments.uploadedBy,
          uploadedByName: editor.name,
          createdAt: expenseAttachments.createdAt,
        })
        .from(expenseAttachments)
        .innerJoin(editor, eq(expenseAttachments.uploadedBy, editor.id))
        .where(eq(expenseAttachments.expenseId, id))
        .orderBy(asc(expenseAttachments.createdAt)),
      db
        .select({
          id: expenseAudits.id,
          action: expenseAudits.action,
          changedBy: expenseAudits.changedBy,
          changedByName: editor.name,
          changedAt: expenseAudits.changedAt,
          before: expenseAudits.before,
          after: expenseAudits.after,
          note: expenseAudits.note,
        })
        .from(expenseAudits)
        .innerJoin(editor, eq(expenseAudits.changedBy, editor.id))
        .where(eq(expenseAudits.expenseId, id))
        .orderBy(desc(expenseAudits.changedAt)),
    ]);

    return NextResponse.json({ ...expense, attachments, auditTrail });
  } catch (error) {
    console.error("Get expense error:", error);
    return NextResponse.json(
      { error: "Failed to fetch expense" },
      { status: 500 }
    );
  }
}

/**
 * PATCH /api/expenses/:id
 * Partially updates an expense (admin only) — only while it is still
 * `recorded`; cancelled expenses are frozen so their history stays
 * trustworthy. Writes an audit row with real before/after values in the same
 * transaction as the update. No DELETE handler exists here: wrong expenses
 * are cancelled, never deleted (see /cancel).
 */
export async function PATCH(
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

    if (existing.status !== "recorded") {
      return NextResponse.json(
        { error: "Cancelled expenses cannot be edited" },
        { status: 409 }
      );
    }

    const body = await request.json();
    const result = updateExpenseSchema.safeParse(body);

    if (!result.success) {
      return NextResponse.json(
        { error: result.error.issues[0]?.message ?? "Invalid expense data" },
        { status: 400 }
      );
    }

    const data = { ...result.data };
    if ("recipient" in data) data.recipient = data.recipient || null;
    if ("notes" in data) data.notes = data.notes || null;

    // If the category is being changed, the new one must exist and be active.
    if (data.categoryId && data.categoryId !== existing.categoryId) {
      const category = await db
        .select({ isActive: expenseCategories.isActive })
        .from(expenseCategories)
        .where(eq(expenseCategories.id, data.categoryId))
        .limit(1);

      if (category.length === 0) {
        return NextResponse.json(
          { error: "Selected category does not exist" },
          { status: 400 }
        );
      }
      if (!category[0].isActive) {
        return NextResponse.json(
          { error: "This category is inactive. Activate it first." },
          { status: 409 }
        );
      }
    }

    const beforeSnapshot = auditSnapshot(existing);

    const updated = await db.transaction(async (tx) => {
      const [row] = await tx
        .update(expenses)
        .set({ ...data, updatedAt: new Date() })
        .where(eq(expenses.id, id))
        .returning();

      const diff = buildAuditDiff(beforeSnapshot, auditSnapshot(row));

      await tx.insert(expenseAudits).values({
        expenseId: row.id,
        action: "updated",
        changedBy: session.user.id,
        before: diff.before,
        after: diff.after,
        note: null,
      });

      return row;
    });

    // Notify all admins (best-effort, after the transaction).
    try {
      await createNotification({
        ...notificationTemplates.expenseUpdated(
          updated.title,
          session.user.name
        ),
        entityId: updated.id,
      });
    } catch (error) {
      console.error("Failed to create notification for expense update:", error);
    }

    return NextResponse.json(updated);
  } catch (error) {
    console.error("Update expense error:", error);
    return NextResponse.json(
      { error: "Failed to update expense" },
      { status: 500 }
    );
  }
}

/**
 * Audit-snapshot fields for an expense row (timestamps stringified so the
 * JSONB snapshots stay stable and comparable). Shared shape with
 * app/api/expenses/route.ts.
 */
function auditSnapshot(row: typeof expenses.$inferSelect): ExpenseSnapshot {
  return {
    title: row.title,
    amount: row.amount,
    categoryId: row.categoryId,
    paymentDate: row.paymentDate,
    paymentMethod: row.paymentMethod,
    recipient: row.recipient,
    notes: row.notes,
    status: row.status,
    cancelReason: row.cancelReason,
    cancelledAt: row.cancelledAt ? row.cancelledAt.toISOString() : null,
    cancelledBy: row.cancelledBy,
  };
}
