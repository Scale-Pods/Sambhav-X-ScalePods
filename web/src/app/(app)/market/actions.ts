"use server";

import { revalidatePath } from "next/cache";
import { canExport, currentStaff } from "@/lib/auth";
import { call, userMessage } from "@/lib/db";
import { marketAll, readFilters } from "@/lib/market/data";

export type Result = { ok: true; changed?: number } | { ok: false; error: string };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function assign(ids: string[], staffId: string): Promise<Result> {
  if (staffId && !UUID.test(staffId)) return { ok: false, error: "Choose who to assign to" };
  if (ids.length === 0 || !ids.every((i) => UUID.test(i))) return { ok: false, error: "Nothing to assign" };
  const [row] = await call<{ n: number }>(`select public.market_assign($1::uuid[], $2::uuid) as n`, [ids, staffId || null]);
  revalidatePath("/market", "layout");
  return { ok: true, changed: row.n };
}

/** Give one company to a person; an empty person takes it back. */
export async function assignOne(companyId: string, staffId: string): Promise<Result> {
  const me = await currentStaff().catch(() => null);
  if (!me || !canExport(me.role)) return { ok: false, error: "Only the owner or an administrator can assign companies" };
  try {
    return await assign([companyId], staffId);
  } catch (e) {
    return { ok: false, error: userMessage(e) };
  }
}

/** Give every company the list's filters pick to a person. The filters are read again here, not a list of ids from the browser. */
export async function assignFiltered(search: Record<string, string>, staffId: string): Promise<Result> {
  const me = await currentStaff().catch(() => null);
  if (!me || !canExport(me.role)) return { ok: false, error: "Only the owner or an administrator can assign companies" };
  try {
    const rows = await marketAll(readFilters(search));
    return await assign(rows.map((r) => r.id), staffId);
  } catch (e) {
    return { ok: false, error: userMessage(e) };
  }
}

export async function logFollowup(companyId: string, status: string, nextDate: string, note: string): Promise<Result> {
  const me = await currentStaff().catch(() => null);
  if (!me) return { ok: false, error: "Your session has ended. Please sign in again." };
  if (!UUID.test(companyId)) return { ok: false, error: "Bad id" };
  if (nextDate && !/^\d{4}-\d{2}-\d{2}$/.test(nextDate)) return { ok: false, error: "Choose a date" };
  try {
    await call(`select public.market_log($1, $2, $3::date, $4)`, [companyId, status, nextDate || null, note]);
    revalidatePath("/market", "layout");
    return { ok: true };
  } catch (e) {
    return { ok: false, error: userMessage(e) };
  }
}
