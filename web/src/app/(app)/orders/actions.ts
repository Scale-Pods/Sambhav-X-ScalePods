"use server";

import { revalidatePath } from "next/cache";
import { canUploadDocs, currentStaff } from "@/lib/auth";
import { call, userMessage } from "@/lib/db";

// Changes made to orders in the app. Items can be marked sent only on an order typed into the app (sheet orders follow the sheet's
// ticks); a status can be chosen by hand on any order, and is kept in the app only.

export type Result = { ok: true } | { ok: false; error: string };
const UUID = /^[0-9a-f-]{36}$/i;

async function run(sql: string, params: unknown[]): Promise<Result> {
  const me = await currentStaff().catch(() => null);
  if (!me || !canUploadDocs(me.role)) return { ok: false, error: "Your role cannot do this." };
  try {
    await call(sql, params);
    revalidatePath("/orders", "layout");
    return { ok: true };
  } catch (e) {
    return { ok: false, error: userMessage(e) };
  }
}

export async function markSent(lineId: string, sent: boolean): Promise<Result> {
  if (!UUID.test(lineId)) return { ok: false, error: "No such item" };
  return run(`select public.set_app_order_line_sent($1::uuid, $2)`, [lineId, sent === true]);
}

/** "" goes back to following the sent ticks. `before` is what was chosen until now, for Undo. */
export async function setStatus(orderKey: string, status: string): Promise<{ ok: boolean; error?: string; before?: string }> {
  const me = await currentStaff().catch(() => null);
  if (!me || !canUploadDocs(me.role)) return { ok: false, error: "Your role cannot do this." };
  if (!["", "Open", "Complete", "Closed"].includes(status)) return { ok: false, error: "Choose open, complete or closed" };
  try {
    const [row] = await call<{ before: string }>(`select public.set_order_status($1, $2) as before`, [String(orderKey).slice(0, 300), status]);
    revalidatePath("/orders", "layout");
    return { ok: true, before: row.before };
  } catch (e) {
    return { ok: false, error: userMessage(e) };
  }
}
