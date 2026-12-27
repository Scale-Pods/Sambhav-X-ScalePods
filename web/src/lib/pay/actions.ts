"use server";

import { revalidatePath } from "next/cache";
import { canUploadDocs, currentStaff } from "@/lib/auth";
import { call, userMessage } from "@/lib/db";

const KEY = /^[0-9a-f]{32}$|^[0-9a-f-]{36}$/i;

export async function markPaid(side: "in" | "out" | "exp", dueKey: string, amount: number, on: string): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  const me = await currentStaff().catch(() => null);
  if (!me || !canUploadDocs(me.role)) return { ok: false, error: "Your role cannot do this." };
  if (!["in", "out", "exp"].includes(side) || !KEY.test(dueKey) || !/^\d{4}-\d{2}-\d{2}$/.test(on)) return { ok: false, error: "Check the date" };
  if (!Number.isFinite(amount) || amount <= 0) return { ok: false, error: "Type the amount" };
  try {
    const [row] = await call<{ id: string }>(`select public.add_pay_payment($1, $2, $3, $4::date, '') as id`, [side, dueKey, amount, on]);
    revalidatePath("/payments", "layout");
    return { ok: true, id: row.id };
  } catch (e) {
    return { ok: false, error: userMessage(e) };
  }
}

/** The Undo of "Mark received" / "Mark paid". */
export async function unmarkPaid(id: string): Promise<{ ok: boolean; error?: string }> {
  if (!KEY.test(id)) return { ok: false, error: "Nothing to undo" };
  try {
    await call(`select public.remove_pay_payment($1::uuid)`, [id]);
    revalidatePath("/payments", "layout");
    return { ok: true };
  } catch (e) {
    return { ok: false, error: userMessage(e) };
  }
}
