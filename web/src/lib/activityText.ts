// Turns the change history into plain sentences for the Activity page. Plain module (no server code), so it can be tried on its own.

export type Entry = { action: string; table: string | null; before: Record<string, unknown> | null; after: Record<string, unknown> | null };

export const SECTIONS = {
  stock: ["Stock", ["lots", "stock_movements", "count_sessions", "count_lines", "count_window_movements", "exceptions", "lot_costs"]],
  mill: ["Mill orders", ["mill_po_uploads", "mill_po_lines", "mill_invoices", "mill_receipts", "vehicle_weight_log"]],
  orders: ["Orders and dispatch", ["app_orders", "app_order_lines", "order_files", "order_dispatches", "order_hand_status", "orders", "dispatches"]],
  money: ["Invoices and payments", ["pay_entries", "pay_payments", "pay_edits", "pay_rows", "pay_mails", "pay_hidden", "payment_reminders", "customer_contacts", "bank_accounts", "sales_invoices", "sales_invoice_workflow", "purchase_invoices"]],
  documents: ["Documents", ["documents", "drafts", "library_files", "approval_requests"]],
  mail: ["Mail and leads", ["mailboxes", "mailbox_tokens", "mail_settings", "party_conflicts", "thread_classification", "parties", "quotations"]],
  market: ["Market", ["market_companies", "market_notes"]],
  tally: ["Tally and GST", ["gst_return_files", "tally_sync_requests", "tally_vouchers"]],
  admin: ["Staff and settings", ["staff", "market_staff_areas", "settings", "alert_trigger_rules", "sales_targets", "app_connectors"]],
} as const;
export type SectionKey = keyof typeof SECTIONS;

/** What one row of a table is called. */
const THING: Record<string, string> = {
  lots: "plate", stock_movements: "stock entry", count_sessions: "physical count", count_lines: "count line", count_window_movements: "movement during a count", exceptions: "review item",
  mill_po_uploads: "mill PO", mill_po_lines: "mill PO line", mill_invoices: "mill invoice", mill_receipts: "mill dispatch mail", vehicle_weight_log: "vehicle weight",
  app_orders: "order", app_order_lines: "order item", order_files: "order file", order_dispatches: "dispatch entry", order_hand_status: "order status", orders: "order", dispatches: "challan",
  pay_entries: "bill or expense", pay_payments: "payment", pay_edits: "payment sheet cell", pay_rows: "pending invoice", pay_mails: "payment from the mail", pay_hidden: "row", payment_reminders: "payment reminder", customer_contacts: "customer contact", bank_accounts: "bank account", sales_invoices: "sales invoice", sales_invoice_workflow: "invoice step", purchase_invoices: "purchase invoice",
  documents: "document", drafts: "draft", library_files: "filed document", approval_requests: "approval",
  mailboxes: "mailbox", mail_settings: "mail rule", party_conflicts: "client owner", thread_classification: "quotation result", parties: "client", quotations: "quotation",
  market_companies: "market company", market_notes: "market note", gst_return_files: "GST return", staff: "staff login", settings: "setting", alert_trigger_rules: "alert rule", sales_targets: "sales target", app_connectors: "connected service",
};

/** The history's own action names in words. */
const DONE: Record<string, string> = {
  stock_added: "Added stock", stock_sold: "Entered a sale", stock_entry_removed: "Removed a stock entry",
  order_added: "Added an order", order_removed: "Removed an order", order_line_sent: "Marked an order item", order_transport: "Changed an order's transport", order_status: "Set an order's status",
  order_file_added: "Attached a file to an order", order_file_removed: "Removed an order file", order_dispatch_added: "Added dispatch details", order_dispatch_removed: "Removed dispatch details",
  pay_entry_added: "Added a bill or expense", pay_entry_removed: "Removed a bill or expense", payment_marked: "Marked a payment", payment_removed: "Removed a payment", pay_row_removed: "Archived a row", archived: "Archived", restored: "Restored",
  mill_po_uploaded: "Uploaded a mill PO", mill_po_added: "Added a mill PO", mill_po_line_added: "Added a mill PO line", mill_po_removed: "Removed a mill PO", mill_po_line_removed: "Removed a mill PO line", mill_po_received: "Marked material received",
  mill_invoice_added: "Added a mill invoice", mill_invoice_removed: "Removed a mill invoice", vehicle_weight_removed: "Removed a vehicle weight",
  document_confirmed: "Confirmed a document", document_corrected: "Corrected and confirmed a document", document_rejected: "Rejected a document", document_removed: "Removed a document", draft_created: "Created a draft",
  library_file_added: "Filed a document", gst_return_uploaded: "Uploaded a GST return", gst_return_removed: "Removed a GST return",
  market_assigned: "Assigned market companies", market_note_removed: "Removed a market note",
  login_created: "Created a staff login", login_off: "Switched off a login", login_on: "Switched on a login", login_removed: "Removed a login", staff_changed: "Changed a staff member's access",
  removal_undone: "Undid a removal", mail_outcome: "Marked a quotation result", mail_rule: "Changed a mail rule", client_owner: "Decided who a client belongs to",
  mailbox_connected: "Connected a mailbox", mailbox_disconnected: "Disconnected a mailbox", reminder_sent: "Sent a payment reminder", quotation_sent: "Sent a quotation",
  connector_saved: "Connected a service", connector_switched: "Switched a service on or off", connector_limit: "Changed a service's daily limit", connector_removed: "Removed a connected service",
};
const GENERIC = ["insert", "update", "delete"];
// when one press of a button wrote several tables, the one that says what the person did
const LEAD = ["mill_receipts", "dispatches", "count_sessions", "count_lines", "count_window_movements", "documents", "approval_requests", "market_notes", "exceptions"];

const s = (v: unknown) => (typeof v === "string" || typeof v === "number" ? String(v).trim() : "");
const num = (v: unknown) => (Number.isFinite(Number(v)) && s(v) !== "" ? new Intl.NumberFormat("en-IN", { maximumFractionDigits: 2 }).format(Number(v)) : "");

/** The few words that identify the record: a number, a name, a file. */
export function facts(e: Entry): string {
  const d = { ...(e.before ?? {}), ...(e.after ?? {}) } as Record<string, unknown>;
  const out: string[] = [];
  const add = (label: string, v: unknown) => { const t = s(v); if (t) out.push(label ? `${label} ${t}` : t); };
  add("", d.number ?? d.plate_no ?? d.heat_no);
  add("order", d.order_no); add("no.", d.quote_no);
  add("PO", d.po_no); add("invoice", d.invoice_no ?? d.invoice); add("challan", d.challan_no ?? d.challan);
  add("", d.party ?? d.party_name ?? d.client ?? d.customer_name ?? d.buyer ?? d.salesperson);
  add("", d.fy_quarter);
  add("", d.name ?? d.full_name ?? d.address ?? d.title ?? d.rule);
  add("", d.file ?? d.file_name ?? d.original_filename);
  add("vehicle", d.vehicle_no);
  if (s(d.pieces)) out.push(`${num(d.pieces)} pcs`);
  if (s(d.kg ?? d.received_kg)) out.push(`${num(d.kg ?? d.received_kg)} kg`);
  if (s(d.amount)) out.push(`₹${num(d.amount)}`);
  if (e.table === "pay_edits") add(s(d.field).replace("_", " ") + ":", s(d.value) || "(emptied)");
  if (e.action === "order_status") add("now", (e.after?.status as string) || "Auto");
  if (e.action === "staff_changed") add("role", d.role);
  if (e.action === "archived" || e.action === "restored") { const thing = ARCHIVED[s(d.kind)]?.[1] ?? "row"; if (s(d.count)) out.push(plural(Number(d.count), thing)); }
  add("", d.competitor); add("", d.key); add("", d.note ?? d.message);
  return out.join(" · ").slice(0, 220);
}

/** What was archived, by the archive's own word for it: the section it belongs to and what one of them is called. */
export const ARCHIVED: Record<string, [SectionKey, string]> = {
  library: ["documents", "filed document"], document: ["documents", "document"], order: ["orders", "order"], trip: ["orders", "vehicle trip"], mill_po: ["mill", "mill PO"],
  sales: ["money", "sales invoice"], purchase: ["money", "purchase invoice"], expense: ["money", "expense"], gpay: ["money", "GPay payment"], petty: ["money", "petty cash entry"], brokerage: ["money", "brokerage entry"],
  receivable: ["money", "receivable"], payable: ["money", "payable"],
};
const kindOf = (e: Entry) => s(e.after?.kind ?? e.before?.kind);

function sectionOf(table: string | null, e: Entry, group: Entry[]): SectionKey | null {
  // a restore does not say what it restored; the rows it took out of the archive do
  if (table === "pay_hidden") return ARCHIVED[kindOf(e) || kindOf(group.find(kindOf) ?? e)]?.[0] ?? null;
  return (Object.keys(SECTIONS) as SectionKey[]).find((k) => (SECTIONS[k][1] as readonly string[]).includes(table ?? "")) ?? null;
}

const plural = (n: number, word: string) => `${n} ${n === 1 ? word : word.endsWith("entry") ? word.slice(0, -1) + "ies" : word + (word.endsWith("s") || word.endsWith("x") ? "es" : "s")}`;

/** One press of a button, however many rows it wrote, as one line. */
export function describe(entries: Entry[]): { section: SectionKey | null; what: string; detail: string } {
  const named = entries.filter((e) => !GENERIC.includes(e.action));
  if (named.length) {
    const first = named[0], same = named.filter((e) => e.action === first.action);
    const what = (DONE[first.action] ?? first.action.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase())) + (same.length > 1 ? ` (${same.length})` : "");
    return { section: sectionOf(first.table, first, entries), what, detail: same.slice(0, 3).map(facts).filter(Boolean).join("; ") + (same.length > 3 ? "; …" : "") };
  }
  const lead = LEAD.map((t) => entries.find((e) => e.table === t)).find(Boolean) ?? entries[0];
  const same = entries.filter((e) => e.table === lead.table && e.action === lead.action);
  const thing = THING[lead.table ?? ""] ?? (lead.table ?? "record").replace(/_/g, " ");
  const plates = entries.filter((e) => e.table === "stock_movements" && e.action === "insert").length;
  const extra = lead.table !== "stock_movements" && plates ? ` · ${plural(plates, "stock entry")}`.replace("entrys", "entries") : "";
  const status = s(lead.after?.status);
  let what: string;
  if (lead.table === "mill_receipts" && status === "approved") what = "Approved a mill dispatch mail";
  else if (lead.table === "mill_receipts" && status === "rejected") what = "Set aside a mill dispatch mail";
  else if (lead.table === "dispatches" && lead.action === "insert") what = "Posted a challan to stock";
  else if (lead.table === "dispatches" && status === "cancelled") what = "Took back a challan";
  else if (lead.table === "count_lines" && lead.action === "insert") what = "Counted a plate";
  else if (lead.table === "documents" && lead.action === "insert") what = "Uploaded a document";
  else if (lead.table === "exceptions" && status && status !== "open") what = "Settled a review item";
  else what = `${lead.action === "insert" ? "Added" : lead.action === "delete" ? "Removed" : "Changed"} ${same.length > 1 ? plural(same.length, thing) : `${/^[aeiou]/i.test(thing) ? "an" : "a"} ${thing}`}`;
  return { section: sectionOf(lead.table, lead, entries), what, detail: (same.slice(0, 3).map(facts).filter(Boolean).join("; ") + (same.length > 3 ? "; …" : "") + extra).replace(/^ · /, "") };
}
