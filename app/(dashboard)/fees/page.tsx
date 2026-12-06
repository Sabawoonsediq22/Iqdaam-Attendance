"use client";
import { useState } from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Coins, Search, Edit, Users, Printer, Banknote } from "lucide-react";
import OfflineIndicator from "@/components/OfflineIndicator";
import { Loader } from "@/components/loader";
import { PageHeader } from "@/components/page-header";
import { StatsCard } from "@/components/stats-card";
import { EmptyState } from "@/components/empty-state";
import { SearchInput } from "@/components/filters/search-input";
import EditFeeModal from "@/components/EditFeeModal";
import { CollectPaymentDialog } from "@/components/collect-payment-dialog";
import { useQueryClient } from "@tanstack/react-query";
import { MonthFilter } from "@/components/filters/month-filter";
import { useOriginParam } from "@/hooks/use-origin";
import { ReceiptPreview, type ReceiptDetails } from "@/components/ReceiptPreview";
import type { ClassWithTeacher } from "@/lib/schema";

type FeeWithDetails = {
  id: string;
  studentId: string;
  classId: string;
  feeToBePaid: string;
  feePaid: string | null;
  discount: string | null;
  feeUnpaid: string | null;
  paymentDate: Date | null;
  createdAt: Date;
  studentName: string;
  fatherName: string;
  className: string;
  teacherName: string;
};

type FeeApiResponse = {
  id: string;
  studentId: string;
  classId: string;
  feeToBePaid: string;
  feePaid: string | null;
  discount: string | null;
  feeUnpaid: string | null;
  paymentDate: string | null;
  createdAt: string;
  studentName: string;
  fatherName: string;
  className: string;
  teacherName: string;
};

export default function FeesPage() {
  const [searchTerm, setSearchTerm] = useState("");
  const [selectedMonth, setSelectedMonth] = useState("all");
  const [selectedStatus, setSelectedStatus] = useState("all");
  const [selectedFee, setSelectedFee] = useState<FeeWithDetails | null>(null);
  const [isEditModalOpen, setIsEditModalOpen] = useState(false);
  const [receipt, setReceipt] = useState<ReceiptDetails | null>(null);
  const [receiptOpen, setReceiptOpen] = useState(false);
  const [loadingReceiptId, setLoadingReceiptId] = useState<string | null>(null);
  // Collect flow: prefilled with the row's student + class so the payment
  // lands on the right fee even when the student owes other classes too.
  const [collectOpen, setCollectOpen] = useState(false);
  const [collectTarget, setCollectTarget] = useState<{
    studentId: string;
    classId: string;
  } | null>(null);
  const queryClient = useQueryClient();
  // Student and teacher names open their profile pages; recorded for the
  // profile's back button.
  const origin = useOriginParam();

  const { data: fees = [], isLoading } = useQuery<
    FeeApiResponse[],
    Error,
    FeeWithDetails[]
  >({
    queryKey: ["/api/fees"],
    queryFn: async () => {
      const response = await fetch("/api/fees");
      if (!response.ok) {
        throw new Error("Failed to fetch fees");
      }
      return response.json();
    },
    select: (data) =>
      data.map((fee) => ({
        ...fee,
        paymentDate: fee.paymentDate ? new Date(fee.paymentDate) : null,
        createdAt: new Date(fee.createdAt),
      })),
  });

  // A fee row only carries the teacher's display name, so the class list is
  // needed to link that name to the teacher's profile (shared cache key).
  const { data: classes = [] } = useQuery<ClassWithTeacher[]>({
    queryKey: ["/api/classes"],
  });

  /** The teacher's name, linked to their profile (falls back to the fee row). */
  const renderTeacherName = (classId: string, fallback: string) => {
    const cls = classes.find((c) => c.id === classId);
    if (!cls) return fallback;
    return (
      <Link
        href={`/teachers/${cls.teacherId}${origin}`}
        className="rounded-sm outline-none transition-colors hover:text-primary focus-visible:underline"
      >
        {cls.teacher}
      </Link>
    );
  };

  /**
   * Paid/Partial/Pending badge for a fee row. `feePaid` is a decimal string
   * and "0" is truthy in JavaScript, so amounts are compared numerically —
   * the same rule the status filter and the student profile page use.
   * Partial = money was paid but a balance is still due.
   */
  const renderPaidBadge = (fee: FeeWithDetails) => {
    const paid = parseFloat(fee.feePaid || "0") > 0;
    const partial = paid && parseFloat(fee.feeUnpaid || "0") > 0;
    const label = partial ? "Partial" : paid ? "Paid" : "Pending";
    const variant = partial ? "info" : paid ? "success" : "warning";
    return (
      <Badge variant={variant} className="whitespace-nowrap">
        {label}
      </Badge>
    );
  };

  const handleEditFee = (fee: FeeWithDetails) => {
    setSelectedFee(fee);
    setIsEditModalOpen(true);
  };

  const handleCollect = (fee: FeeWithDetails) => {
    setCollectTarget({ studentId: fee.studentId, classId: fee.classId });
    setCollectOpen(true);
  };

  const handleViewReceipt = async (feeId: string) => {
    setLoadingReceiptId(feeId);
    try {
      const res = await fetch(`/api/receipts?feeId=${feeId}`);
      if (!res.ok) return;
      const data = await res.json();
      if (Array.isArray(data) && data.length > 0) {
        setReceipt(data[0]); // newest first from API
        setReceiptOpen(true);
      }
    } catch {
      // ignore
    } finally {
      setLoadingReceiptId(null);
    }
  };

  const handleFeeUpdateSuccess = async () => {
    setIsEditModalOpen(false);
    setSelectedFee(null);
    queryClient.invalidateQueries({ queryKey: ["/api/fees"] });

    // Create notification for fee update
    try {
      await fetch("/api/notifications/create", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          title: "Fee Updated",
          message: `Fee record for ${selectedFee?.studentName} has been updated successfully.`,
          type: "info",
        }),
      });
    } catch (error) {
      console.error("Failed to create notification:", error);
    }
  };

  const matchesSelectedMonth = (date: Date | null) => {
    if (selectedMonth === "all") return true;
    if (!date) return false;
    if (selectedMonth === "this-month") {
      return date.getMonth() === new Date().getMonth();
    }
    return date.getMonth() + 1 === parseInt(selectedMonth);
  };

  const filteredFees = fees.filter((fee) => {
    const matchesSearch =
      fee.studentName.toLowerCase().includes(searchTerm.toLowerCase()) ||
      fee.fatherName.toLowerCase().includes(searchTerm.toLowerCase()) ||
      fee.className.toLowerCase().includes(searchTerm.toLowerCase()) ||
      fee.teacherName.toLowerCase().includes(searchTerm.toLowerCase()) ||
      (fee.studentId?.toLowerCase().includes(searchTerm.toLowerCase()) ?? false);

    const matchesMonth = matchesSelectedMonth(fee.createdAt);

    const matchesStatus =
      selectedStatus === "all" ||
      (selectedStatus === "paid" && parseFloat(fee.feePaid || "0") > 0) ||
      (selectedStatus === "unpaid" && parseFloat(fee.feePaid || "0") === 0) ||
      (selectedStatus === "debtors" && parseFloat(fee.feeUnpaid || "0") > 0);

    return matchesSearch && matchesMonth && matchesStatus;
  });

  const currentMonthName = new Date().toLocaleString("default", {
    month: "long",
  });

  const monthLabel =
    selectedMonth === "all"
      ? "All Months"
      : selectedMonth === "this-month"
        ? currentMonthName
        : new Date(2000, parseInt(selectedMonth) - 1).toLocaleString(
            "default",
            { month: "long" }
          );

  const totalPaid = fees
    .filter((fee) => matchesSelectedMonth(fee.createdAt))
    .reduce((sum, fee) => sum + parseFloat(fee.feePaid || "0"), 0);
  const totalUnpaid = fees
    .filter((fee) => matchesSelectedMonth(fee.createdAt))
    .reduce((sum, fee) => sum + parseFloat(fee.feeUnpaid || "0"), 0);
  const paidStudentsCount = fees.filter(
    (fee) =>
      parseFloat(fee.feePaid || "0") > 0 &&
      matchesSelectedMonth(fee.paymentDate)
  ).length;

  return (
    <div className="space-y-6">
      <OfflineIndicator />

      <PageHeader description="Track and manage student fee payments" />

      {isLoading ? (
        <Loader variant="skeleton" shape="fees" className="max-w-none" />
      ) : (
        <>
        <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between rounded-lg border bg-muted/30 p-3 sm:p-4">
            <SearchInput
              value={searchTerm}
              onChange={setSearchTerm}
              placeholder="Search by name, student ID, class..."
            />
            <div className="flex items-center gap-2">
              <MonthFilter
                value={selectedMonth}
                onChange={setSelectedMonth}
              />
              <Select
                value={selectedStatus}
                onValueChange={setSelectedStatus}
              >
                <SelectTrigger className="w-full sm:w-48">
                  <SelectValue placeholder="Status" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All</SelectItem>
                  <SelectItem value="paid">Paid</SelectItem>
                  <SelectItem value="unpaid">Unpaid</SelectItem>
                  <SelectItem value="debtors">Debtors</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
          
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            <StatsCard
              title={`Students Paid (${monthLabel})`}
              value={paidStudentsCount}
              icon={Users}
              tone="info"
            />
            <StatsCard
              title={`Total Paid (${monthLabel})`}
              value={`${totalPaid.toFixed(2)} ؋`}
              icon={Coins}
              tone="success"
            />
            <StatsCard
              title={`Total Unpaid (${monthLabel})`}
              value={`${totalUnpaid.toFixed(2)} ؋`}
              icon={Coins}
              tone="warning"
            />
          </div>

          <div className="text-end mr-2">
            <Badge variant="secondary">Total {filteredFees.length} fees</Badge>
          </div>
          <div className="grid lg:grid-cols-2 gap-4">
            {filteredFees.map((fee) => (
              <Card
                key={fee.id}
                className={
                  parseFloat(fee.feeUnpaid || "0") > 0 ? "border-destructive" : ""
                }
              >
                <CardContent className="p-4 sm:p-6">
                  <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
                    <div className="space-y-2 flex-1">
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-3">
                          <h3 className="font-semibold text-base sm:text-lg">
                            <Link
                              href={`/students/${fee.studentId}${origin}`}
                              aria-label={`Open ${fee.studentName}'s profile`}
                              className="rounded-sm outline-none transition-colors hover:text-primary focus-visible:underline"
                            >
                              {fee.studentName}
                            </Link>
                          </h3>
                          <Badge
                            variant="outline"
                            className="self-start text-xs"
                          >
                            {fee.className}
                          </Badge>
                          {renderPaidBadge(fee)}
                        </div>
                        <div className="flex items-center gap-2">
                          {parseFloat(fee.feeUnpaid || "0") > 0 && (
                            <Button
                              size="sm"
                              onClick={() => handleCollect(fee)}
                              title="Collect a payment"
                            >
                              <Banknote className="h-4 w-4" />
                              <p className="hidden sm:block">Collect</p>
                            </Button>
                          )}
                          {parseFloat(fee.feePaid || "0") > 0 && (
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => handleViewReceipt(fee.id)}
                              title="View latest receipt"
                              disabled={loadingReceiptId === fee.id}
                            >
                              {loadingReceiptId === fee.id ? (
                                <>
                                  <span className="animate-spin h-4 w-4" />{" "}
                                  Loading...
                                </>
                              ) : (
                                <>
                                  <Printer className="h-4 w-4" />
                                  <p className="hidden sm:block">Receipt</p>
                                </>
                              )}
                            </Button>
                          )}
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => handleEditFee(fee)}
                          >
                            <Edit className="h-4 w-4" />
                            <p className="hidden sm:block">Edit</p>
                          </Button>
                        </div>
                      </div>
                      <p className="text-sm text-muted-foreground">
                        Father: {fee.fatherName} | Teacher:{" "}
                        {renderTeacherName(fee.classId, fee.teacherName)}
                      </p>
                      <div className="flex flex-wrap gap-2 sm:gap-4 text-sm">
                        <span className="whitespace-nowrap">
                          Fee: {fee.feeToBePaid} ؋
                        </span>
                        <span className="whitespace-nowrap">
                          Discount: {fee.discount || "0"} ؋
                        </span>
                        <span className="whitespace-nowrap">
                          Paid: {fee.feePaid || "0"} ؋
                        </span>
                        {parseFloat(fee.feeUnpaid || "0") > 0 && (
                          <span className="whitespace-nowrap text-destructive">
                            Unpaid: {fee.feeUnpaid || "0"} ؋
                          </span>
                        )}
                        {fee.paymentDate && (
                          <span className="whitespace-nowrap">
                            Paid on: {fee.paymentDate.toLocaleDateString()}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                </CardContent>
              </Card>
            ))}

            {filteredFees.length === 0 && searchTerm && (
              <div className="col-span-full">
                <EmptyState
                  icon={Search}
                  title="No fees found"
                  description="Try adjusting your search terms."
                />
              </div>
            )}

            {filteredFees.length === 0 && !searchTerm && (
              <div className="col-span-full">
                <EmptyState
                  icon={Coins}
                  title="No fee records found"
                  description="Try adjusting your filters, or add fee records to get started."
                />
              </div>
            )}
          </div>

          <EditFeeModal
            fee={selectedFee}
            isOpen={isEditModalOpen}
            onClose={() => setIsEditModalOpen(false)}
            onSuccess={handleFeeUpdateSuccess}
          />
          <CollectPaymentDialog
            open={collectOpen}
            onOpenChange={setCollectOpen}
            studentId={collectTarget?.studentId}
            classId={collectTarget?.classId}
          />
          <ReceiptPreview receipt={receipt} open={receiptOpen} onOpenChange={setReceiptOpen} />
        </>
      )}
    </div>
  );
}
