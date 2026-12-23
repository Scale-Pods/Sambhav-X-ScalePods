import "server-only";
import { serviceQuery } from "../db";
import { unseal } from "./crypto";
import { accessToken, gmail, type Message } from "./google";
import { clean, parseMail } from "./parse";
import { finalizeThreads } from "./pipeline";
import { withRetry } from "./read";
import { archiveBoxes, type ArchiveBox } from "./scope";

// Records which mail the connected mailboxes hold: sender, recipients, date, subject, Gmail ids and attachment names. Replaces two n8n flows:
//   "Live mail"           -> syncNew():  what arrived since the last round
//   "Email fetching flow" -> backfill(): everything back to MAIL_BACKFILL_FROM (January 2012 if unset), one month at a time, newest first (only when MAIL_BACKFILL=on)
// The text of a mail and its files are NOT stored: they stay in Gmail and are read from there when needed (read.ts).
// Running again is always safe. A run stops at its time limit and the next one carries on.

/** The oldest month to fetch. MAIL_BACKFILL_FROM=2026-10 keeps a trial run small; moving it earlier later carries on from where the trial stopped. */
function historyFrom(): string {
  const v = (process.env.MAIL_BACKFILL_FROM ?? "").trim();
  if (!v) return "2012-01";
  if (/^20\d\d-(0[1-9]|1[0-2])$/.test(v)) return v;
  throw new Error(`MAIL_BACKFILL_FROM must look like 2026-10, not "${v.slice(0, 20)}"`); // never guess: a typo must not fetch everything
}
const PARALLEL = 3;

export type Skipped = { id: string; reason: string };
export type ArchiveResult = { address: string; stored: number; skipped?: number; month?: string; backfillDone?: boolean; error?: string };

/** A problem with Gmail or the database as a whole (a refusal, a timeout, a lost connection): the run stops and the next one carries on. Anything else is one mail's own trouble. */
const WHOLE_RUN = /said (401|403|429|5\d\d)|fetch failed|timeout|timed out|ECONN|ENOTFOUND|EAI_AGAIN|Connection terminated|too many clients|MAIL_TOKEN_KEY|is not set/i;

export async function storeMessage(box: ArchiveBox, token: string, id: string): Promise<boolean> {
  let m: Message & { labelIds?: string[]; snippet?: string };
  try {
    m = await withRetry(() => gmail(token, `/messages/${id}`, { format: "full" }), box.id);
  } catch (e) {
    if (e instanceof Error && /said 404/.test(e.message)) return false; // deleted since it was listed
    throw e;
  }
  if (m.labelIds?.some((l) => l === "DRAFT" || l === "CHAT")) return false;
  const p = await parseMail(m, box.address, async (a) => (await withRetry(() => gmail<{ data?: string }>(token, `/messages/${id}/attachments/${a}`), box.id)).data ?? "");
  const files = p.files.map((f) => ({ filename: clean(f.filename), mime_type: f.mime, file_size: f.size }));

  // a mail outside the conversation's known dates empties first_message_at: that is how finalizeThreads knows to work the dates out again
  const save = () => serviceQuery(
    `with thr as (
       insert into public.mail_threads (mailbox_id, gmail_thread_id, subject, classify_status) values ($1::uuid, $2, $3, 'pending')
       on conflict (mailbox_id, gmail_thread_id) do update set subject = coalesce(public.mail_threads.subject, excluded.subject),
         first_message_at = case when $9::timestamptz < public.mail_threads.first_message_at or $9::timestamptz > public.mail_threads.last_message_at then null else public.mail_threads.first_message_at end
       returning id)
     insert into public.mail_messages (thread_id, gmail_message_id, direction, from_address, to_addresses, cc_addresses, sent_at, message_headers, has_attachments, attachments)
     select thr.id, $4, $5::mail_direction, $6, array(select jsonb_array_elements_text($7::jsonb)), array(select jsonb_array_elements_text($8::jsonb)),
            $9::timestamptz, $10::jsonb, $11::boolean, $12::jsonb from thr
     on conflict (thread_id, gmail_message_id) do nothing`,
    [box.id, p.gmailThreadId, p.subject, p.gmailMessageId, p.direction, p.from, JSON.stringify(p.to), JSON.stringify(p.cc), p.sentAt,
     JSON.stringify(p.headers), files.length > 0, JSON.stringify(files)],
  );
  // two mails of one new conversation saved at the same moment: the second is refused once, and goes in on a second try
  try { await save(); } catch (e) { if ((e as { code?: string }).code !== "23505") throw e; await save(); }
  return true;
}

/** Every message id Gmail has for a search (spam and trash are left out by Gmail itself). */
async function listIds(box: ArchiveBox, token: string, q: string): Promise<string[]> {
  const ids: string[] = [];
  let pageToken: string | undefined;
  do {
    const r = await withRetry(() => gmail<{ messages?: { id: string }[]; nextPageToken?: string }>(token, "/messages", { q: `${q} -in:drafts -in:chats`, maxResults: "500", ...(pageToken ? { pageToken } : {}) }), box.id);
    ids.push(...(r.messages ?? []).map((x) => x.id));
    pageToken = r.nextPageToken;
  } while (pageToken);
  return ids;
}

async function missing(box: ArchiveBox, ids: string[]): Promise<string[]> {
  if (!ids.length) return [];
  const have = new Set((await serviceQuery<{ id: string }>(
    `select x.gmail_message_id id from public.mail_messages x join public.mail_threads t on t.id = x.thread_id where t.mailbox_id = $1 and x.gmail_message_id = any($2::text[])`,
    [box.id, ids])).map((r) => r.id));
  return ids.filter((i) => !have.has(i));
}

/** Stores the listed messages until the time is up. `complete` is true when every one was handled. A mail that cannot be stored on its own account is skipped and
 *  reported, so one bad mail never holds up the rest of its mailbox; trouble with Gmail or the database as a whole still stops the run. */
async function storeAll(box: ArchiveBox, token: string, ids: string[], deadline: number): Promise<{ stored: number; skipped: Skipped[]; complete: boolean }> {
  let next = 0, stored = 0, failure: unknown;
  const skipped: Skipped[] = [];
  await Promise.all(Array.from({ length: Math.min(PARALLEL, ids.length) }, async () => {
    while (next < ids.length && !failure && Date.now() < deadline) {
      const id = ids[next++];
      try { if (await storeMessage(box, token, id)) stored++; }
      catch (e) {
        const reason = e instanceof Error ? e.message : "failed";
        if (WHOLE_RUN.test(reason)) failure ??= e;
        else { skipped.push({ id, reason: reason.slice(0, 200) }); console.warn(`[mail-archive] skipped ${box.address} ${id}: ${reason.slice(0, 200)}`); }
      }
    }
  }));
  if (failure) throw failure;
  return { stored, skipped, complete: next >= ids.length };
}

/** New mail since the last round (the first round looks one day back; older mail is the backfill's work). */
async function syncNew(box: ArchiveBox, token: string, deadline: number): Promise<{ stored: number; skipped: Skipped[] }> {
  const started = Math.floor(Date.now() / 1000);
  const since = Number(box.sync_cursor) || started - 86_400;
  const ids = await missing(box, await listIds(box, token, `after:${since - 3600}`)); // an hour of overlap: Gmail can list a mail late
  const r = await storeAll(box, token, ids.reverse(), deadline);
  if (r.complete) await serviceQuery(`update public.mailboxes set sync_cursor = $2 where id = $1`, [box.id, String(started)]); // every mail was tried: a skipped one is reported, not retried for ever
  return { stored: r.stored, skipped: r.skipped };
}

const monthStart = (m: string) => Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5, 7)) - 1, 1);
const addMonths = (m: string, n: number) => { const d = new Date(monthStart(m)); d.setUTCMonth(d.getUTCMonth() + n); return d.toISOString().slice(0, 7); };

async function backfill(box: ArchiveBox, token: string, deadline: number): Promise<{ stored: number; skipped: Skipped[]; month: string; done: boolean }> {
  const from = historyFrom();
  let month = box.backfill_cursor ?? new Date().toISOString().slice(0, 7);
  let stored = 0;
  const skipped: Skipped[] = [];
  if (!box.backfill_cursor) {
    const profile = await gmail<{ messagesTotal?: number }>(token, "/profile");
    await serviceQuery(`update public.mailboxes set backfill_from = $2::date, backfill_cursor = $3, messages_total = $4 where id = $1`, [box.id, `${from}-01`, month, profile.messagesTotal ?? null]);
  } else await serviceQuery(`update public.mailboxes set backfill_from = $2::date, backfill_done = false where id = $1`, [box.id, `${from}-01`]);
  while (Date.now() < deadline) {
    const all = await listIds(box, token, `after:${monthStart(month) / 1000 - 1} before:${monthStart(addMonths(month, 1)) / 1000}`);
    const todo = await missing(box, all);
    const r = await storeAll(box, token, todo, deadline);
    stored += r.stored;
    skipped.push(...r.skipped);
    // the proof for a month: what Gmail lists for it against what the database now holds. A month whose every mail was tried moves on, with the ones that
    // could not be stored counted as left, so it is marked incomplete rather than hidden.
    const left = (await missing(box, all)).length;
    await serviceQuery(
      `insert into public.mail_backfill_months (mailbox_id, month, gmail_count, stored_count, complete) values ($1, $2::date, $3, $4, $5)
       on conflict (mailbox_id, month) do update set gmail_count = excluded.gmail_count, stored_count = excluded.stored_count, complete = excluded.complete, checked_at = now()`,
      [box.id, `${month}-01`, all.length, all.length - left, r.complete && left === 0]);
    if (!r.complete) break;
    if (month <= from) {
      await serviceQuery(`update public.mailboxes set backfill_done = true where id = $1`, [box.id]);
      return { stored, skipped, month, done: true };
    }
    month = addMonths(month, -1);
    await serviceQuery(`update public.mailboxes set backfill_cursor = $2 where id = $1`, [box.id, month]);
  }
  return { stored, skipped, month, done: false };
}

/** One round over every mailbox: new mail first for all of them, then history with the time that is left, all mailboxes side by side. */
export async function archiveAll(budgetMs = 230_000): Promise<ArchiveResult[]> {
  const end = Date.now() + budgetMs;
  const boxes = await archiveBoxes();
  const results: ArchiveResult[] = boxes.map((b) => ({ address: b.address, stored: 0 }));
  const tokens: (string | null)[] = [];
  const fail = async (i: number, e: unknown) => {
    results[i].error = e instanceof Error ? e.message.slice(0, 300) : "failed";
    await serviceQuery(`update public.mailboxes set archive_error = $2 where id = $1`, [boxes[i].id, results[i].error]);
  };
  const skips: Skipped[][] = boxes.map(() => []);
  /** What the Mailboxes page shows: how many mails could not be copied, and why the first one failed. */
  const note = (i: number) => skips[i].length ? `${skips[i].length} mail(s) could not be copied and were skipped. First: ${skips[i][0].id}: ${skips[i][0].reason}`.slice(0, 400) : null;
  for (const [i, box] of boxes.entries()) {
    try {
      tokens[i] = await accessToken(unseal(box.token_enc));
      const r = await syncNew(box, tokens[i]!, Math.min(end, Date.now() + budgetMs / 4 / boxes.length));
      results[i].stored += r.stored; skips[i].push(...r.skipped);
    } catch (e) { await fail(i, e); }
  }
  // older mail is fetched only when asked for: a large mailbox can outgrow the database
  let pending: number[] = [];
  if (process.env.MAIL_BACKFILL === "on") {
    try {
      const from = historyFrom(); // a mailbox already finished is opened again when the start month has been moved earlier
      pending = boxes.map((_, i) => i).filter((i) => !results[i].error && (!boxes[i].backfill_done || (boxes[i].backfill_from ?? "").slice(0, 7) > from));
    } catch (e) { for (const i of boxes.keys()) await fail(i, e); } // new mail has been copied already; only the history waits
  }
  await Promise.all(pending.map(async (i) => {
    try {
      const r = await backfill(boxes[i], tokens[i]!, end);
      results[i].stored += r.stored; results[i].month = r.month; results[i].backfillDone = r.done; skips[i].push(...r.skipped);
    } catch (e) { await fail(i, e); }
  }));
  for (const [i, box] of boxes.entries()) {
    if (results[i].error) continue; // the failure was recorded above
    results[i].skipped = skips[i].length;
    await serviceQuery(`update public.mailboxes set archive_error = $2 where id = $1`, [box.id, note(i)]);
  }
  await finalizeThreads(boxes.map((b) => b.id), end + 30_000); // stops well inside the route's time limit; the rest is picked up next round
  return results;
}
