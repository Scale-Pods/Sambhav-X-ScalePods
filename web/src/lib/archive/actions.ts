"use server";

import { revalidatePath } from "next/cache";
import { canDecide, currentStaff } from "@/lib/auth";
import { call, userMessage } from "@/lib/db";
import { ordersList, readOrderParams, tripsList } from "@/lib/orders";
import { brokerageList, expensesList, gpayList, payablesList, pettyList, purchasesList, readPayParams, receivablesList, salesList } from "@/lib/payments";
import { brokerageItem, expenseItem, gpayItem, orderItem, payableItem, pettyItem, purchaseItem, receivableItem, salesItem, tripItem } from "./items";
import { archivedRows } from "./list";
import type { ArchiveKind, Item, ListName, Section } from "./types";

// Archive and Restore. Who may do it is decided by the database (migration 20261231110000): the owner, administrators and approvers.

const UUID = /^[0-9a-f-]{36}$/i;
type Fail = { ok: false; error: string };

async function allowed(): Promise<boolean> {
  const me = await currentStaff().catch(() => null);
  return Boolean(me && canDecide(me.role));
}
const NOT_ALLOWED: Fail = { ok: false, error: "Only the owner, an administrator or an approver can do this." };

/** Takes rows off the screens. A large selection comes in parts that share one batch, so that one Undo brings all of it back. */
export async function archiveRows(kind: ArchiveKind, items: Item[], batch?: string): Promise<{ ok: true; batch: string; done: number; skipped: number } | Fail> {
  if (!(await allowed())) return NOT_ALLOWED;
  if (!Array.isArray(items) || !items.length || items.length > 2000 || (batch && !UUID.test(batch))) return { ok: false, error: "Choose what to archive" };
  try {
    const [row] = await call<{ r: { batch: string; done: number; skipped: number } }>(`select public.archive_rows($1, $2::jsonb, $3::uuid) as r`, [kind, JSON.stringify(items), batch ?? null]);
    revalidatePath("/", "layout");
    return { ok: true, ...row.r };
  } catch (e) {
    return { ok: false, error: userMessage(e) };
  }
}

async function run(sql: string, params: unknown[]): Promise<{ ok: true } | Fail> {
  if (!(await allowed())) return NOT_ALLOWED;
  try {
    await call(sql, params);
    revalidatePath("/", "layout");
    return { ok: true };
  } catch (e) {
    return { ok: false, error: userMessage(e) };
  }
}

export async function undoArchive(batch: string) {
  if (!UUID.test(batch)) return { ok: false, error: "Nothing to undo" };
  return run(`select public.restore_batch($1::uuid)`, [batch]);
}

export async function restoreRows(ids: string[]) {
  if (!Array.isArray(ids) || !ids.length || ids.length > 5000 || !ids.every((i) => UUID.test(i))) return { ok: false, error: "Choose what to restore" };
  return run(`select public.restore_rows($1::uuid[])`, [ids]);
}

/** Every row of a list as it is filtered now, not only the page on screen. */
export async function selectAll(list: ListName, params: Record<string, string>): Promise<{ ok: true; items: Item[] } | Fail> {
  if (!(await allowed())) return NOT_ALLOWED;
  try {
    if (list.startsWith("archived-")) {
      const { rows } = await archivedRows(list.slice("archived-".length) as Section, (params.q ?? "").trim().slice(0, 80), 1, true);
      return { ok: true, items: rows.map((r) => ({ ref: r.id, label: r.label ?? "" })) };
    }
    if (list === "orders" || list === "trips") {
      const p = { ...readOrderParams(params), all: true };
      return { ok: true, items: list === "orders" ? (await ordersList(p)).rows.map(orderItem) : (await tripsList(p)).rows.map(tripItem) };
    }
    const p = { ...readPayParams(params), all: true };
    const items =
      list === "pay-sales" ? (await salesList(p)).rows.map(salesItem)
      : list === "pay-purchases" ? (await purchasesList(p)).rows.map(purchaseItem)
      : list === "pay-expenses" ? (await expensesList(p)).rows.map(expenseItem)
      : list === "pay-receivables" ? (await receivablesList(p)).rows.map(receivableItem)
      : list === "pay-payables" ? (await payablesList(p)).rows.map(payableItem)
      : list === "pay-gpay" ? (await gpayList(p)).rows.map(gpayItem)
      : list === "pay-cash" ? (await pettyList(p)).rows.map(pettyItem)
      : list === "pay-brokerage" ? (await brokerageList(p)).rows.map(brokerageItem)
      : [];
    return { ok: true, items };
  } catch (e) {
    return { ok: false, error: userMessage(e) };
  }
}
