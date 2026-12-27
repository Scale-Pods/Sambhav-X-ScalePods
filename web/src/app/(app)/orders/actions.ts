"use server";

import { revalidatePath } from "next/cache";
import { canUploadDocs, currentStaff } from "@/lib/auth";
import { call, userMessage } from "@/lib/db";

// Changes to an order typed into the app. Orders that come from the sheet are changed in the sheet.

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

export async function setTransport(orderId: string, transporter: string, vehicle: string): Promise<Result> {
  if (!UUID.test(orderId)) return { ok: false, error: "No such order" };
  return run(`select public.set_app_order_transport($1::uuid, $2, $3)`, [orderId, String(transporter).slice(0, 120), String(vehicle).slice(0, 80)]);
}
