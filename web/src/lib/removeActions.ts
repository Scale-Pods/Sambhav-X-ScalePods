"use server";

import { revalidatePath } from "next/cache";
import { call, userMessage } from "@/lib/db";

// Every "Remove" button in the app comes through here, and so does its Undo. (Orders, money rows and documents are archived instead: lib/archive.) Who may remove what is decided by the database
// (migrations 20261228100000, 20261229100000 and 20261231100000), which also keeps what was removed long enough to put it back.

const THINGS = {
  mill_po: "/mill-orders", mill_line: "/mill-orders", mill_invoice: "/mill-orders", weight: "/mill-orders",
  gst: "/gst", market_note: "/market",
  pay_payment: "/payments",
  order_file: "/orders", order_dispatch: "/orders",
  stock_entry: "/plates",
} as const;

export type Removable = keyof typeof THINGS;

export async function remove(kind: Removable, id: string): Promise<{ ok: boolean; error?: string; batch?: string }> {
  if (!(kind in THINGS) || typeof id !== "string" || !id || id.length > 400) return { ok: false, error: "Nothing to remove" };
  if (kind === "stock_entry" && !/^[0-9a-f-]{36}$/i.test(id)) return { ok: false, error: "Nothing to remove" };
  try {
    if (kind === "stock_entry") {
      // the stock book is never deleted from: a correcting entry takes the wrong one back (migration 20261231170000)
      const [r] = await call<{ id: string }>(`select public.remove_stock_entry($1::uuid) as id`, [id]);
      revalidatePath("/", "layout");
      return { ok: true, batch: "stock:" + r.id };
    }
    const [row] = await call<{ batch: string }>(`select public.remove_with_undo($1, $2) as batch`, [kind, id]);
    revalidatePath(THINGS[kind], "layout");
    return { ok: true, batch: row.batch };
  } catch (e) {
    return { ok: false, error: userMessage(e) };
  }
}

export async function undoRemove(batch: string): Promise<{ ok: boolean; error?: string }> {
  const stock = batch.startsWith("stock:"), id = stock ? batch.slice(6) : batch;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return { ok: false, error: "Nothing to undo" };
  try {
    await call(stock ? `select public.undo_stock_removal($1::uuid)` : `select public.undo_remove($1::uuid)`, [id]);
    revalidatePath("/", "layout");
    return { ok: true };
  } catch (e) {
    return { ok: false, error: userMessage(e) };
  }
}
