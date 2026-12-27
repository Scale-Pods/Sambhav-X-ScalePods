// What can be entered on Invoices and payments, and which fields each kind asks for. Used by the form in the browser and the reader on the server.
export type Kind = "sales" | "purchase" | "expense" | "gpay" | "petty" | "brokerage";
export type Field = { key: string; label: string; type?: "date" | "number" | "company"; required?: boolean };

const company: Field = { key: "entity", label: "Company", type: "company", required: true };
const date: Field = { key: "doc_date", label: "Date", type: "date", required: true };
const amount: Field = { key: "amount", label: "Amount (₹)", type: "number", required: true };

export const KINDS: Record<Kind, { title: string; upload: string; reads: boolean; fields: Field[] }> = {
  sales: { title: "sales invoice", upload: "Upload an invoice", reads: true, fields: [company, { key: "doc_no", label: "Invoice number", required: true }, date, { key: "party", label: "Customer", required: true }, amount,
    { key: "credit_days", label: "Credit days", type: "number" }, { key: "salesperson", label: "Salesperson" }, { key: "po_no", label: "PO number" }, { key: "transporter", label: "Transporter" }] },
  purchase: { title: "purchase invoice", upload: "Upload an invoice", reads: true, fields: [company, { key: "doc_no", label: "Invoice number", required: true }, date, { key: "party", label: "Supplier", required: true }, amount,
    { key: "credit_days", label: "Credit days", type: "number" }, { key: "tds", label: "TDS (₹)", type: "number" }, { key: "broker", label: "Broker" }, { key: "purchased_for", label: "Purchased for" }, { key: "person", label: "Bought by" }] },
  expense: { title: "expense", upload: "Upload a bill", reads: true, fields: [company, { key: "category", label: "Type of expense", required: true }, date, { key: "party", label: "Paid to", required: true }, amount,
    { key: "doc_no", label: "Bill number" }, { key: "tds", label: "TDS (₹)", type: "number" }] },
  gpay: { title: "GPay payment", upload: "Attach a screenshot", reads: false, fields: [date, { key: "category", label: "What for", required: true }, { key: "party", label: "For whom" }, amount, { key: "person", label: "Paid by" }] },
  petty: { title: "cash expense", upload: "Attach a bill", reads: false, fields: [date, { key: "person", label: "Spent by", required: true }, { key: "category", label: "On what", required: true }, amount] },
  brokerage: { title: "brokerage", upload: "Attach a paper", reads: false, fields: [company, date, { key: "party", label: "Party", required: true }, { key: "broker", label: "Broker" }, { key: "weight", label: "Weight", type: "number" },
    { key: "rate", label: "Rate", type: "number" }, { key: "unit", label: "Unit" }, { ...amount, label: "Basic amount (₹)" }] },
};
