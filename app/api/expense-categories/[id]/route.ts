import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { hasRole } from "@/lib/guard";
import { db } from "@/lib/db";
import {
  expenseCategories,
  expenses,
  updateExpenseCategorySchema,
} from "@/lib/schema";
import { count, eq, sql } from "drizzle-orm";
import { isUniqueViolation } from "@/lib/pg-errors";

/**
 * PATCH /api/expense-categories/:id
 * Partially updates a category (admin only): rename, description, or the
 * isActive toggle. Renames propagate to all historical expenses on purpose —
 * the category row is the single source of truth (no snapshot copies).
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

    const existing = await db
      .select()
      .from(expenseCategories)
      .where(eq(expenseCategories.id, id))
      .limit(1);

    if (existing.length === 0) {
      return NextResponse.json(
        { error: "Expense category not found" },
        { status: 404 }
      );
    }

    const body = await request.json();
    const result = updateExpenseCategorySchema.safeParse(body);

    if (!result.success) {
      return NextResponse.json(
        { error: result.error.issues[0]?.message ?? "Invalid category data" },
        { status: 400 }
      );
    }

    const data = { ...result.data };
    if ("description" in data) {
      data.description = data.description || null;
    }

    // Friendly duplicate check (excluding this category).
    if (data.name !== undefined) {
      const nameDupe = await db
        .select({ id: expenseCategories.id })
        .from(expenseCategories)
        .where(
          sql`lower(${expenseCategories.name}) = lower(${data.name}) AND ${expenseCategories.id} <> ${id}`
        )
        .limit(1);

      if (nameDupe.length > 0) {
        return NextResponse.json(
          { error: `A category named "${data.name}" already exists` },
          { status: 409 }
        );
      }
    }

    const updated = await db
      .update(expenseCategories)
      .set({ ...data, updatedAt: new Date() })
      .where(eq(expenseCategories.id, id))
      .returning();

    return NextResponse.json(updated[0]);
  } catch (error) {
    if (isUniqueViolation(error)) {
      return NextResponse.json(
        { error: "A category with this name already exists" },
        { status: 409 }
      );
    }
    console.error("Update expense category error:", error);
    return NextResponse.json(
      { error: "Failed to update expense category" },
      { status: 500 }
    );
  }
}

/**
 * DELETE /api/expense-categories/:id
 * Deletes a category (admin only) — but ONLY when no expense references it.
 * Categories with expenses are financial configuration: deactivate instead,
 * so report history always resolves.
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

    const existing = await db
      .select()
      .from(expenseCategories)
      .where(eq(expenseCategories.id, id))
      .limit(1);

    if (existing.length === 0) {
      return NextResponse.json(
        { error: "Expense category not found" },
        { status: 404 }
      );
    }

    const usage = await db
      .select({ expenseCount: count(expenses.id) })
      .from(expenses)
      .where(eq(expenses.categoryId, id));

    if ((usage[0]?.expenseCount ?? 0) > 0) {
      return NextResponse.json(
        {
          error:
            "This category has expenses. Deactivate it instead of deleting it, so expense history stays intact.",
        },
        { status: 409 }
      );
    }

    await db.delete(expenseCategories).where(eq(expenseCategories.id, id));

    return new Response(null, { status: 204 });
  } catch (error) {
    console.error("Delete expense category error:", error);
    return NextResponse.json(
      { error: "Failed to delete expense category" },
      { status: 500 }
    );
  }
}
