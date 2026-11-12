"use client";

import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Printer, Receipt } from "lucide-react";
import { ReceiptPreview, type ReceiptDetails } from "@/components/ReceiptPreview";
import { formatAFN, formatReceiptDate } from "@/lib/utils";

export default function ReceiptHistory({ studentId }: { studentId: string }) {
  const queryClient = useQueryClient();
  const [selected, setSelected] = useState<ReceiptDetails | null>(null);
  const [open, setOpen] = useState(false);

  const {
    data: receipts = [],
    isLoading,
  } = useQuery<ReceiptDetails[]>({
    queryKey: ["/api/receipts", studentId],
    queryFn: async () => {
      const res = await fetch(`/api/receipts?studentId=${studentId}`);
      if (!res.ok) throw new Error("Failed to fetch receipts");
      return res.json();
    },
  });

  const refresh = () =>
    queryClient.invalidateQueries({ queryKey: ["/api/receipts", studentId] });

  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="flex items-center gap-2 text-base">
          <Receipt className="h-4 w-4 text-primary" /> Receipt History
        </CardTitle>
      </CardHeader>
      <CardContent>
        {isLoading ? (
          <p className="text-sm text-muted-foreground">Loading receipts...</p>
        ) : receipts.length === 0 ? (
          <p className="text-sm italic text-muted-foreground">No receipts yet.</p>
        ) : (
          <div className="rounded-md border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Receipt</TableHead>
                  <TableHead>Program</TableHead>
                  <TableHead className="hidden sm:table-cell">Class</TableHead>
                  <TableHead className="hidden sm:table-cell">Date</TableHead>
                  <TableHead className="text-right">Amount</TableHead>
                  <TableHead className="w-12" aria-label="Actions" />
                </TableRow>
              </TableHeader>
              <TableBody>
                {receipts.map((r) => (
                  <TableRow key={r.id}>
                    <TableCell>
                      <div className="flex items-center gap-2">
                        <span className="font-medium">{r.receiptNumber}</span>
                        {r.isRefund && (
                          <Badge variant="destructive">Refund</Badge>
                        )}
                      </div>
                    </TableCell>
                    <TableCell className="max-w-36 truncate">
                      {r.programName ?? (
                        <span className="italic text-muted-foreground">—</span>
                      )}
                    </TableCell>
                    <TableCell className="hidden max-w-36 truncate sm:table-cell">
                      {r.className}
                    </TableCell>
                    <TableCell className="hidden whitespace-nowrap text-muted-foreground sm:table-cell">
                      {formatReceiptDate(r.createdAt)}
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-right tabular-nums">
                      {formatAFN(r.amountPaid)}
                    </TableCell>
                    <TableCell>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => {
                          setSelected(r);
                          setOpen(true);
                        }}
                      >
                        <Printer className="h-4 w-4" />
                        <span className="hidden sm:inline">Print</span>
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
        <ReceiptPreview
          receipt={selected}
          open={open}
          onOpenChange={setOpen}
          onPrinted={refresh}
        />
      </CardContent>
    </Card>
  );
}
