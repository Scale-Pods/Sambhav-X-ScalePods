"use server";

import { has } from "@/lib/access";
import { canSeeBusiness, canUploadDocs, currentStaff } from "@/lib/auth";
import { findCustomer, type Entity, type Guess, type MailClue, type Owing } from "@/lib/mail/remind";
import { ourAccount } from "@/lib/bank/data";
import type { PayTo, RemRow } from "@/lib/reminderMail";
import { contactOf, historyOf, reminderRows, type Contact, type Sent } from "@/lib/reminders";

export type Statement = { party: string; entity: Entity; asOf: string; overdue: RemRow[]; soon: RemRow[]; history: Sent[]; contact: Contact; payTo: PayTo | null };
export type Found = { ok: true; guesses: Guess[]; owing: Owing[]; first: Statement | null } | { ok: false; error: string };

/** The amounts a customer owes are shown here, so it takes the Invoices & payments section as well as Mail. */
async function allowed() {
  const me = await currentStaff().catch(() => null);
  return Boolean(me && canSeeBusiness(me.role) && canUploadDocs(me.role) && has(me, "mail") && has(me, "money"));
}
async function statement(party: string, entity: Entity): Promise<Statement> {
  const [r, history, contact, payTo] = await Promise.all([reminderRows(party, entity), historyOf(party), contactOf(party), ourAccount(entity)]);
  return { party, entity, ...r, history, contact, payTo };
}
const strings = (v: unknown, n: number, len: number) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string").slice(0, n).map((x) => x.slice(0, len)) : []);

/** Who this conversation is with, and what they owe. Reads only. */
export async function reminderForMail(clue: MailClue): Promise<Found> {
  if (!(await allowed())) return { ok: false, error: "Your login does not include Invoices & payments." };
  try {
    const { guesses, owing } = await findCustomer({ subjects: strings(clue?.subjects, 30, 400), files: strings(clue?.files, 60, 200), people: strings(clue?.people, 80, 200) });
    return { ok: true, guesses, owing, first: guesses[0]?.sure ? await statement(guesses[0].party, guesses[0].entity) : null };
  } catch { return { ok: false, error: "The unpaid invoices could not be read. Please try again." }; }
}

export async function reminderFor(party: string, entity: Entity): Promise<{ ok: true; s: Statement } | { ok: false; error: string }> {
  if (!(await allowed()) || typeof party !== "string" || !party.trim()) return { ok: false, error: "Your login does not include Invoices & payments." };
  try { return { ok: true, s: await statement(party.slice(0, 200), entity === "SAI" ? "SAI" : "SPF") }; } catch { return { ok: false, error: "The unpaid invoices could not be read. Please try again." }; }
}
