"use server";

import { revalidatePath } from "next/cache";
import { canUploadDocs, currentStaff } from "@/lib/auth";
import { call, userMessage } from "@/lib/db";

export type Result = { ok: true } | { ok: false; error: string };
const UUID = /^[0-9a-f-]{36}$/i;

async function run(sql: string, params: unknown[]): Promise<Result> {
  const me = await currentStaff().catch(() => null);
  if (!me || !canUploadDocs(me.role)) return { ok: false, error: "Your role cannot do this." };
  try {
    await call(sql, params);
    revalidatePath("/mill-orders", "layout");
    return { ok: true };
  } catch (e) {
    return { ok: false, error: userMessage(e) };
  }
}

/** Kilograms received against one size; null clears it. */
export async function setReceived(lineId: string, kg: number | null): Promise<Result> {
  if (!UUID.test(lineId) || (kg !== null && !Number.isFinite(kg))) return { ok: false, error: "Type a number" };
  return run(`select public.set_mill_po_received($1, $2)`, [lineId, kg]);
}

/** The mill's sales-order number, which comes back after the order is placed. */
export async function setSoNo(uploadId: string, so: string): Promise<Result> {
  if (!UUID.test(uploadId)) return { ok: false, error: "Bad id" };
  return run(`select public.set_mill_po_so($1, $2)`, [uploadId, so]);
}

export type NewSize = { grade: string; thickness: number | null; width: number | null; length: number | null; rate: number | null; kg: number | null };

export async function addLine(poNo: string, s: NewSize): Promise<Result> {
  if (!s.thickness || !s.kg) return { ok: false, error: "A size needs a thickness and a quantity" };
  return run(`select public.add_mill_po_line($1, $2, $3, $4, $5, $6, $7)`, [poNo, s.grade, s.thickness, s.width, s.length, s.rate, s.kg]);
}
