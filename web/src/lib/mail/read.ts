import "server-only";
import { serviceQuery } from "../db";
import { unseal } from "./crypto";
import { accessToken, gmail, type Message } from "./google";
import { parseMail, type ParsedMail } from "./parse";

// Reading Gmail at a pace it accepts. Mail content is read when it is needed and never written to the database.

const GAP_MS = 250; // between two calls: Gmail limits how much one mailbox may be read per minute
const WAITS_MS = [2_000, 5_000, 10_000, 20_000]; // after a refusal
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const nextSlot = new Map<string, number>(); // per mailbox: Gmail counts each one's limit on its own

export async function withRetry<T>(fn: () => Promise<T>, mailbox = ""): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    const at = Math.max(Date.now(), nextSlot.get(mailbox) ?? 0);
    nextSlot.set(mailbox, at + GAP_MS);
    await sleep(at - Date.now());
    try {
      return await fn();
    } catch (e) {
      if (attempt >= WAITS_MS.length || !(e instanceof Error) || !/said (403|429|5\d\d)|fetch failed/.test(e.message) || /insufficientPermissions|PERMISSION_DENIED/.test(e.message)) throw e;
      await sleep(WAITS_MS[attempt]);
    }
  }
}

const tokens = new Map<string, { token: string; until: number }>();
export async function tokenFor(mailboxId: string): Promise<string> {
  const hit = tokens.get(mailboxId);
  if (hit && hit.until > Date.now()) return hit.token;
  const [row] = await serviceQuery<{ token_enc: string }>(`select token_enc from public.mailbox_tokens where mailbox_id = $1`, [mailboxId]);
  if (!row) throw new Error("That mailbox is not connected.");
  const token = await accessToken(unseal(row.token_enc));
  tokens.set(mailboxId, { token, until: Date.now() + 45 * 60_000 });
  return token;
}

/** One conversation, read from Gmail now, oldest message first. */
export async function readThread(threadId: string): Promise<ParsedMail[]> {
  const [t] = await serviceQuery<{ mailbox_id: string; gmail_thread_id: string; address: string }>(
    `select t.mailbox_id, t.gmail_thread_id, m.address from public.mail_threads t join public.mailboxes m on m.id = t.mailbox_id where t.id = $1`, [threadId]);
  if (!t) throw new Error("No such conversation.");
  const token = await tokenFor(t.mailbox_id);
  const r = await withRetry(() => gmail<{ messages?: (Message & { labelIds?: string[]; snippet?: string })[] }>(token, `/threads/${t.gmail_thread_id}`, { format: "full" }), t.mailbox_id);
  const out: ParsedMail[] = [];
  for (const m of r.messages ?? []) {
    if (m.labelIds?.some((l) => l === "DRAFT" || l === "TRASH" || l === "SPAM")) continue;
    out.push(await parseMail(m, t.address, async (id) => (await withRetry(() => gmail<{ data?: string }>(token, `/messages/${m.id}/attachments/${id}`), t.mailbox_id)).data ?? ""));
  }
  if (!out.length) throw new Error("The conversation is no longer in Gmail.");
  return out;
}
