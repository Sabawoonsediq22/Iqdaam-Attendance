import * as XLSX from "xlsx";
import jsPDF from "jspdf";
import autoTable from "jspdf-autotable";

/**
 * Shared report export helpers (CSV / Excel / PDF). Extracted from the
 * attendance report client so the Financial tab (and any future report)
 * exports with identical formatting and filenames instead of duplicating
 * blob/jspdf plumbing.
 */

export interface ExportTable {
  /** Header row, e.g. ["Date", "Student", "Status"]. */
  columns: string[];
  /** Data rows, positionally matching `columns`. */
  rows: (string | number)[][];
  /** File name WITHOUT extension, e.g. "financial-report-2026-11". */
  filename: string;
  /** Title printed at the top of the PDF. */
  title: string;
  /** Optional PDF subtitle (e.g. the selected date range). */
  subtitle?: string;
}

function triggerDownload(blob: Blob, filename: string) {
  const url = window.URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  window.URL.revokeObjectURL(url);
}

export function exportToCSV(table: ExportTable) {
  const csvContent = [table.columns, ...table.rows]
    .map((row) =>
      row
        .map((cell) => {
          const value = String(cell ?? "");
          // Quote cells containing separators/quotes per RFC 4180.
          return /[",\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
        })
        .join(",")
    )
    .join("\n");

  triggerDownload(
    new Blob([csvContent], { type: "text/csv;charset=utf-8;" }),
    `${table.filename}.csv`
  );
}

export function exportToExcel(table: ExportTable) {
  const data = table.rows.map((row) => {
    const record: Record<string, string | number> = {};
    table.columns.forEach((column, index) => {
      record[column] = row[index] ?? "";
    });
    return record;
  });

  const ws = XLSX.utils.json_to_sheet(data, { header: table.columns });
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, table.title.slice(0, 31));
  XLSX.writeFile(wb, `${table.filename}.xlsx`);
}

export function exportToPDF(table: ExportTable) {
  const doc = new jsPDF();
  doc.text(table.title, 20, 10);
  if (table.subtitle) {
    doc.setFontSize(10);
    doc.text(table.subtitle, 20, 16);
  }

  autoTable(doc, {
    head: [table.columns],
    body: table.rows,
    startY: table.subtitle ? 24 : 20,
  });

  doc.save(`${table.filename}.pdf`);
}
