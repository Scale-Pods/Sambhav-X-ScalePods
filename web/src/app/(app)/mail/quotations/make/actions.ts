"use server";

import { revalidatePath } from "next/cache";
import { has } from "@/lib/access";
import { canUploadDocs, currentStaff } from "@/lib/auth";
import { call, userMessage } from "@/lib/db";
import { liveMailboxes, recentThread } from "@/lib/mail/live";
import { lastNumbers, numberInMail, pastRates, type Past } from "@/lib/quote/data";
import { cleanQuote, noInSubject, problems, type Company, type Quote } from "@/lib/quote/model";
import { readThread, type ReadResult } from "@/lib/quote/read";

const UUID = /^[0-9a-f-]{36}$/i, THREAD = /^[0-9a-f]{8,40}$/i;
async function may() { const me = await currentStaff().catch(() => null); return Boolean(me && canUploadDocs(me.role) && has(me, "mail")); }
const NO = "Your login cannot make quotations.";
type Done = { ok: true } | { ok: false; error: string };

export type Origin = { mailbox: string | null; thread: string | null; subject: string | null; prefill: "table" | "ai" | "none"; revisionOf: string | null; reason: string | null };
export async function saveQuote(id: string | null, quote: Quote, from: Origin): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  if (!(await may())) return { ok: false, error: NO };
  const q = cleanQuote(quote), wrong = problems(q).filter((p) => !/write the rate/.test(p)); // a draft may be kept before the rates are in
  if (wrong.length) return { ok: false, error: wrong[0] };
  if (from.revisionOf && !["discount", "specification", "quantity", "other"].includes(from.reason ?? "")) return { ok: false, error: "Choose why the quotation is revised" };
  try {
    const [r] = await call<{ id: string }>(`select public.save_quotation($1, $2::jsonb) id`, [id && UUID.test(id) ? id : null, JSON.stringify({ ...q, mailbox: from.mailbox, thread: from.thread && THREAD.test(from.thread) ? from.thread : null, subject: from.subject, prefill: from.prefill, revisionOf: from.revisionOf, reason: from.reason })]);
    revalidatePath("/mail/quotations", "layout");
    return { ok: true, id: r.id };
  } catch (e) { return { ok: false, error: userMessage(e) }; }
}

/** The AI reads the enquiry of a conversation. Nothing is saved: the answer fills the empty boxes on the screen. */
export async function readMail(mb: string, thread: string): Promise<ReadResult> {
  if (!(await may())) return { ok: false, error: NO };
  if (!UUID.test(mb) || !THREAD.test(thread)) return { ok: false, error: "Bad request" };
  const box = (await liveMailboxes()).find((b) => b.id === mb);
  if (!box) return { ok: false, error: "That mailbox is not connected." };
  try { return await readThread(mb, await recentThread(box.id, thread, box.address)); } catch { return { ok: false, error: "The mail could not be read from Gmail. Please try again." }; }
}

/** Mails that already carry this number, and the numbers used last. `own` is the subject of the conversation being answered: finding the number there is right. */
export async function checkNumber(company: Company, no: string, date: string, own: string): Promise<{ used: { subject: string; day: string }[]; last: { no: string; day: string }[] }> {
  if (!(await may()) || (company !== "SPF" && company !== "SAI") || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return { used: [], last: [] };
  const [used, last] = await Promise.all([numberInMail(company, String(no).slice(0, 12), date), lastNumbers(company)]);
  const core = (s: string) => s.replace(/^\s*((re|fw|fwd)\s*:\s*)+/i, "").trim().toLowerCase();
  return { used: used.filter((u) => core(u.subject) !== core(String(own)) || noInSubject(own) === null), last };
}

export async function ratesFor(items: { heading: string; text: string }[], notId: string | null): Promise<(Past | null)[]> {
  if (!(await may()) || !Array.isArray(items)) return [];
  return pastRates(items.slice(0, 150).map((i) => ({ heading: String(i?.heading ?? "").slice(0, 300), text: String(i?.text ?? "").slice(0, 300) })), notId && UUID.test(notId) ? notId : null);
}

async function run(sql: string, args: unknown[]): Promise<Done> {
  if (!(await may())) return { ok: false, error: NO };
  try { await call(sql, args); revalidatePath("/mail/quotations", "layout"); return { ok: true }; } catch (e) { return { ok: false, error: userMessage(e) }; }
}
export async function setResult(id: string, result: "quoted" | "won" | "lost" | "no_reply", reason: string | null): Promise<Done> { return UUID.test(id) ? run(`select public.set_quotation_result($1, $2, $3)`, [id, result, reason]) : { ok: false, error: "Bad request" }; }
export async function setAside(id: string, aside: boolean): Promise<Done> { return UUID.test(id) ? run(`select public.set_quotation_aside($1, $2)`, [id, aside === true]) : { ok: false, error: "Bad request" }; }
