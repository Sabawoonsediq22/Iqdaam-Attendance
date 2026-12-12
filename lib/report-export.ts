import * as XLSX from "xlsx";
import jsPDF from "jspdf";
import autoTable from "jspdf-autotable";

/**
 * Shared report export helpers (CSV / Excel / PDF). Extracted from the
 * attendance report client so the Financial tab (and any future report)
 * exports with identical formatting and filenames instead of duplicating
 * blob/jspdf plumbing.
 */

/** One "label → value" line in the pre-table summary block. */
export interface ExportSummaryItem {
  label: string;
  value: string | number;
}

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
  /**
   * Optional totals/rates printed above the table. When present, every
   * format gets a human-readable summary block before the data.
   */
  summary?: ExportSummaryItem[];
  /** Optional plain-language insights printed under the summary block. */
  notes?: string[];
  /** Optional footer line (e.g. when the file was generated). */
  footer?: string;
}

function triggerDownload(blob: Blob, filename: string) {
  const url = window.URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  window.URL.revokeObjectURL(url);
}

/** RFC 4180 cell escaping shared by every CSV row. */
function toCsvCell(cell: string | number | undefined) {
  const value = String(cell ?? "");
  return /[",\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
}

function hasSummaryBlock(table: ExportTable) {
  return Boolean(table.summary?.length || table.notes?.length);
}

/**
 * Draw the summary as a row of stat cards (up to 4 per row) instead of a
 * label/value table, matching the app's summary cards. Returns the Y position
 * just below the card grid.
 */
function drawSummaryCards(
  doc: jsPDF,
  summary: ExportSummaryItem[],
  startY: number,
  marginX: number,
  contentWidth: number
) {
  const columns = Math.min(4, summary.length);
  const gapX = 4;
  const gapY = 3;
  const cardWidth = (contentWidth - gapX * (columns - 1)) / columns;
  const cardHeight = 18;

  doc.setLineWidth(0.2);
  doc.setDrawColor(226, 232, 240);

  summary.forEach((item, index) => {
    const row = Math.floor(index / columns);
    const column = index % columns;
    const x = marginX + column * (cardWidth + gapX);
    const y = startY + row * (cardHeight + gapY);

    doc.setFillColor(248, 250, 252);
    doc.roundedRect(x, y, cardWidth, cardHeight, 2, 2, "FD");

    doc.setFont("helvetica", "normal");
    doc.setFontSize(7.5);
    doc.setTextColor(100, 116, 139);
    doc.text(item.label, x + 3, y + 6, { maxWidth: cardWidth - 6 });

    doc.setFont("helvetica", "bold");
    doc.setFontSize(11);
    doc.setTextColor(15, 23, 42);
    doc.text(String(item.value), x + 3, y + 13.5, {
      maxWidth: cardWidth - 6,
    });
  });

  doc.setFont("helvetica", "normal");
  doc.setTextColor(0);

  const rows = Math.ceil(summary.length / columns);
  return startY + rows * cardHeight + (rows - 1) * gapY + 6;
}

export function exportToCSV(table: ExportTable) {
  const lines: (string | number)[][] = [];

  if (hasSummaryBlock(table)) {
    lines.push([table.title]);
    if (table.subtitle) lines.push([table.subtitle]);
    lines.push([]);

    table.summary?.forEach(({ label, value }) => lines.push([label, value]));

    if (table.notes?.length) {
      if (table.summary?.length) lines.push([]);
      table.notes.forEach((note) => lines.push([note]));
    }

    lines.push([]);
  }

  lines.push(table.columns, ...table.rows);

  if (table.footer) {
    lines.push([]);
    lines.push([table.footer]);
  }

  const csvContent = lines
    .map((row) => row.map((cell) => toCsvCell(cell)).join(","))
    .join("\n");

  triggerDownload(
    new Blob([csvContent], { type: "text/csv;charset=utf-8;" }),
    `${table.filename}.csv`
  );
}

export function exportToExcel(table: ExportTable) {
  let ws: XLSX.WorkSheet;

  if (hasSummaryBlock(table)) {
    // Build the sheet as one array-of-arrays so the summary sits above the
    // table with consistent column widths instead of a second sheet.
    const aoa: (string | number)[][] = [[table.title]];
    if (table.subtitle) aoa.push([table.subtitle]);
    aoa.push([]);

    table.summary?.forEach(({ label, value }) => aoa.push([label, value]));

    if (table.notes?.length) {
      if (table.summary?.length) aoa.push([]);
      table.notes.forEach((note) => aoa.push([note]));
    }

    aoa.push([]);
    aoa.push(table.columns);
    table.rows.forEach((row) => aoa.push(row));
    if (table.footer) {
      aoa.push([]);
      aoa.push([table.footer]);
    }

    ws = XLSX.utils.aoa_to_sheet(aoa);

    // Span the title across the table so it reads as a heading.
    ws["!merges"] = [
      {
        s: { r: 0, c: 0 },
        e: { r: 0, c: Math.max(table.columns.length - 1, 1) },
      },
    ];

    ws["!cols"] = table.columns.map((column, index) => {
      const widest = table.rows.reduce(
        (max, row) => Math.max(max, String(row[index] ?? "").length),
        column.length
      );
      // The first column also holds the summary labels above the table.
      const labelWidth =
        index === 0
          ? (table.summary ?? []).reduce(
              (max, item) => Math.max(max, item.label.length),
              0
            )
          : 0;
      return {
        wch: Math.min(Math.max(widest + 2, labelWidth + 2, 14), 40),
      };
    });
  } else {
    const data = table.rows.map((row) => {
      const record: Record<string, string | number> = {};
      table.columns.forEach((column, index) => {
        record[column] = row[index] ?? "";
      });
      return record;
    });

    ws = XLSX.utils.json_to_sheet(data, { header: table.columns });
  }

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, table.title.slice(0, 31));
  XLSX.writeFile(wb, `${table.filename}.xlsx`);
}

export function exportToPDF(table: ExportTable) {
  const doc = new jsPDF();
  const marginX = 20;
  let cursorY = 10;

  doc.setFontSize(14);
  doc.text(table.title, marginX, cursorY);
  cursorY += 6;

  if (table.subtitle) {
    doc.setFontSize(10);
    doc.setTextColor(100);
    doc.text(table.subtitle, marginX, cursorY);
    doc.setTextColor(0);
    cursorY += 2;
  }

  if (table.summary?.length) {
    const contentWidth = doc.internal.pageSize.getWidth() - marginX * 2;
    cursorY = drawSummaryCards(
      doc,
      table.summary,
      cursorY + 4,
      marginX,
      contentWidth
    );
  }

  if (table.notes?.length) {
    doc.setFontSize(9);
    doc.setTextColor(80);
    table.notes.forEach((note) => {
      const lines = doc.splitTextToSize(`• ${note}`, 170);
      doc.text(lines, marginX, cursorY + 3);
      cursorY += lines.length * 4.5;
    });
    doc.setTextColor(0);
    cursorY += 2;
  }

  autoTable(doc, {
    head: [table.columns],
    body: table.rows,
    startY: hasSummaryBlock(table) ? cursorY + 2 : table.subtitle ? 24 : 20,
  });

  // Page numbers (and the optional generation stamp) on every page.
  const pageCount = doc.getNumberOfPages();
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  for (let page = 1; page <= pageCount; page++) {
    doc.setPage(page);
    doc.setFontSize(8);
    doc.setTextColor(120);
    if (table.footer) {
      doc.text(table.footer, marginX, pageHeight - 8);
    }
    doc.text(`Page ${page} of ${pageCount}`, pageWidth - marginX, pageHeight - 8, {
      align: "right",
    });
  }
  doc.setTextColor(0);

  doc.save(`${table.filename}.pdf`);
}
