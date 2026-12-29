"use server";

import { revalidatePath } from "next/cache";
import { canUploadDocs, currentStaff } from "@/lib/auth";
import { call, userMessage } from "@/lib/db";

const KEY = /^[0-9a-f]{32}$|^[0-9a-f-]{36}$/i;

export async function markPaid(side: "in" | "out" | "exp", dueKey: string, amount: number, on: string, note = "", close = false): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  const me = await currentStaff().catch(() => null);
  if (!me || !canUploadDocs(me.role)) return { ok: false, error: "Your role cannot do this." };
  if (!["in", "out", "exp"].includes(side) || !KEY.test(dueKey) || !/^\d{4}-\d{2}-\d{2}$/.test(on)) return { ok: false, error: "Check the date" };
  if (!Number.isFinite(amount) || amount <= 0) return { ok: false, error: "Type the amount" };
  try {
    const [row] = await call<{ id: string }>(`select array_to_string(public.add_pay_money($1, $2, $3, $4::date, $5, $6), ',') as id`, [side, dueKey, amount, on, note.slice(0, 300), close]);
    revalidatePath("/payments", "layout");
    return { ok: true, id: row.id };
  } catch (e) {
    return { ok: false, error: userMessage(e) };
  }
}

/** The Undo of "Mark received" / "Mark paid". */
export async function unmarkPaid(id: string): Promise<{ ok: boolean; error?: string }> {
  const ids = String(id).split(",");
  if (ids.length > 2 || !ids.every((x) => KEY.test(x))) return { ok: false, error: "Nothing to undo" };
  try {
    await call(`select public.remove_pay_payment(x) from unnest($1::uuid[]) x`, [ids]);
    revalidatePath("/payments", "layout");
    return { ok: true };
  } catch (e) {
    return { ok: false, error: userMessage(e) };
  }
}

type Done = { ok: true; id?: string } | { ok: false; error: string };
const UUID = /^[0-9a-f-]{36}$/i;
async function run(sql: string, params: unknown[], say = "Your role cannot do this."): Promise<Done> {
  const me = await currentStaff().catch(() => null);
  if (!me || !canUploadDocs(me.role)) return { ok: false, error: say };
  try {
    const [row] = await call<{ id: string }>(sql, params);
    revalidatePath("/payments", "layout");
    return { ok: true, id: row?.id };
  } catch (e) {
    return { ok: false, error: userMessage(e) };
  }
}
const bad: Done = { ok: false, error: "That row is no longer in the list" };

/** One cell of the payment sheet, changed by hand. */
export async function setPayCell(side: "in" | "out" | "exp", key: string, field: string, value: string): Promise<Done> {
  return ["in", "out", "exp"].includes(side) && KEY.test(key) ? run(`select public.set_pay_cell($1, $2, $3, $4)`, [side, key, field, String(value).slice(0, 300)]) : bad;
}
/** Done back to Pending, or a row put there by hand to Done. */
export async function keepPayRow(id: string, keep: boolean): Promise<Done> { return UUID.test(id) ? run(`select public.keep_pay_row($1::uuid, $2)`, [id, keep]) : bad; }
/** An invoice of the form's log that is on no pending list. */
export async function takeFormInvoice(side: "in" | "out", docKey: string, paid: boolean): Promise<Done> { return KEY.test(docKey) ? run(`select public.take_form_invoice($1, $2, $3) as id`, [side, docKey, paid]) : bad; }
export async function untakeFormInvoice(id: string): Promise<Done> { return UUID.test(id) ? run(`select public.untake_form_invoice($1::uuid)`, [id]) : bad; }
/** A payment found in the mail: booked on the ticked invoices, set aside, or either taken back. */
export async function takePayMail(id: string, lines: { side: string; key: string; amount: number; close?: boolean }[]): Promise<Done> {
  if (!UUID.test(id) || !Array.isArray(lines) || lines.length < 1 || lines.length > 60 || lines.some((l) => !KEY.test(l.key) || !(l.amount > 0))) return { ok: false, error: "Tick the invoices it pays" };
  return run(`select public.take_pay_mail($1::uuid, $2::jsonb)`, [id, JSON.stringify(lines)]);
}
export async function setPayMail(id: string, back: boolean): Promise<Done> { return UUID.test(id) ? run(`select public.set_pay_mail($1::uuid, $2)`, [id, back]) : bad; }
/** Several payment mails that are entered already, cleared from the list in one go. */
export async function clearPayMails(ids: string[], back = false): Promise<Done> {
  return Array.isArray(ids) && ids.length > 0 && ids.length <= 120 && ids.every((x) => UUID.test(x)) ? run(`select public.set_pay_mail(x, $2) from unnest($1::uuid[]) x`, [ids, back]) : bad;
}
