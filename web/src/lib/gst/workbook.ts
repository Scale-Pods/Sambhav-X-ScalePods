import ExcelJS from "exceljs";
import { GstFileError, type Cell, type Sheet } from "./parse2b";

function cell(v: ExcelJS.CellValue): Cell {
  if (v == null) return null;
  if (v instanceof Date || typeof v !== "object") return v;
  if ("richText" in v) return v.richText.map((t) => t.text).join("");
  if ("result" in v) return cell(v.result as ExcelJS.CellValue);
  if ("text" in v) return String(v.text);
  return null;
}

/** The tabs of an uploaded workbook as plain rows (first column at position 0). */
export async function readWorkbook(bytes: Buffer): Promise<Sheet[]> {
  // the first bytes say what the file is, whatever it is called
  if (bytes.subarray(0, 4).toString("hex") === "d0cf11e0")
    throw new GstFileError("This is an old-style .xls file. Open it in Excel, choose Save As, pick “Excel Workbook (.xlsx)”, and upload that.");
  if (bytes.subarray(0, 2).toString("latin1") !== "PK") throw new GstFileError("This is not an Excel file.");
  const wb = new ExcelJS.Workbook();
  try {
    await wb.xlsx.load(bytes as unknown as ArrayBuffer);
  } catch {
    throw new GstFileError("The Excel file could not be opened.");
  }
  return wb.worksheets.map((ws) => {
    const rows: Cell[][] = [];
    for (let i = 1; i <= Math.min(ws.rowCount, 20_000); i++) {
      const row = ws.getRow(i);
      const out: Cell[] = [];
      for (let j = 1; j <= Math.min(ws.columnCount, 40); j++) out.push(cell(row.getCell(j).value));
      rows.push(out);
    }
    return { name: ws.name, rows };
  });
}
