import "server-only";
import { isoDay, rupees2 } from "@/lib/money";
import type { OrderRow, TripRow } from "@/lib/orders";
import type { BrokerageRow, ExpenseRow, GpayRow, PayableRow, PettyRow, PurchaseRow, ReceivableRow, SalesRow } from "@/lib/payments";
import type { Item } from "./types";

// How each row is named in the archive. Used for the rows on screen and for "Select all".

const d = (v: unknown) => {
  const iso = isoDay(v);
  return iso ? new Date(iso + "T00:00:00Z").toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "2-digit", timeZone: "UTC" }) : "";
};
const join = (...parts: (string | null | undefined | false)[]) => parts.filter(Boolean).join(" · ");
const item = (ref: string, label: string, detail: string, doc?: string): Item => ({ ref, label: label.replace(/\s+/g, " ").trim().slice(0, 160) || "(no name)", detail: detail.slice(0, 200), ...(doc ? { doc } : {}) });

export const orderItem = (r: OrderRow) => item(r.order_key, join(r.order_no, r.client ?? "(no name)"), join(d(r.order_date), `${r.done_lines}/${r.lines} lines sent`, r.po_no));
export const tripItem = (r: TripRow) => item(r.ref, join(r.vehicle_no ?? "(no vehicle)", d(r.dispatch_date)), join(r.entity, r.grade, r.invoice_no, r.weight_kg && `${Math.round(Number(r.weight_kg))} kg`));
export const salesItem = (r: SalesRow) => item(r.ref, `invoice ${r.invoice_no ?? ""} ${r.client ?? ""}`, join(d(r.invoice_date), r.amount && rupees2(r.amount)), r.doc_key);
export const purchaseItem = (r: PurchaseRow) => item(r.ref, `invoice ${r.invoice_no ?? ""} ${r.vendor ?? ""}`, join(d(r.invoice_date), r.amount && rupees2(r.amount)), r.doc_key);
export const expenseItem = (r: ExpenseRow) => item(r.ref, `expense ${r.category ?? ""} ${r.vendor ?? ""}`, join(d(r.invoice_date), r.amount && rupees2(r.amount)), r.doc_key);
export const receivableItem = (r: ReceivableRow) => item(r.ref, `${r.invoice_no ?? ""} ${r.party ?? ""}`, join(d(r.invoice_date), r.pending && `owed ${rupees2(r.pending)}`), r.doc_key);
export const payableItem = (r: PayableRow) => item(r.ref, `${r.invoice_no ?? ""} ${r.vendor ?? ""}`, join(d(r.invoice_date), r.pending && `to pay ${rupees2(r.pending)}`), r.doc_key);
export const gpayItem = (r: GpayRow) => item(r.ref, `GPay ${r.description ?? ""}`, join(d(r.entered_at), r.for_whom, r.amount && rupees2(r.amount)));
export const pettyItem = (r: PettyRow) => item(r.ref, `${r.what ?? ""} by ${r.who ?? ""}`, join(d(r.entered_at), r.amount && rupees2(r.amount)));
export const brokerageItem = (r: BrokerageRow) => item(r.ref, `brokerage ${r.party ?? ""} ${r.broker ?? ""}`, join(d(r.entry_date), r.basic_amount && rupees2(r.basic_amount)));
