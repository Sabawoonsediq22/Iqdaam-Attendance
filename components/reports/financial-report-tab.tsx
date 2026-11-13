"use client";

import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { StatsCard } from "@/components/stats-card";
import { EmptyState } from "@/components/empty-state";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  Banknote,
  Download,
  Scale,
  TrendingDown,
  TrendingUp,
} from "lucide-react";
import { exportToCSV, exportToExcel, exportToPDF } from "@/lib/report-export";
import type { FinancialSummary } from "@/lib/finance";
import { formatAFN } from "@/lib/utils";
import { toIsoDate, todayIsoDate } from "@/lib/dates";

/** Named range presets the API understands as explicit from/to dates. */
type RangePreset = "this-month" | "last-month" | "last-3-months" | "this-year" | "custom";

function presetRange(preset: Exclude<RangePreset, "custom">): {
  from: string;
  to: string;
} {
  const now = new Date();
  switch (preset) {
    case "this-month":
      return {
        from: toIsoDate(new Date(now.getFullYear(), now.getMonth(), 1)),
        to: todayIsoDate(),
      };
    case "last-month": {
      const first = new Date(now.getFullYear(), now.getMonth() - 1, 1);
      const last = new Date(now.getFullYear(), now.getMonth(), 0);
      return { from: toIsoDate(first), to: toIsoDate(last) };
    }
    case "last-3-months": {
      const first = new Date(now.getFullYear(), now.getMonth() - 2, 1);
      return { from: toIsoDate(first), to: todayIsoDate() };
    }
    case "this-year":
      return {
        from: toIsoDate(new Date(now.getFullYear(), 0, 1)),
        to: todayIsoDate(),
      };
  }
}

const PRESETS: Array<{ value: Exclude<RangePreset, "custom">; label: string }> = [
  { value: "this-month", label: "This Month" },
  { value: "last-month", label: "Last Month" },
  { value: "last-3-months", label: "Last 3 Months" },
  { value: "this-year", label: "This Year" },
];

// Distinct-enough pie slices for the category breakdown.
const PIE_COLORS = [
  "hsl(var(--chart-1))",
  "hsl(var(--chart-2))",
  "hsl(var(--chart-3))",
  "hsl(var(--chart-4))",
  "hsl(var(--chart-5))",
];

/**
 * The Reports "Financial" tab: combined income-vs-expense overview over a
 * chosen date range, backed by /api/financial-summary. All money figures are
 * server-computed decimal strings — nothing is summed client-side (spec §6).
 * Monthly income buckets receipts by creation date (receipts carry no
 * business payment date) while expenses bucket by payment date — a documented
 * trade-off, same-day recording aligns them.
 */
export function FinancialReportTab() {
  const [preset, setPreset] = useState<RangePreset>("this-month");
  const [customFrom, setCustomFrom] = useState(presetRange("this-month").from);
  const [customTo, setCustomTo] = useState(presetRange("this-month").to);

  const { from, to } = useMemo(
    () =>
      preset === "custom"
        ? { from: customFrom, to: customTo }
        : presetRange(preset),
    [preset, customFrom, customTo]
  );

  const {
    data: summary,
    isLoading,
    error,
  } = useQuery<FinancialSummary>({
    queryKey: ["/api/financial-summary", { from, to }],
    queryFn: async () => {
      const res = await fetch(
        `/api/financial-summary?from=${from}&to=${to}`,
        { cache: "no-store" }
      );
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to fetch financial summary");
      return data;
    },
  });

  const chartData = useMemo(
    () =>
      (summary?.monthly ?? []).map((row) => ({
        month: row.month,
        Income: parseFloat(row.income),
        Expenses: parseFloat(row.expenses),
      })),
    [summary]
  );

  const pieData = useMemo(
    () =>
      (summary?.byCategory ?? []).map((row) => ({
        name: row.name,
        value: parseFloat(row.total),
      })),
    [summary]
  );

  const exportTable = () => {
    if (!summary) return;
    return {
      columns: ["Category", "Expense Count", "Total (AFN)"],
      rows: summary.byCategory.map((row) => [
        row.name,
        row.count,
        row.total,
      ]),
      filename: `financial-report-${from}-to-${to}`,
      title: "Financial Report",
      subtitle: `${from} to ${to} · Net balance: ${summary.netBalance} AFN`,
    };
  };

  const handleExportCSV = () => {
    const table = exportTable();
    if (table) exportToCSV(table);
  };
  const handleExportExcel = () => {
    const table = exportTable();
    if (table) exportToExcel(table);
  };
  const handleExportPDF = () => {
    const table = exportTable();
    if (table) exportToPDF(table);
  };

  return (
    <div className="space-y-4">
      {/* Range selector */}
      <Card>
        <CardContent className="flex flex-col gap-3 p-4 sm:flex-row sm:flex-wrap sm:items-end sm:justify-between">
          <div className="flex flex-wrap items-center gap-2">
            {PRESETS.map((option) => (
              <Button
                key={option.value}
                variant={preset === option.value ? "default" : "outline"}
                size="sm"
                onClick={() => setPreset(option.value)}
              >
                {option.label}
              </Button>
            ))}
            <Button
              variant={preset === "custom" ? "default" : "outline"}
              size="sm"
              onClick={() => setPreset("custom")}
            >
              Custom
            </Button>
          </div>
          {preset === "custom" && (
            <div className="flex items-end gap-2">
              <div className="space-y-1">
                <label className="text-xs text-muted-foreground" htmlFor="fin-from">
                  From
                </label>
                <Input
                  id="fin-from"
                  type="date"
                  value={customFrom}
                  max={customTo}
                  onChange={(e) => setCustomFrom(e.target.value)}
                  className="w-40"
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs text-muted-foreground" htmlFor="fin-to">
                  To
                </label>
                <Input
                  id="fin-to"
                  type="date"
                  value={customTo}
                  min={customFrom}
                  max={todayIsoDate()}
                  onChange={(e) => setCustomTo(e.target.value)}
                  className="w-40"
                />
              </div>
            </div>
          )}
          {preset !== "custom" && (
            <p className="text-sm text-muted-foreground">
              {from} to {to}
            </p>
          )}
        </CardContent>
      </Card>

      {isLoading ? (
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4" aria-hidden>
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="h-24 animate-pulse rounded-xl bg-muted" />
          ))}
        </div>
      ) : error ? (
        <EmptyState
          icon={Scale}
          title="Could not load financial data"
          description="Please try a different date range or refresh."
        />
      ) : summary ? (
        <>
          {/* Summary cards — Outstanding is deliberately NOT merged into
              income: it is money owed, not money received (spec §6). */}
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
            <StatsCard
              title="Net Cash Received"
              value={formatAFN(summary.netCashReceived)}
              icon={TrendingUp}
              tone="success"
              description="Receipts minus refunds"
            />
            <StatsCard
              title="Total Expenses"
              value={formatAFN(summary.totalExpenses)}
              icon={TrendingDown}
              tone="danger"
              description="Cancelled excluded"
            />
            <StatsCard
              title="Net Balance"
              value={formatAFN(summary.netBalance)}
              icon={Scale}
              tone={summary.netBalance.startsWith("-") ? "danger" : "success"}
              description="Cash received − expenses"
            />
            <StatsCard
              title="Outstanding Fees"
              value={formatAFN(summary.outstandingFees)}
              icon={Banknote}
              tone="warning"
              description="All-time receivables — not income"
            />
          </div>

          {/* Monthly comparison */}
          <Card>
            <CardHeader>
              <CardTitle>Income vs. Expenses by Month</CardTitle>
            </CardHeader>
            <CardContent>
              {chartData.length === 0 ? (
                <p className="py-8 text-center text-sm text-muted-foreground">
                  No financial activity in this range.
                </p>
              ) : (
                <ResponsiveContainer width="100%" height={300}>
                  <BarChart data={chartData}>
                    <CartesianGrid strokeDasharray="3 3" />
                    <XAxis dataKey="month" className="text-xs" />
                    <YAxis className="text-xs" />
                    <Tooltip
                      formatter={(value: number) => `${value.toLocaleString()} ؋`}
                    />
                    <Legend />
                    <Bar
                      dataKey="Income"
                      fill="hsl(var(--chart-2))"
                      radius={[4, 4, 0, 0]}
                    />
                    <Bar
                      dataKey="Expenses"
                      fill="hsl(var(--chart-4))"
                      radius={[4, 4, 0, 0]}
                    />
                  </BarChart>
                </ResponsiveContainer>
              )}
            </CardContent>
          </Card>

          <div className="grid gap-4 lg:grid-cols-3">
            {/* Category breakdown pie */}
            <Card>
              <CardHeader>
                <CardTitle>Expenses by Category</CardTitle>
              </CardHeader>
              <CardContent>
                {pieData.length === 0 ? (
                  <p className="py-8 text-center text-sm text-muted-foreground">
                    No expenses in this range.
                  </p>
                ) : (
                  <ResponsiveContainer width="100%" height={250}>
                    <PieChart>
                      <Pie
                        data={pieData}
                        dataKey="value"
                        nameKey="name"
                        cx="50%"
                        cy="50%"
                        innerRadius={45}
                        outerRadius={85}
                        paddingAngle={3}
                      >
                        {pieData.map((entry, index) => (
                          <Cell
                            key={`cell-${index}`}
                            fill={PIE_COLORS[index % PIE_COLORS.length]}
                          />
                        ))}
                      </Pie>
                      <Tooltip
                        formatter={(value: number) => `${value.toLocaleString()} ؋`}
                      />
                    </PieChart>
                  </ResponsiveContainer>
                )}
              </CardContent>
            </Card>

            {/* Category table */}
            <Card className="lg:col-span-2">
              <CardHeader>
                <div className="flex items-center justify-between gap-2">
                  <CardTitle>Expense Breakdown</CardTitle>
                  <div className="flex items-center gap-2">
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={handleExportCSV}
                      disabled={summary.byCategory.length === 0}
                    >
                      <Download className="h-4 w-4" />
                      CSV
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={handleExportExcel}
                      disabled={summary.byCategory.length === 0}
                    >
                      <Download className="h-4 w-4" />
                      Excel
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={handleExportPDF}
                      disabled={summary.byCategory.length === 0}
                    >
                      <Download className="h-4 w-4" />
                      PDF
                    </Button>
                  </div>
                </div>
              </CardHeader>
              <CardContent>
                {summary.byCategory.length === 0 ? (
                  <p className="py-8 text-center text-sm text-muted-foreground">
                    No recorded expenses in this range.
                  </p>
                ) : (
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Category</TableHead>
                        <TableHead className="text-right">Count</TableHead>
                        <TableHead className="text-right">Total</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {summary.byCategory.map((row) => (
                        <TableRow key={row.name}>
                          <TableCell className="font-medium">{row.name}</TableCell>
                          <TableCell className="text-right">{row.count}</TableCell>
                          <TableCell className="text-right font-medium">
                            {formatAFN(row.total)}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                )}
                <div className="mt-3 flex flex-wrap gap-2 border-t pt-3 text-xs text-muted-foreground">
                  <Badge variant="secondary">
                    Recorded income (fees): {formatAFN(summary.recordedIncome)}
                  </Badge>
                  <span>
                    Note: outstanding fees are receivables and are not counted
                    as income.
                  </span>
                </div>
              </CardContent>
            </Card>
          </div>
        </>
      ) : null}
    </div>
  );
}
