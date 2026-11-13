"use client";

import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { ScrollArea } from "@/components/ui/scroll-area";
import {
  Banknote,
  Building2,
  Coins,
  Eye,
  Pencil,
  Plus,
  Scale,
  Search,
  Tags,
  TrendingDown,
  Wallet,
  X,
  XCircle,
} from "lucide-react";
import OfflineIndicator from "@/components/OfflineIndicator";
import { Loader } from "@/components/loader";
import { PageHeader } from "@/components/page-header";
import { StatsCard } from "@/components/stats-card";
import { EmptyState } from "@/components/empty-state";
import { SearchInput } from "@/components/filters/search-input";
import { MonthFilter } from "@/components/filters/month-filter";
import {
  ExpenseFormDialog,
} from "@/components/expenses/expense-form-dialog";
import {
  ExpenseDetailDialog,
  type ExpenseDetail,
} from "@/components/expenses/expense-detail-dialog";
import { ExpenseCancelDialog } from "@/components/expenses/expense-cancel-dialog";
import { CategoryManagerDialog } from "@/components/expenses/category-manager-dialog";
import { ExpensePagination } from "@/components/expenses/expense-pagination";
import { useExpenses, type ExpenseFilters, type ExpenseWithDetails } from "@/hooks/use-expenses";
import { useExpenseCategories } from "@/hooks/use-expense-categories";
import type { FinancialSummary } from "@/lib/finance";
import { formatAFN } from "@/lib/utils";
import { formatIsoDate, toIsoDate, todayIsoDate } from "@/lib/dates";

const PAGE_SIZE = 20;

const METHOD_LABELS: Record<string, string> = {
  cash: "Cash",
  bank_transfer: "Bank Transfer",
  card: "Card",
  online: "Online",
  other: "Other",
};

/** MonthFilter value → an explicit date range for the server-side filter. */
function monthRange(month: string): { dateFrom?: string; dateTo?: string } {
  const now = new Date();
  if (month === "all") return {};
  if (month === "this-month") {
    return {
      dateFrom: toIsoDate(new Date(now.getFullYear(), now.getMonth(), 1)),
      dateTo: todayIsoDate(),
    };
  }
  const monthIndex = parseInt(month, 10) - 1;
  return {
    dateFrom: toIsoDate(new Date(now.getFullYear(), monthIndex, 1)),
    dateTo: toIsoDate(new Date(now.getFullYear(), monthIndex + 1, 0)),
  };
}

const SORT_OPTIONS = [
  { value: "paymentDate:desc", label: "Newest first" },
  { value: "paymentDate:asc", label: "Oldest first" },
  { value: "amount:desc", label: "Amount: high to low" },
  { value: "amount:asc", label: "Amount: low to high" },
];

export default function ExpensesPage() {
  const [search, setSearch] = useState("");
  const [month, setMonth] = useState("all");
  const [categoryId, setCategoryId] = useState("all");
  const [paymentMethod, setPaymentMethod] = useState("all");
  const [status, setStatus] = useState("all");
  const [sortValue, setSortValue] = useState("paymentDate:desc");
  const [page, setPage] = useState(1);

  const [formOpen, setFormOpen] = useState(false);
  const [editingExpense, setEditingExpense] = useState<ExpenseWithDetails | null>(null);
  const [detailId, setDetailId] = useState<string | null>(null);
  const [detailOpen, setDetailOpen] = useState(false);
  const [cancelTarget, setCancelTarget] = useState<ExpenseWithDetails | null>(null);
  const [categoriesOpen, setCategoriesOpen] = useState(false);

  const { data: categories = [] } = useExpenseCategories(false);

  const [sort, order] = sortValue.split(":");

  const filters = useMemo<ExpenseFilters>(
    () => ({
      search: search || undefined,
      categoryId: categoryId !== "all" ? categoryId : undefined,
      paymentMethod: paymentMethod !== "all" ? paymentMethod : undefined,
      status: status !== "all" ? status : undefined,
      sort,
      order,
      page,
      pageSize: PAGE_SIZE,
      ...monthRange(month),
    }),
    [search, categoryId, paymentMethod, status, sort, order, page, month]
  );

  const {
    data: list,
    isLoading,
    error,
  } = useExpenses(filters);

  const expenses = list?.data ?? [];
  const total = list?.total ?? 0;

  // Current-month financial summary (server-computed, never client-side
  // reduce over money — spec §6).
  const { data: summary } = useQuery<FinancialSummary>({
    queryKey: ["/api/financial-summary"],
  });

  const activeChips = useMemo(() => {
    const chips: Array<{ key: string; label: string; clear: () => void }> = [];
    if (search)
      chips.push({ key: "search", label: `Search: ${search}`, clear: () => setSearch("") });
    if (categoryId !== "all") {
      const category = categories.find((c) => c.id === categoryId);
      chips.push({
        key: "categoryId",
        label: `Category: ${category?.name ?? "Selected"}`,
        clear: () => setCategoryId("all"),
      });
    }
    if (month !== "all")
      chips.push({
        key: "month",
        label: month === "this-month" ? "This month" : `Month: ${month}`,
        clear: () => setMonth("all"),
      });
    if (paymentMethod !== "all")
      chips.push({
        key: "paymentMethod",
        label: `Method: ${METHOD_LABELS[paymentMethod] ?? paymentMethod}`,
        clear: () => setPaymentMethod("all"),
      });
    if (status !== "all")
      chips.push({
        key: "status",
        label: `Status: ${status}`,
        clear: () => setStatus("all"),
      });
    return chips;
  }, [search, categoryId, month, paymentMethod, status, categories]);

  const openAdd = () => {
    setEditingExpense(null);
    setFormOpen(true);
  };

  const openEdit = (expense: ExpenseWithDetails) => {
    setDetailOpen(false);
    setEditingExpense(expense);
    setFormOpen(true);
  };

  const openDetail = (expense: ExpenseWithDetails) => {
    setDetailId(expense.id);
    setDetailOpen(true);
  };

  const openCancel = (expense: ExpenseWithDetails) => {
    setDetailOpen(false);
    setCancelTarget(expense);
  };

  const resetFilters = () => {
    setSearch("");
    setMonth("all");
    setCategoryId("all");
    setPaymentMethod("all");
    setStatus("all");
    setPage(1);
  };

  const recordedCount = (summary?.byCategory ?? []).reduce(
    (sum, entry) => sum + entry.count,
    0
  );

  const renderStatusBadge = (expense: ExpenseWithDetails) =>
    expense.status === "cancelled" ? (
      <Badge variant="destructive">Cancelled</Badge>
    ) : (
      <Badge variant="success">Recorded</Badge>
    );

  return (
    <div className="space-y-6">
      <OfflineIndicator />

      <PageHeader
        description="Record, track, and report everything the center pays out"
        actions={
          <>
            <Button variant="outline" onClick={() => setCategoriesOpen(true)}>
              <Tags className="h-4 w-4" />
              <span className="">Manage Categories</span>
            </Button>
            <Button onClick={openAdd}>
              <Plus className="h-4 w-4" />
              Add Expense
            </Button>
          </>
        }
      />

      {isLoading ? (
        <Loader variant="skeleton" shape="expenses" className="max-w-none" />
      ) : (
        <>
          {/* Current-month overview (server-computed) */}
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
            <StatsCard
              title="Expenses (This Month)"
              value={summary ? `${formatAFN(summary.totalExpenses)}` : "—"}
              icon={TrendingDown}
              tone="danger"
            />
            <StatsCard
              title="Net Balance (This Month)"
              value={summary ? formatAFN(summary.netBalance) : "—"}
              icon={Scale}
              tone={
                summary && summary.netBalance.startsWith("-")
                  ? "danger"
                  : "success"
              }
              description="Cash received minus expenses"
            />
            <StatsCard
              title="Recorded Expenses"
              value={summary ? recordedCount : "—"}
              icon={Wallet}
              tone="info"
              description="This month"
            />
            <StatsCard
              title="Outstanding Fees"
              value={summary ? formatAFN(summary.outstandingFees) : "—"}
              icon={Banknote}
              tone="warning"
              description="Student fees not yet received"
            />
          </div>

          {/* Toolbar */}
          <div className="flex flex-col gap-3 rounded-lg border bg-muted/30 p-3 sm:p-4">
            <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
              <SearchInput
                value={search}
                onChange={(value) => {
                  setSearch(value);
                  setPage(1);
                }}
                placeholder="Search by title, recipient, notes..."
              />
              <div className="flex flex-wrap items-center gap-2">
                <Select
                  value={categoryId}
                  onValueChange={(value) => {
                    setCategoryId(value);
                    setPage(1);
                  }}
                >
                  <SelectTrigger className="w-full sm:w-44">
                    <SelectValue placeholder="Category" />
                  </SelectTrigger>
                  <SelectContent>
                    <ScrollArea className="h-48">
                      <SelectItem value="all">All Categories</SelectItem>
                      {categories.map((category) => (
                        <SelectItem key={category.id} value={category.id}>
                          {category.name}
                          {!category.isActive ? " (inactive)" : ""}
                        </SelectItem>
                      ))}
                    </ScrollArea>
                  </SelectContent>
                </Select>
                <MonthFilter
                  value={month}
                  onChange={(value) => {
                    setMonth(value);
                    setPage(1);
                  }}
                />
                <Select
                  value={paymentMethod}
                  onValueChange={(value) => {
                    setPaymentMethod(value);
                    setPage(1);
                  }}
                >
                  <SelectTrigger className="w-full sm:w-40">
                    <SelectValue placeholder="Method" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All Methods</SelectItem>
                    {Object.entries(METHOD_LABELS).map(([value, label]) => (
                      <SelectItem key={value} value={value}>
                        {label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Select
                  value={status}
                  onValueChange={(value) => {
                    setStatus(value);
                    setPage(1);
                  }}
                >
                  <SelectTrigger className="w-full sm:w-36">
                    <SelectValue placeholder="Status" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All Statuses</SelectItem>
                    <SelectItem value="recorded">Recorded</SelectItem>
                    <SelectItem value="cancelled">Cancelled</SelectItem>
                  </SelectContent>
                </Select>
                <Select
                  value={sortValue}
                  onValueChange={(value) => {
                    setSortValue(value);
                    setPage(1);
                  }}
                >
                  <SelectTrigger className="w-full sm:w-44">
                    <SelectValue placeholder="Sort" />
                  </SelectTrigger>
                  <SelectContent>
                    {SORT_OPTIONS.map((option) => (
                      <SelectItem key={option.value} value={option.value}>
                        {option.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            {activeChips.length > 0 && (
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-sm font-medium">Active filters:</span>
                {activeChips.map((chip) => (
                  <Badge
                    key={chip.key}
                    variant="secondary"
                    className="flex items-center gap-1"
                  >
                    {chip.label}
                    <button
                      onClick={chip.clear}
                      aria-label={`Clear ${chip.key} filter`}
                      className="ml-1 rounded-full p-0.5 hover:bg-muted-foreground/20"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </Badge>
                ))}
                <button
                  onClick={resetFilters}
                  className="text-sm text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
                >
                  Clear all
                </button>
              </div>
            )}
          </div>

          {/* Expense list */}
          {error ? (
            <EmptyState
              icon={Wallet}
              title="Could not load expenses"
              description="Please try again."
            />
          ) : expenses.length === 0 ? (
            activeChips.length > 0 ? (
              <EmptyState
                icon={Search}
                title="No expenses found"
                description="Try adjusting your filters or search terms."
                action={
                  <Button variant="outline" onClick={resetFilters}>
                    Clear filters
                  </Button>
                }
              />
            ) : (
              <EmptyState
                icon={Coins}
                title="No expenses recorded yet"
                description="Record your first expense to start tracking what the center spends."
                action={
                  <Button onClick={openAdd}>
                    <Plus className="h-4 w-4" />
                    Add Expense
                  </Button>
                }
              />
            )
          ) : (
            <>
              {/* Desktop: table */}
              <div className="hidden overflow-hidden rounded-xl border bg-card md:block">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Title</TableHead>
                      <TableHead>Category</TableHead>
                      <TableHead className="text-right">Amount</TableHead>
                      <TableHead>Date</TableHead>
                      <TableHead className="hidden lg:table-cell">
                        Method
                      </TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead className="w-24 text-right">Actions</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {expenses.map((expense) => (
                      <TableRow key={expense.id}>
                        <TableCell
                          className={
                            "max-w-56 truncate font-medium " +
                            (expense.status === "cancelled"
                              ? "text-muted-foreground line-through"
                              : "")
                          }
                        >
                          {expense.title}
                          {expense.recipient && (
                            <span className="block truncate text-xs font-normal text-muted-foreground">
                              {expense.recipient}
                            </span>
                          )}
                        </TableCell>
                        <TableCell>
                          <Badge variant="outline">{expense.category?.name}</Badge>
                        </TableCell>
                        <TableCell className="text-right font-medium">
                          {formatAFN(expense.amount)}
                        </TableCell>
                        <TableCell>{formatIsoDate(expense.paymentDate)}</TableCell>
                        <TableCell className="hidden lg:table-cell">
                          {METHOD_LABELS[expense.paymentMethod] ??
                            expense.paymentMethod}
                        </TableCell>
                        <TableCell>{renderStatusBadge(expense)}</TableCell>
                        <TableCell className="text-right">
                          <div className="flex items-center justify-end gap-1">
                            <Button
                              variant="ghost"
                              size="icon"
                              aria-label={`View ${expense.title}`}
                              title="View details"
                              onClick={() => openDetail(expense)}
                            >
                              <Eye className="h-4 w-4" />
                            </Button>
                            {expense.status === "recorded" && (
                              <>
                                <Button
                                  variant="ghost"
                                  size="icon"
                                  aria-label={`Edit ${expense.title}`}
                                  title="Edit"
                                  onClick={() => openEdit(expense)}
                                >
                                  <Pencil className="h-4 w-4" />
                                </Button>
                                <Button
                                  variant="ghost"
                                  size="icon"
                                  aria-label={`Cancel ${expense.title}`}
                                  title="Cancel expense"
                                  onClick={() => setCancelTarget(expense)}
                                >
                                  <XCircle className="h-4 w-4 text-destructive" />
                                </Button>
                              </>
                            )}
                          </div>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>

              {/* Mobile: cards */}
              <div className="grid gap-4 md:hidden">
                {expenses.map((expense) => (
                  <Card
                    key={expense.id}
                    className={expense.status === "cancelled" ? "opacity-80" : ""}
                  >
                    <CardContent className="p-4">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0 space-y-1">
                          <h3
                            className={
                              "truncate font-semibold " +
                              (expense.status === "cancelled"
                                ? "text-muted-foreground line-through"
                                : "")
                            }
                          >
                            {expense.title}
                          </h3>
                          <p className="flex items-center gap-1.5 text-sm text-muted-foreground">
                            <Building2 className="h-3.5 w-3.5 shrink-0" />
                            {expense.category?.name}
                          </p>
                          <p className="text-sm text-muted-foreground">
                            {formatIsoDate(expense.paymentDate)} ·{" "}
                            {METHOD_LABELS[expense.paymentMethod] ??
                              expense.paymentMethod}
                          </p>
                        </div>
                        <div className="flex shrink-0 flex-col items-end gap-2">
                          {renderStatusBadge(expense)}
                          <span className="font-semibold">
                            {formatAFN(expense.amount)}
                          </span>
                        </div>
                      </div>
                      <div className="mt-3 flex items-center gap-2 border-t pt-3">
                        <Button
                          variant="outline"
                          size="sm"
                          className="flex-1"
                          onClick={() => openDetail(expense)}
                        >
                          <Eye className="h-4 w-4" />
                          View
                        </Button>
                        {expense.status === "recorded" && (
                          <>
                            <Button
                              variant="outline"
                              size="sm"
                              className="flex-1"
                              onClick={() => openEdit(expense)}
                            >
                              <Pencil className="h-4 w-4" />
                              Edit
                            </Button>
                            <Button
                              variant="outline"
                              size="sm"
                              className="text-destructive"
                              onClick={() => setCancelTarget(expense)}
                            >
                              <XCircle className="h-4 w-4" />
                              Cancel
                            </Button>
                          </>
                        )}
                      </div>
                    </CardContent>
                  </Card>
                ))}
              </div>

              <ExpensePagination
                page={page}
                pageSize={PAGE_SIZE}
                total={total}
                onPageChange={setPage}
              />
            </>
          )}
        </>
      )}

      <ExpenseFormDialog
        open={formOpen}
        onOpenChange={setFormOpen}
        expense={editingExpense}
      />
      <ExpenseDetailDialog
        expenseId={detailId}
        open={detailOpen}
        onOpenChange={setDetailOpen}
        onEdit={(expense: ExpenseDetail) => openEdit(expense)}
        onCancel={(expense: ExpenseDetail) => openCancel(expense)}
      />
      <ExpenseCancelDialog
        expense={cancelTarget}
        open={Boolean(cancelTarget)}
        onOpenChange={(open) => {
          if (!open) setCancelTarget(null);
        }}
      />
      <CategoryManagerDialog
        open={categoriesOpen}
        onOpenChange={setCategoriesOpen}
      />
    </div>
  );
}
