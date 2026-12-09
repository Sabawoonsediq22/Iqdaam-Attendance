import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { hasRole } from "@/lib/guard";
import { db } from "@/lib/db";
import { fees, students, classes, teachers } from "@/lib/schema";
import { updateFeeSchema } from "@/lib/schema";
import { eq } from "drizzle-orm";
import { createNotification, notificationTemplates } from "@/lib/notifications";
import { createReceiptRecord } from "@/lib/receipts";
import { sendStudentPush } from "@/lib/push-notifications";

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

    const data = await db
      .select({
        id: fees.id,
        studentId: fees.studentId,
        classId: fees.classId,
        feeToBePaid: fees.feeToBePaid,
        feePaid: fees.feePaid,
        discount: fees.discount,
        feeUnpaid: fees.feeUnpaid,
        paymentDate: fees.paymentDate,
        createdAt: fees.createdAt,
        studentName: students.name,
        fatherName: students.fatherName,
        className: classes.name,
        teacherName: teachers.name,
      })
      .from(fees)
      .innerJoin(students, eq(fees.studentId, students.id))
      .innerJoin(classes, eq(fees.classId, classes.id))
      .innerJoin(teachers, eq(classes.teacherId, teachers.id))
      .where(eq(fees.id, id))
      .limit(1);

    if (data.length === 0) {
      return NextResponse.json({ error: "Fee not found" }, { status: 404 });
    }

    return NextResponse.json(data[0]);
  } catch (error) {
    console.error("Get fee error:", error);
    return NextResponse.json({ error: "Failed to fetch fee" }, { status: 500 });
  }
}

export async function PUT(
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

    const body = await request.json();
    const result = updateFeeSchema.safeParse(body);
    if (!result.success) {
      return NextResponse.json(
        { error: result.error.message },
        { status: 400 }
      );
    }

    // Get current fee to calculate derived values
    const currentFee = await db
      .select()
      .from(fees)
      .where(eq(fees.id, id))
      .limit(1);

    if (currentFee.length === 0) {
      return NextResponse.json({ error: "Fee not found" }, { status: 404 });
    }

    const { feeToBePaid, feePaid, discount, paymentDate } = result.data;
    const paymentMethod = (body.paymentMethod as string | undefined) || "cash";
    const notes = typeof body.notes === "string" ? body.notes : null;

    const finalFeeToBePaid =
      feeToBePaid != null && feeToBePaid !== ""
        ? parseFloat(feeToBePaid)
        : parseFloat(currentFee[0].feeToBePaid);
    const finalDiscount =
      discount != null && discount !== ""
        ? parseFloat(discount)
        : parseFloat(currentFee[0].discount || "0");
    const finalFeePaid =
      feePaid != null && feePaid !== ""
        ? parseFloat(feePaid)
        : parseFloat(currentFee[0].feePaid || "0");

    if (finalDiscount > finalFeeToBePaid) {
      return NextResponse.json(
        { error: "Discount cannot exceed the fee amount" },
        { status: 400 }
      );
    }
    if (finalFeePaid > finalFeeToBePaid - finalDiscount) {
      return NextResponse.json(
        { error: "Amount paid cannot exceed the payable amount" },
        { status: 400 }
      );
    }

    const payable = Math.max(finalFeeToBePaid - finalDiscount, 0);
    const calculatedFeeUnpaid = Math.max(payable - finalFeePaid, 0);
    const previousFeePaid = parseFloat(currentFee[0].feePaid || "0");
    const paymentDelta = finalFeePaid - previousFeePaid;

    const { updated, receipt } = await db.transaction(async (tx) => {
      const [updatedFee] = await tx
        .update(fees)
        .set({
          feeToBePaid: finalFeeToBePaid.toFixed(2),
          feePaid: finalFeePaid.toFixed(2),
          discount: finalDiscount.toFixed(2),
          feeUnpaid: calculatedFeeUnpaid.toFixed(2),
          ...(paymentDate != null && paymentDate !== "" && { paymentDate }),
        })
        .where(eq(fees.id, id))
        .returning();

      let createdReceipt = null;
      // Create receipt only when amount paid increases (new payment event)
      if (paymentDelta > 0 && session.user?.id) {
        createdReceipt = await createReceiptRecord(tx, {
          feeId: updatedFee.id,
          amountPaid: paymentDelta.toFixed(2),
          paymentMethod,
          receivedBy: session.user.id,
          notes,
        });
      }
      return { updated: updatedFee, receipt: createdReceipt };
    });

    if (!updated) {
      return NextResponse.json({ error: "Fee not found" }, { status: 404 });
    }

    // Get student and class names for notification
    const feeDetails = await db
      .select({
        studentName: students.name,
        className: classes.name,
      })
      .from(fees)
      .innerJoin(students, eq(fees.studentId, students.id))
      .innerJoin(classes, eq(fees.classId, classes.id))
      .where(eq(fees.id, id))
      .limit(1);

    if (feeDetails.length > 0) {
      await createNotification({
        ...notificationTemplates.feeUpdated(
          feeDetails[0].studentName,
          feeDetails[0].className,
          session.user.name
        ),
        entityId: id,
      });
    }

    await sendStudentPush({
      studentId: currentFee[0].studentId,
      title: "Fee updated",
      body: feeDetails[0]
        ? `Your fee for ${feeDetails[0].className} was updated. Outstanding balance: ${calculatedFeeUnpaid.toFixed(2)}.`
        : `Your fee record was updated. Outstanding balance: ${calculatedFeeUnpaid.toFixed(2)}.`,
      target: "fees",
    });

    return NextResponse.json({ ...updated, receipt });
  } catch (error) {
    console.error("Update fee error:", error);
    return NextResponse.json(
      { error: "Failed to update fee" },
      { status: 500 }
    );
  }
}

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

    const deletedFee = await db.delete(fees).where(eq(fees.id, id)).returning();

    if (deletedFee.length === 0) {
      return NextResponse.json({ error: "Fee not found" }, { status: 404 });
    }

    await sendStudentPush({
      studentId: deletedFee[0].studentId,
      title: "Fee record removed",
      body: "A fee record was removed from your account. Open Attendly to review your fees.",
      target: "fees",
    });

    return NextResponse.json({ message: "Fee deleted successfully" });
  } catch (error) {
    console.error("Delete fee error:", error);
    return NextResponse.json(
      { error: "Failed to delete fee" },
      { status: 500 }
    );
  }
}
