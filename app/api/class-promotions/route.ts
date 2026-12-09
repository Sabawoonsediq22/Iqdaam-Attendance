import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { hasRole } from "@/lib/guard";
import {
  findSeriesClassesWithoutEndDate,
  readPromotionSeries,
  savePromotionSeries,
} from "@/lib/class-promotions";
import { classPromotionSeriesSchema } from "@/lib/schema";

/**
 * GET /api/class-promotions
 * The ordered promotion series. Available to any authenticated user so the
 * class form can offer the configured names as suggestions. `steps` is empty
 * until an admin sets the series up from the Classes page.
 */
export async function GET() {
  try {
    const session = await auth();

    if (!session) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    return NextResponse.json(await readPromotionSeries());
  } catch (error) {
    console.error("Get class promotion series error:", error);
    return NextResponse.json(
      { error: "Failed to fetch the promotion series" },
      { status: 500 }
    );
  }
}

/**
 * PUT /api/class-promotions
 * Replaces the whole series (admin only). Order is significant; the cron
 * promotes each class to the next name in the list.
 */
export async function PUT(request: NextRequest) {
  try {
    const session = await auth();

    if (!session || !(await hasRole(session, ["admin"]))) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 403 });
    }

    const body = await request.json();
    const result = classPromotionSeriesSchema.safeParse(body);

    if (!result.success) {
      return NextResponse.json(
        {
          error:
            result.error.issues[0]?.message ?? "Invalid promotion series",
        },
        { status: 400 }
      );
    }

    // A class in the series is promoted by the cron, so it must have an end
    // date. Refuse to add series names that existing classes use without one.
    const missingEndDate = await findSeriesClassesWithoutEndDate(
      result.data.steps
    );

    if (missingEndDate.length > 0) {
      return NextResponse.json(
        {
          error: `Add an end date to ${missingEndDate.join(
            ", "
          )} before including ${
            missingEndDate.length === 1 ? "it" : "them"
          } in the series`,
        },
        { status: 400 }
      );
    }

    const series = await savePromotionSeries(result.data.steps);
    return NextResponse.json(series);
  } catch (error) {
    console.error("Save class promotion series error:", error);
    return NextResponse.json(
      { error: "Failed to save the promotion series" },
      { status: 500 }
    );
  }
}
