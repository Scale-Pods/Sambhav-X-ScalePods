"use server";

import { revalidatePath } from "next/cache";
import { call, userMessage } from "@/lib/db";

// Every "Remove" button in the app comes through here. Who may remove what is decided by the database functions themselves
// (migration 20261228100000_delete_options_and_mill_invoices), and each removal is written to the audit log there.

const THINGS = {
  mill_po: { sql: "select public.remove_mill_po($1)", path: "/mill-orders" },
  mill_line: { sql: "select public.remove_mill_po_line($1::uuid)", path: "/mill-orders" },
  mill_invoice: { sql: "select public.remove_mill_invoice($1::uuid)", path: "/mill-orders" },
  weight: { sql: "select public.remove_vehicle_weight($1::uuid)", path: "/mill-orders" },
  gst: { sql: "select public.remove_gst_return($1::uuid)", path: "/gst" },
  market_note: { sql: "select public.remove_market_note($1::uuid)", path: "/market" },
  document: { sql: "select public.remove_document($1::uuid)", path: "/documents" },
} as const;

export type Removable = keyof typeof THINGS;

export async function remove(kind: Removable, id: string): Promise<{ ok: boolean; error?: string }> {
  const thing = THINGS[kind];
  if (!thing || typeof id !== "string" || !id || id.length > 80) return { ok: false, error: "Nothing to remove" };
  try {
    await call(thing.sql, [id]);
    revalidatePath(thing.path, "layout");
    return { ok: true };
  } catch (e) {
    return { ok: false, error: userMessage(e) };
  }
}
