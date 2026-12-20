"use server";

import { revalidatePath } from "next/cache";
import { canDecide, canUploadDocs, currentStaff } from "@/lib/auth";
import { call, userMessage } from "@/lib/db";

export type Result = { ok: true } | { ok: false; error: string };
const UUID = /^[0-9a-f-]{36}$/i;

async function run(allowed: (role?: string) => boolean, id: string, sql: string, params: unknown[]): Promise<Result> {
  const me = await currentStaff().catch(() => null);
  if (!me || !allowed(me.role)) return { ok: false, error: "Your role cannot do this." };
  if (!UUID.test(id)) return { ok: false, error: "Bad id" };
  try {
    await call(sql, params);
    revalidatePath("/mill-orders");
    return { ok: true };
  } catch (e) {
    return { ok: false, error: userMessage(e) };
  }
}

/** Kilograms received against one size of an uploaded PO; null clears it. */
export async function setReceived(lineId: string, kg: number | null): Promise<Result> {
  if (kg !== null && !Number.isFinite(kg)) return { ok: false, error: "Type a number" };
  return run(canUploadDocs, lineId, `select public.set_mill_po_received($1, $2)`, [lineId, kg]);
}

/** The mill's sales-order number, which comes back after the order is placed. */
export async function setSoNo(uploadId: string, so: string): Promise<Result> {
  return run(canUploadDocs, uploadId, `select public.set_mill_po_so($1, $2)`, [uploadId, so]);
}

export async function removePo(uploadId: string): Promise<Result> {
  return run(canDecide, uploadId, `select public.delete_mill_po($1)`, [uploadId]);
}
