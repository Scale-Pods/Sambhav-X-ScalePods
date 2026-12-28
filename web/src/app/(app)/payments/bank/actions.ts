"use server";

import { revalidatePath } from "next/cache";
import { has } from "@/lib/access";
import { currentStaff } from "@/lib/auth";
import { blocked, canSaveBank, type Account } from "@/lib/bank/model";
import { call, userMessage } from "@/lib/db";

export type Whose = { side: "ours"; entity: "SPF" | "SAI" } | { side: "supplier"; party: string };
export type Done = { ok: true; id?: string } | { ok: false; error: string; ask?: boolean };
async function may() { const me = await currentStaff().catch(() => null); return Boolean(me && canSaveBank(me.role) && has(me, "money")); }
const NO = "Only the owner, an administrator, an approver or accounts can change bank details.";

/** Saves an account. A changed account number comes back with `ask`: the person confirms, and it is sent again with `change`. The database checks everything again. */
export async function saveBank(whose: Whose, a: Account, from: { source: "typed" | "bill"; invoice?: string | null }, change = false): Promise<Done> {
  if (!(await may())) return { ok: false, error: NO };
  const t = (v: unknown, n: number) => (typeof v === "string" ? v.trim().slice(0, n) : "");
  const x: Account = { holder: t(a?.holder, 120), bank: t(a?.bank, 80), branch: t(a?.branch, 160), account: t(a?.account, 30).replace(/\s/g, ""), ifsc: t(a?.ifsc, 20).toUpperCase().replace(/\s/g, ""), type: t(a?.type, 30) || "Current" };
  const wrong = blocked(x);
  if (wrong) return { ok: false, error: wrong };
  try {
    const [r] = await call<{ id: string }>(`select public.save_bank_account($1::jsonb, $2) id`, [JSON.stringify({ ...x, side: whose.side, entity: whose.side === "ours" ? whose.entity : null, party: whose.side === "supplier" ? t(whose.party, 200) : null, source: from.source, invoice: from.invoice ?? null }), change === true]);
    revalidatePath("/payments", "layout");
    return { ok: true, id: r.id };
  } catch (e) { const error = userMessage(e); return { ok: false, error, ask: error.startsWith("Please check:") }; }
}

/** Takes an account out of use, or puts it back. Nothing is deleted. */
export async function closeBank(id: string, close: boolean): Promise<Done> {
  if (!(await may())) return { ok: false, error: NO };
  if (!/^[0-9a-f-]{36}$/i.test(id)) return { ok: false, error: "Bad request" };
  try { await call(`select public.close_bank_account($1, $2)`, [id, close === true]); revalidatePath("/payments", "layout"); return { ok: true }; } catch (e) { return { ok: false, error: userMessage(e) }; }
}
