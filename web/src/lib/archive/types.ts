// Archive: rows taken off the screens, one or many, that can be brought back (migration 20261231110000). Safe to import anywhere.

export type ArchiveKind = "order" | "trip" | "sales" | "purchase" | "expense" | "receivable" | "payable" | "gpay" | "petty" | "brokerage" | "mill_po" | "document" | "library";

/** One row as the archive knows it: what identifies it, and how it is shown in the Archived list. */
export type Item = { ref: string; doc?: string; label: string; detail?: string };

export type Section = "orders" | "payments" | "mill" | "documents" | "library";

/** The lists where "Select all" can reach beyond the page on screen. */
export type ListName =
  | "orders" | "trips" | "pay-sales" | "pay-purchases" | "pay-expenses" | "pay-receivables" | "pay-payables" | "pay-gpay" | "pay-cash" | "pay-brokerage"
  | `archived-${Section}`;

export const KIND_NAMES: Record<ArchiveKind, string> = {
  order: "Order", trip: "Vehicle trip", sales: "Sales invoice", purchase: "Purchase invoice", expense: "Expense", receivable: "Debtor", payable: "Creditor",
  gpay: "GPay payment", petty: "Small cash", brokerage: "Brokerage", mill_po: "Mill order", document: "Document", library: "Stored file",
};

/** The page of one order. Two customers can have the same number, so the customer part of the key goes along. */
export const orderHref = (no: string, key: string) => `/orders/${encodeURIComponent(no)}` + (key.includes("|") ? `?c=${encodeURIComponent(key.slice(key.indexOf("|") + 1))}` : "");
