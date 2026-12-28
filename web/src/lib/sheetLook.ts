import "server-only";
import { q } from "./db";
import type { Picture } from "./picture";

// The exact copy of the stock and payment sheets: one picture per tab, made by tools/sync/sheet_looks.py. Read by the owner and administrators, like the other sheet copies.

export const LOOK_SOURCE = { WB1: "wb1_stock_ims", WB2: "wb2_stock_spf_rs", SPF: "spf_payment_better", SAI: "sai_payment_better" } as const;
export type LookBook = keyof typeof LOOK_SOURCE;
export type LookTab = { tab: string; changed_at: string; checked_at: string };

/** The tabs of the copy in the sheet's order. Empty when nothing has been copied yet (or this login may not see it). */
export async function lookTabs(book: LookBook): Promise<LookTab[]> {
  try {
    return await q<LookTab>(`select tab, changed_at, checked_at from public.sheet_looks where source_key = $1 order by position`, [LOOK_SOURCE[book]]);
  } catch (e) {
    if ((e as { code?: string }).code === "42P01") return []; // the table is not there yet: the page shows the live stock only
    throw e;
  }
}

export async function lookOf(book: LookBook, tab: string): Promise<Picture | null> {
  const rows = await q<{ look: Picture }>(`select look from public.sheet_looks where source_key = $1 and tab = $2`, [LOOK_SOURCE[book], tab]);
  return rows[0]?.look ?? null;
}
