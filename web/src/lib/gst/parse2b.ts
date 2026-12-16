// Reads a GSTR-2B as downloaded from the GST portal (the Excel file). No database and no "server-only" here, so it can be run on its own.

export type Cell = string | number | boolean | Date | null;
export type Sheet = { name: string; rows: Cell[][] };

export type GstLine = {
  section: "B2B" | "B2BA" | "B2B-CDNR" | "B2B-CDNRA";
  doc_type: "invoice" | "credit_note" | "debit_note";
  counterparty_gstin: string;
  counterparty_name: string;
  invoice_no: string;
  invoice_date: string | null; // yyyy-mm-dd
  invoice_value: number;
  taxable_value: number;
  igst: number;
  cgst: number;
  sgst: number;
  cess: number;
  place_of_supply: string;
  reverse_charge: boolean;
  itc_available: boolean;
  reason: string;
  filing_date: string | null;
};

export type Gstr2b = {
  gstin: string;
  legalName: string;
  period: string;   // first day of the first tax month, yyyy-mm-dd
  periodTo: string; // first day of the last tax month (the same as period for a monthly return)
  generatedOn: string | null;
  lines: GstLine[];
  notRead: string[]; // tabs that hold rows this version does not read (imports, ISD and so on)
};

export class GstFileError extends Error {}

const GSTIN = /^\d{2}[A-Z]{5}\d{4}[A-Z][A-Z0-9]Z[A-Z0-9]$/;
const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

const text = (v: Cell | undefined) => (v == null ? "" : v instanceof Date ? v.toISOString().slice(0, 10) : String(v).trim());
const num = (v: Cell | undefined) => {
  if (typeof v === "number") return v;
  const n = Number(text(v).replace(/,/g, ""));
  return Number.isFinite(n) ? n : 0;
};
/** "14-11-2026", "14/11/2026" or an Excel date, as 2026-11-14. */
export function isoDate(v: Cell | undefined): string | null {
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  const m = text(v).match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/);
  if (!m) return null;
  const [, d, mo, y] = m;
  return +mo >= 1 && +mo <= 12 && +d >= 1 && +d <= 31 ? `${y}-${mo.padStart(2, "0")}-${d.padStart(2, "0")}` : null;
}

/** "Nov, 2026" as 2026-11-01. */
function monthStart(s: string): string | null {
  const m = s.trim().match(/^([A-Za-z]{3})[A-Za-z]*,?\s*(\d{4})$/);
  const i = m ? MONTHS.indexOf(m[1].toLowerCase()) : -1;
  return i < 0 ? null : `${m![2]}-${String(i + 1).padStart(2, "0")}-01`;
}

/** Where each value sits on a tab. The portal's template has fixed columns; amendment tabs carry the original invoice first, so theirs start later. */
type Cols = { gstin: number; name: number; no: number; type?: number; date: number; value: number; pos: number; rcm: number; taxable: number; igst: number; filed: number; itc: number; reason: number };
const COLS: Record<GstLine["section"], Cols> = {
  "B2B": { gstin: 0, name: 1, no: 2, date: 4, value: 5, pos: 6, rcm: 7, taxable: 8, igst: 9, filed: 14, itc: 15, reason: 16 },
  "B2BA": { gstin: 2, name: 3, no: 4, date: 6, value: 7, pos: 8, rcm: 9, taxable: 10, igst: 11, filed: 16, itc: 17, reason: 18 },
  "B2B-CDNR": { gstin: 0, name: 1, no: 2, type: 3, date: 5, value: 6, pos: 7, rcm: 8, taxable: 9, igst: 10, filed: 15, itc: 16, reason: 17 },
  "B2B-CDNRA": { gstin: 3, name: 4, no: 5, type: 6, date: 8, value: 9, pos: 10, rcm: 11, taxable: 12, igst: 13, filed: 18, itc: 19, reason: 20 },
};
// tabs whose rows are not read yet; a file that uses them is still saved, and the person is told
const OTHER = ["ECO", "ECOA", "ISD", "ISDA", "IMPG", "IMPGSEZ"];

export function parseGstr2b(sheets: Sheet[]): Gstr2b {
  const tab = new Map(sheets.map((s) => [s.name.trim(), s.rows]));
  const readme = tab.get("Read me");
  const b2b = tab.get("B2B");
  if (!readme || !b2b) throw new GstFileError("This is not a GSTR-2B file from the GST portal (the “Read me” and “B2B” tabs are needed).");

  // "Read me" top block: a label in the first column, its value further along (the label cell is merged, so it can repeat)
  const info = (label: string) => {
    const row = readme.slice(0, 20).find((r) => text(r[0]).toLowerCase().startsWith(label));
    return row ? (row.slice(1).map(text).find((v) => v && v !== text(row[0])) ?? "") : "";
  };
  const gstin = info("gstin").toUpperCase();
  if (!GSTIN.test(gstin)) throw new GstFileError("The GSTIN of the company was not found in the file.");
  const [from, to] = info("tax period").split("-");
  const period = monthStart(from ?? ""), periodTo = monthStart(to ?? from ?? "");
  if (!period || !periodTo) throw new GstFileError("The tax period was not found in the file.");
  const header = b2b.slice(0, 8).map((r) => r.map(text).join("|")).join("|").toLowerCase();
  if (!header.includes("gstin of supplier") || !header.includes("invoice number") || !header.includes("taxable value"))
    throw new GstFileError("The B2B tab does not have the expected columns. The GST portal may have changed its format.");

  const lines: GstLine[] = [];
  for (const section of Object.keys(COLS) as GstLine["section"][]) {
    const c = COLS[section];
    for (const r of tab.get(section) ?? []) {
      const supplier = text(r[c.gstin]).toUpperCase();
      if (!GSTIN.test(supplier) || !text(r[c.no])) continue; // headings and blank rows
      const kind = c.type === undefined ? "" : text(r[c.type]).toUpperCase();
      lines.push({
        section,
        doc_type: c.type === undefined ? "invoice" : kind.startsWith("D") ? "debit_note" : "credit_note",
        counterparty_gstin: supplier,
        counterparty_name: text(r[c.name]).slice(0, 200),
        invoice_no: text(r[c.no]).slice(0, 60),
        invoice_date: isoDate(r[c.date]),
        invoice_value: num(r[c.value]),
        taxable_value: num(r[c.taxable]),
        igst: num(r[c.igst]), cgst: num(r[c.igst + 1]), sgst: num(r[c.igst + 2]), cess: num(r[c.igst + 3]),
        place_of_supply: text(r[c.pos]).slice(0, 60),
        reverse_charge: /^y/i.test(text(r[c.rcm])),
        itc_available: !/^n/i.test(text(r[c.itc])),
        reason: text(r[c.reason]).slice(0, 300),
        filing_date: isoDate(r[c.filed]),
      });
    }
  }
  const notRead = OTHER.filter((n) => (tab.get(n) ?? []).some((r) => r.slice(0, 4).some((v) => GSTIN.test(text(v).toUpperCase()) || /^\d{2}[-/]\d{2}[-/]\d{4}$/.test(text(v)))));
  return { gstin, legalName: info("legal name"), period, periodTo, generatedOn: isoDate(info("date of generation")), lines, notRead };
}
