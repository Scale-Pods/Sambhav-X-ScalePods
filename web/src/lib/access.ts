// What each person can see. The same rules are in the database (app.can, migration 20261231150000_staff_access), which is what
// enforces them; this file decides which menu items and pages to show. Plain module: used by server and browser code.

export const AREAS = [
  ["stock", "Stock", "Summary, plates, stock check, physical count and needs review"],
  ["mill", "Mill orders", "What is ordered from the mills and what has arrived"],
  ["orders", "Orders and dispatch", "Customer orders, dispatch and the vehicle register"],
  ["money", "Invoices and payments", "Who owes what, bills, expenses and reminders"],
  ["tally", "Tally and GST check", "The copy of the Tally books and the GST check"],
  ["mail", "Mail and leads", "Mailboxes, quotations, clients and IndiaMART leads"],
  ["market", "Market", "The companies in this person's states and towns"],
  ["documents", "Documents", "Documents, drafts and the dumping ground"],
  ["assistant", "Digital Brain", "Questions in plain words, answered only from the parts ticked here"],
] as const;

export type Area = (typeof AREAS)[number][0];
export type Who = { role?: string; sections?: string[] | null } | null | undefined;

export const isAdmin = (me: Who) => me?.role === "owner" || me?.role === "admin";

export function has(me: Who, area: Area): boolean {
  if (!me) return false;
  if (isAdmin(me)) return true;
  if (me.role === "partner_rs") return area === "stock"; // the outside partner sees their own stock book only (the database narrows it)
  return me.sections == null || me.sections.includes(area);
}

// what each page needs: every part listed, or "admin"
const PAGE_NEEDS: [string, Area[] | "admin"][] = [
  ["/summary", ["stock"]], ["/plates", ["stock"]], ["/stock-check", ["stock"]], ["/count", ["stock"]], ["/review", ["stock"]],
  ["/mill-orders", ["mill"]], ["/orders", ["orders"]], ["/payments", ["money"]], ["/tally", ["tally"]], ["/gst", ["tally"]], ["/mail", ["mail"]],
  ["/market", ["market"]], ["/documents", ["documents"]], ["/drafts", ["documents"]], ["/library", ["documents"]], ["/digital-brain", ["assistant"]],
  ["/forecasting", ["stock", "orders", "money"]], // it is worked out from all three
  ["/connectors", "admin"], ["/sheets", "admin"], ["/team", "admin"], ["/activity", "admin"],
];

/** May this person open this page? The home page and anything not listed are open to every login. */
export function canOpen(me: Who, path: string): boolean {
  const p = path.split(/[?#]/)[0];
  const need = PAGE_NEEDS.find(([prefix]) => p === prefix || p.startsWith(prefix + "/"))?.[1];
  if (!me) return false;
  if (!need) return true;
  return need === "admin" ? isAdmin(me) : need.every((a) => has(me, a));
}

/** What is ticked to begin with when a person of this role is added. The administrator can change any of it. */
export const ROLE_AREAS: Record<string, Area[]> = {
  approver: AREAS.map((a) => a[0]),
  accounts: ["money", "tally", "orders", "documents", "assistant"],
  sales: ["stock", "orders", "mail", "market", "assistant"],
  office: ["stock", "mill", "orders", "documents", "assistant"],
  viewer: ["stock", "orders"],
};

export const ROLES: [string, string, string][] = [
  ["sales", "Sales", "Adds and changes records in the parts they see"],
  ["office", "Office", "Adds and changes records in the parts they see; can count stock"],
  ["accounts", "Accounts", "Adds and changes records in the parts they see"],
  ["approver", "Approver", "As above, and can also remove or archive records"],
  ["viewer", "View only", "Can look, cannot change anything"],
  ["admin", "Administrator", "Sees everything and manages staff"],
  ["owner", "Owner", "Sees everything and manages staff"],
];
