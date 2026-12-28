"use server";

import { revalidatePath } from "next/cache";
import { canUploadDocs, currentStaff } from "@/lib/auth";
import { has } from "@/lib/access";
import { call, userMessage } from "@/lib/db";
import { findPlates, type PlateChoice } from "@/lib/stockEntry";

// Stock typed in by hand. The database checks every value again, records who and when, and refuses what cannot be right.

export type Saved = { ok: true; plates: number[]; entries: { id: string; seq: number }[] } | { ok: false; error: string; ask?: boolean };

export async function saveStock(kind: "add" | "sell", data: unknown, anyway: boolean): Promise<Saved> {
  const me = await currentStaff().catch(() => null);
  if (!me || !canUploadDocs(me.role) || !has(me, "stock")) return { ok: false, error: "Your login cannot add stock." };
  const body = JSON.stringify(data ?? null);
  if ((kind !== "add" && kind !== "sell") || body.length > 60_000) return { ok: false, error: "That is too much at once." };
  try {
    const [r] = await call<{ out: { plates: number[]; entries: { id: string; seq: number }[] } }>(`select public.${kind === "add" ? "add_stock" : "sell_stock"}($1::jsonb, $2) as out`, [body, anyway === true]);
    revalidatePath("/", "layout");
    return { ok: true, ...r.out };
  } catch (e) {
    const error = userMessage(e);
    return { ok: false, error, ask: error.startsWith("Please check:") };
  }
}

export async function searchStock(term: string): Promise<PlateChoice[]> {
  return typeof term === "string" ? findPlates(term.slice(0, 60)).catch(() => []) : [];
}
