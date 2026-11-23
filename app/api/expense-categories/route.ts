import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { hasRole } from "@/lib/guard";
import { db } from "@/lib/db";
import {
  expenseCategories,
  expenses,
  insertExpenseCategorySchema,
} from "@/lib/schema";
import { asc, count, eq, sql } from "drizzle-orm";
import { isUniqueViolation } from "@/lib/pg-errors";

/**
 * GET /api/expense-categories
 * Lists all expense categories (including inactive ones — historical data
 * must stay resolvable), each with the number of expenses referencing it.
 * `?activeOnly=true` narrows to active categories (used by the create form).
 * Admin only: financial data is admin-scoped everywhere in Attendly.
 */
export async function GET(request: NextRequest) {
  try {
    const session = await auth();

    if (!session || !(await hasRole(session, ["admin"]))) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 403 });
    }

    const activeOnly =
      request.nextUrl.searchParams.get("activeOnly") === "true";

    const query = db
      .select({
        id: expenseCategories.id,
        name: expenseCategories.name,
        description: expenseCategories.description,
        isActive: expenseCategories.isActive,
        createdAt: expenseCategories.createdAt,
        updatedAt: expenseCategories.updatedAt,
        expenseCount: count(expenses.id),
      })
      .from(expenseCategories)
      .leftJoin(expenses, eq(expenses.categoryId, expenseCategories.id))
      .groupBy(expenseCategories.id)
      .orderBy(asc(expenseCategories.name));

    const result = activeOnly
      ? await query.where(eq(expenseCategories.isActive, true))
      : await query;

    return NextResponse.json(result);
  } catch (error) {
    console.error("Get expense categories error:", error);
    return NextResponse.json(
      { error: "Failed to fetch expense categories" },
      { status: 500 }
    );
  }
}

/**
 * POST /api/expense-categories
 * Creates a category (admin only). Names are unique case-insensitively.
 */
export async function POST(request: NextRequest) {
  try {
    const session = await auth();

    if (!session || !(await hasRole(session, ["admin"]))) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 403 });
    }

    const body = await request.json();
    const result = insertExpenseCategorySchema.safeParse(body);

    if (!result.success) {
      return NextResponse.json(
        { error: result.error.issues[0]?.message ?? "Invalid category data" },
        { status: 400 }
      );
    }

    const name = result.data.name;

    // Friendly duplicate check before hitting the unique constraint.
    const nameDupe = await db
      .select({ id: expenseCategories.id })
      .from(expenseCategories)
      .where(sql`lower(${expenseCategories.name}) = lower(${name})`)
      .limit(1);

    if (nameDupe.length > 0) {
      return NextResponse.json(
        { error: `A category named "${name}" already exists` },
        { status: 409 }
      );
    }

    const created = await db
      .insert(expenseCategories)
      .values({
        ...result.data,
        description: result.data.description || null,
      })
      .returning();

    return NextResponse.json(created[0], { status: 201 });
  } catch (error) {
    // Backstop for race conditions on the unique constraint.
    if (isUniqueViolation(error)) {
      return NextResponse.json(
        { error: "A category with this name already exists" },
        { status: 409 }
      );
    }
    console.error("Create expense category error:", error);
    return NextResponse.json(
      { error: "Failed to create expense category" },
      { status: 500 }
    );
  }
}
