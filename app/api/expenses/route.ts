import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { hasRole } from "@/lib/guard";
import { db } from "@/lib/db";
import {
  expenseAttachments,
  expenseAudits,
  expenseCategories,
  expenses,
  insertExpenseSchema,
  users,
} from "@/lib/schema";
import {
  and,
  asc,
  count,
  desc,
  eq,
  getTableColumns,
  gte,
  ilike,
  lte,
  or,
  sql,
  type SQL,
} from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { createNotification, notificationTemplates } from "@/lib/notifications";
import { buildAuditDiff, findRecentDuplicate } from "@/lib/finance";
import type { ExpenseSnapshot } from "@/lib/finance";

const recorder = alias(users, "expense_recorder");
const canceller = alias(users, "expense_canceller");

/**
 * Joined row shape shared by the list and detail endpoints.
 */
const expenseColumns = {
  ...getTableColumns(expenses),
  category: { id: expenseCategories.id, name: expenseCategories.name },
  recordedByName: recorder.name,
  cancelledByName: canceller.name,
  attachmentCount:
    sql<number>`(select count(*)::int from ${expenseAttachments} where ${expenseAttachments.expenseId} = ${expenses.id})`.as(
      "attachment_count"
    ),
};

/**
 * GET /api/expenses
 * Server-side filtering, sorting, and pagination (admin only).
 *
 * Query params: search, categoryId, status, paymentMethod, dateFrom, dateTo,
 * minAmount, maxAmount, sort (paymentDate|amount|createdAt), order, page,
 * pageSize. Returns { data, total, page, pageSize } — total respects all
 * filters so pagination math is exact.
 */
export async function GET(request: NextRequest) {
  try {
    const session = await auth();

    if (!session || !(await hasRole(session, ["admin"]))) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 403 });
    }

    const params = request.nextUrl.searchParams;
    const conditions: SQL[] = [];

    const search = params.get("search")?.trim();
    if (search) {
      const pattern = `%${search}%`;
      conditions.push(
        or(
          ilike(expenses.title, pattern),
          ilike(expenses.recipient, pattern),
          ilike(expenses.notes, pattern)
        ) as SQL
      );
    }

    const categoryId = params.get("categoryId");
    if (categoryId) conditions.push(eq(expenses.categoryId, categoryId));

    const status = params.get("status");
    if (status) conditions.push(eq(expenses.status, status));

    const paymentMethod = params.get("paymentMethod");
    if (paymentMethod) conditions.push(eq(expenses.paymentMethod, paymentMethod));

    const dateFrom = params.get("dateFrom");
    if (dateFrom) conditions.push(gte(expenses.paymentDate, dateFrom));

    const dateTo = params.get("dateTo");
    if (dateTo) conditions.push(lte(expenses.paymentDate, dateTo));

    const minAmount = params.get("minAmount");
    if (minAmount) conditions.push(gte(expenses.amount, minAmount));

    const maxAmount = params.get("maxAmount");
    if (maxAmount) conditions.push(lte(expenses.amount, maxAmount));

    const where = conditions.length > 0 ? and(...conditions) : undefined;

    // Sorting: whitelist the column, never pass raw client input.
    const sortColumn =
      params.get("sort") === "amount"
        ? expenses.amount
        : params.get("sort") === "createdAt"
          ? expenses.createdAt
          : expenses.paymentDate;
    const order = params.get("order") === "asc" ? asc : desc;

    const page = Math.max(1, parseInt(params.get("page") ?? "1", 10) || 1);
    const pageSize = Math.min(
      100,
      Math.max(1, parseInt(params.get("pageSize") ?? "20", 10) || 20)
    );

    const [totalRows, data] = await Promise.all([
      db.select({ total: count() }).from(expenses).where(where),
      db
        .select(expenseColumns)
        .from(expenses)
        .innerJoin(
          expenseCategories,
          eq(expenses.categoryId, expenseCategories.id)
        )
        .innerJoin(recorder, eq(expenses.recordedBy, recorder.id))
        .leftJoin(canceller, eq(expenses.cancelledBy, canceller.id))
        .where(where)
        .orderBy(order(sortColumn))
        .limit(pageSize)
        .offset((page - 1) * pageSize),
    ]);

    return NextResponse.json({
      data,
      total: totalRows[0]?.total ?? 0,
      page,
      pageSize,
    });
  } catch (error) {
    console.error("Get expenses error:", error);
    return NextResponse.json(
      { error: "Failed to fetch expenses" },
      { status: 500 }
    );
  }
}

/**
 * POST /api/expenses
 * Records an expense (admin only). The recorder is the authenticated user —
 * never taken from the body. Includes a two-step duplicate guard (R-9): a
 * possible duplicate answers 409 with the match, and the client can confirm
 * and re-submit with confirmDuplicate — legitimate repeated expenses are
 * never silently blocked. The audit row is written in the same transaction
 * as the expense.
 */
export async function POST(request: NextRequest) {
  try {
    const session = await auth();

    if (!session || !(await hasRole(session, ["admin"]))) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 403 });
    }

    const body = await request.json();
    const result = insertExpenseSchema.safeParse(body);

    if (!result.success) {
      return NextResponse.json(
        { error: result.error.issues[0]?.message ?? "Invalid expense data" },
        { status: 400 }
      );
    }

    const { confirmDuplicate, ...data } = result.data;

    // Category must exist and be active (inactive categories are hidden from
    // the form; a stale form submission must not create the expense anyway).
    const category = await db
      .select({ id: expenseCategories.id, isActive: expenseCategories.isActive })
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

    // Duplicate guard (see findRecentDuplicate): same title + amount +
    // category + payment date by the same user within 24h.
    const recent = await db
      .select({
        id: expenses.id,
        title: expenses.title,
        amount: expenses.amount,
        categoryId: expenses.categoryId,
        paymentDate: expenses.paymentDate,
        recordedBy: expenses.recordedBy,
        createdAt: expenses.createdAt,
      })
      .from(expenses)
      .where(
        and(
          eq(expenses.recordedBy, session.user.id),
          sql`${expenses.createdAt} > now() - interval '24 hours'`
        )
      );

    const duplicate = findRecentDuplicate(
      {
        title: data.title,
        amount: data.amount,
        categoryId: data.categoryId,
        paymentDate: data.paymentDate,
        recordedById: session.user.id,
      },
      recent
    );

    if (duplicate && !confirmDuplicate) {
      return NextResponse.json(
        {
          error:
            "Possible duplicate: an expense with the same title, amount, category, and payment date was recorded recently.",
          duplicate,
        },
        { status: 409 }
      );
    }

    // Normalize empty optional strings to NULL (form convention).
    const values = {
      ...data,
      recipient: data.recipient || null,
      notes: data.notes || null,
      recordedBy: session.user.id,
    };

    const created = await db.transaction(async (tx) => {
      const [row] = await tx.insert(expenses).values(values).returning();

      const diff = buildAuditDiff(null, auditSnapshot(row));

      await tx.insert(expenseAudits).values({
        expenseId: row.id,
        action: "created",
        changedBy: session.user.id,
        before: diff.before,
        after: diff.after,
        note: null,
      });

      return row;
    });

    // Joined row for the response so the client gets display names.
    const [joined] = await db
      .select(expenseColumns)
      .from(expenses)
      .innerJoin(
        expenseCategories,
        eq(expenses.categoryId, expenseCategories.id)
      )
      .innerJoin(recorder, eq(expenses.recordedBy, recorder.id))
      .leftJoin(canceller, eq(expenses.cancelledBy, canceller.id))
      .where(eq(expenses.id, created.id));

    // Notify all admins (best-effort, after the transaction).
    try {
      const adminUsers = await db
        .select({ id: users.id })
        .from(users)
        .where(eq(users.role, "admin"));

      await createNotification(
        {
          ...notificationTemplates.expenseRecorded(
            created.title,
            created.amount,
            session.user.name
          ),
          entityId: created.id,
        },
        adminUsers.map((user) => user.id)
      );
    } catch (error) {
      console.error("Failed to create notification for expense creation:", error);
    }

    return NextResponse.json(joined ?? created, { status: 201 });
  } catch (error) {
    console.error("Create expense error:", error);
    return NextResponse.json(
      { error: "Failed to create expense" },
      { status: 500 }
    );
  }
}

/**
 * Audit-snapshot fields for an expense row (timestamps stringified so the
 * JSONB snapshots stay stable and comparable).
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
