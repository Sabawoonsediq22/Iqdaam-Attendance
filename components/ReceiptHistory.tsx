"use client";

import { useCallback, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Printer, Receipt } from "lucide-react";
import { ReceiptPreview, type ReceiptDetails } from "@/components/ReceiptPreview";
import { formatAFN, formatReceiptDate } from "@/lib/utils";

export default function ReceiptHistory({ studentId }: { studentId: string }) {
  const [receipts, setReceipts] = useState<ReceiptDetails[]>([]);
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState<ReceiptDetails | null>(null);
  const [open, setOpen] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/receipts?studentId=${studentId}`);
      if (res.ok) setReceipts(await res.json());
    } finally {
      setLoading(false);
    }
  }, [studentId]);

  useEffect(() => { void load(); }, [load]);

  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="flex items-center gap-2 text-base">
          <Receipt className="h-4 w-4 text-primary" /> Receipt History
        </CardTitle>
      </CardHeader>
      <CardContent>
        {loading ? (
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
        <ReceiptPreview receipt={selected} open={open} onOpenChange={setOpen} onPrinted={load} />
      </CardContent>
    </Card>
  );
}
