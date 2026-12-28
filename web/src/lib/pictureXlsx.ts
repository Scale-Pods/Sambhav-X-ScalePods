import "server-only";
import ExcelJS from "exceljs";
import type { Picture } from "./picture";

// A picture of a sheet tab (lib/picture.ts) as an Excel worksheet: the same columns, colours and merged titles, with numbers and dates as real numbers and dates.

const LINE = { style: "thin" as const, color: { argb: "FFBFBFBF" } };
const APP = "https://sambhavpipes-stock.in";

function valueOf(text: string): { value: ExcelJS.CellValue; numFmt?: string } {
  const d = /^(\d{2})-(\d{2})-(\d{2})$/.exec(text);
  if (d) return { value: new Date(Date.UTC(2000 + Number(d[3]), Number(d[2]) - 1, Number(d[1]))), numFmt: "dd-mm-yy" };
  const money = /^₹(-?\d+(\.\d+)?)$/.exec(text);
  if (money) return { value: Number(money[1]), numFmt: '"₹"0.00' };
  if (/^-?\d{1,9}(\.\d+)?$/.test(text)) return { value: Number(text) }; // a heat number of ten digits or more stays text
  return { value: text };
}

export async function pictureXlsx(book: string, tabs: { tab: string; picture: Picture }[]): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = "Sambhav Stock";
  const used = new Set<string>();
  for (const { tab, picture: p } of tabs) {
    let name = tab.replace(/[\\/?*[\]:]/g, " ").trim().slice(0, 28) || "Tab";
    while (used.has(name.toLowerCase())) name = name.slice(0, 26) + "_" + (used.size % 100);
    used.add(name.toLowerCase());
    const ws = wb.addWorksheet(name, { views: [{ state: "frozen", ySplit: p.frozen }] });
    p.cols.forEach(([w], i) => { ws.getColumn(i + 1).width = Math.max(1.5, w / 7); });
    p.rows.forEach(([, cells], r) => {
      const row = ws.getRow(r + 1);
      cells.forEach((c, i) => {
        const [text, st, url] = Array.isArray(c) ? c : ["", c, undefined];
        const [bg, fg, marks, al, line, pt] = p.styles[st];
        if (!text && bg === "ffffff" && !line) return;
        const x = row.getCell(i + 1);
        if (text) {
          const v = valueOf(text);
          x.value = url ? { text, hyperlink: url.startsWith("/") ? APP + url : url } : v.value;
          if (v.numFmt && !url) x.numFmt = v.numFmt;
          x.font = { size: pt, bold: (marks & 1) > 0, color: { argb: "FF" + fg } };
          x.alignment = { horizontal: al === "L" ? "left" : al === "R" ? "right" : "center" };
        }
        if (bg !== "ffffff") x.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF" + bg } };
        x.border = { top: LINE, bottom: LINE, left: LINE, right: LINE };
      });
    });
    for (const [r0, r1, c0, c1] of p.merges) ws.mergeCells(r0 + 1, c0 + 1, r1, c1);
  }
  if (tabs.length === 0) wb.addWorksheet(book).getCell(1, 1).value = "Nothing in this book.";
  return Buffer.from(await wb.xlsx.writeBuffer());
}
