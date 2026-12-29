// The columns of the payment sheets, in the client's order and widths. Plain module: used by the server and the grid in the browser.

export type Side = "in" | "out" | "exp";
export type Column = { k: string; h: string; w: number; al: "L" | "C" | "R"; bold?: boolean; /** changed by typing */ edit?: "text" | "days" | "money"; /** opens the money window */ pay?: boolean; check?: boolean; link?: boolean; /** the heading can narrow the list to some of its values */ pick?: boolean };
export type Change = { field: string; by: string | null; at: string };
export type Paid = { id: string; amount: number; on: string; note: string | null; by: string | null; /** closed without money: TDS, charges, rounding */ less: boolean };
export type Line = {
  key: string; side: Side; entity: "SPF" | "SAI"; invoice: string; party: string; amount: number; received: number; pending: number; due: string | null; late: number; url: string | null;
  colour: string; rowId: string | null; /** who added it, for a row that is not from the sheet */ added: string | null; changes: Change[]; paid: Paid[]; v: Record<string, string>;
};

const c = (k: string, h: string, w: number, al: Column["al"] = "C", more: Partial<Column> = {}): Column => ({ k, h, w, al, ...more });
const RED = "ff0000", GREEN = "00ff00";
/** The colour of PENDING AMT: what was chosen here, else what the team gave it in the sheet. */
export const colourOf = (chosen: string, sheet?: string) => (chosen === "red" ? RED : chosen === "green" ? GREEN : chosen === "none" ? "ffffff" : /^[0-9a-f]{6}$/.test(sheet ?? "") ? sheet! : "ffffff");

const SALE = [c("no", "NO", 42), c("kind", "TYPE", 66, "C", { edit: "text", pick: true }), c("person", "PERSON", 80, "C", { edit: "text", pick: true }), c("po_no", "PO. NO.", 110, "C", { edit: "text" }), c("invoice_no", "INV NO", 94), c("invoice_date", "INV DATE", 80),
  c("credit_days", "DAYS", 44, "C", { edit: "days" }), c("due_date", "DUE DATE", 80), c("dued", "DUED", 66, "C", { bold: true, pick: true }), c("party", "PARTY NAME", 320, "C", { pick: true }), c("amount", "AMT", 110, "R"), c("received", "RECEIVED", 110, "R", { pay: true }), c("pending", "PENDING AMT", 116, "R", { bold: true, pay: true })];
const PUR = [c("no", "NO", 42), c("checked", "CHECK", 48, "C", { check: true }), c("when", "WHEN", 72), c("invoice_no", "INV NO", 124), c("invoice_date", "INV DATE", 80), c("file", "INV 🔗", 48, "C", { link: true }), c("person", "BUY", 72, "C", { edit: "text", pick: true }),
  c("purchased_for", "FOR", 150, "C", { edit: "text", pick: true }), c("credit_days", "DAYS", 44, "C", { edit: "days" }), c("due_date", "DUE DATE", 80), c("dued", "DUED", 66, "C", { bold: true, pick: true }), c("broker", "BROKER", 110, "C", { edit: "text", pick: true }), c("party", "PARTY NAME", 280, "C", { pick: true }),
  c("amount", "AMT", 110, "R"), c("received", "ADVANCE", 104, "R", { pay: true }), c("tds", "TDS", 74, "R", { edit: "money" }), c("pending", "PENDING AMT", 116, "R", { bold: true, pay: true }), c("remark", "REMARK", 170, "C", { edit: "text" })];
const EXP = [c("no", "NO.", 42), c("category", "TYPE", 150, "C", { edit: "text", pick: true }), c("invoice_no", "INV NO", 130), c("invoice_date", "INV DATE", 80), c("file", "INV 🔗", 48, "C", { link: true }), c("party", "PARTY NAME", 330, "C", { pick: true }), c("amount", "AMT", 110, "R"),
  c("received", "ADVANCE", 104, "R", { pay: true }), c("tds", "TDS", 74, "R", { edit: "money" }), c("pending", "PENDING AMT", 116, "R", { bold: true, pay: true }), c("remark", "REMARK", 190, "C", { edit: "text" })];

export function columnsOf(tab: string): Column[] {
  if (tab === "M Pur") return PUR;
  if (tab === "Exp") return EXP;
  return tab === "M Sale" ? [...SALE, c("overdue", "OVERDUE", 66), c("remark", "REMARK", 200, "C", { edit: "text" })] : [...SALE, c("remark", "REMARK", 200, "C", { edit: "text" })];
}
/** Done has the same columns, read only, with when and by whom; what was still pending when it was closed or taken off the sheet comes last. */
export function doneColumns(tab: string): Column[] {
  const same = columnsOf(tab).filter((x) => !["checked", "when", "dued", "overdue", "pending"].includes(x.k)).map((x): Column => ({ ...x, edit: undefined, pay: undefined }));
  return [...same, c("done_on", "DONE ON", 80, "C", { bold: true }), c("how", "DONE BY", 170, "C", { pick: true }), c("pending", "PENDING WHEN CLOSED", 170, "R")];
}
