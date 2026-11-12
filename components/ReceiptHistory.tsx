"use client";

import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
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
          <ul className="divide-y">
            {receipts.map((r) => (
              <li key={r.id} className="flex items-center justify-between gap-3 py-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="font-medium text-sm">{r.receiptNumber}</span>
                    {r.isRefund && <Badge variant="destructive">Refund</Badge>}
                  </div>
                  <p className="text-xs text-muted-foreground truncate">
                    {r.className} · {formatReceiptDate(r.createdAt)} · {formatAFN(r.amountPaid)}
                  </p>
                </div>
                <Button size="sm" variant="outline" onClick={() => { setSelected(r); setOpen(true); }}>
                  <Printer className="h-4 w-4" /><span className="hidden sm:inline">Print</span>
                </Button>
              </li>
            ))}
          </ul>
        )}
        <ReceiptPreview receipt={selected} open={open} onOpenChange={setOpen} onPrinted={refresh} />
      </CardContent>
    </Card>
  );
}
