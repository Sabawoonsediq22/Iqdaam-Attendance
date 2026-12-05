import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { hasRole } from "@/lib/guard";
import { db } from "@/lib/db";
import { receipts } from "@/lib/schema";
import { eq, sql } from "drizzle-orm";

export async function POST(
  _request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  try {
    const session = await auth();
    if (!session || !(await hasRole(session, ["admin"]))) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 403 });
    }
    const [updated] = await db
      .update(receipts)
      .set({
        printCount: sql`${receipts.printCount} + 1`,
        printedAt: new Date(),
      })
      .where(eq(receipts.id, id))
      .returning();
    if (!updated) {
      return NextResponse.json({ error: "Receipt not found" }, { status: 404 });
    }
    return NextResponse.json(updated);
  } catch (error) {
    console.error("Track receipt print error:", error);
    return NextResponse.json({ error: "Failed to track print" }, { status: 500 });
  }
}
