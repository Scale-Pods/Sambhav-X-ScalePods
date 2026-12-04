import "server-only";
import { serviceQuery } from "../db";
import { unseal } from "./crypto";
import { accessToken, gmail, type Message } from "./google";
import { clean, parseMail, storageName } from "./parse";
import { finalizeThreads } from "./pipeline";
import { archiveBoxes, type ArchiveBox } from "./scope";

// Copies the mail of the connected mailboxes into Supabase. Replaces two n8n flows:
//   "Live mail"           -> syncNew():  what arrived since the last round
//   "Email fetching flow" -> backfill(): everything back to January 2012, one month at a time, newest first
// A message is written in one statement together with its attachment rows, after its files are uploaded, so "it is in mail_messages" means it is complete.
// Running again is always safe. A run stops at its time limit and the next one carries on.

const HISTORY_FROM = "2012-01";
const PARALLEL = 3;
const GAP_MS = 250; // between two Gmail calls: Gmail limits how much one mailbox may be read per minute
const WAITS_MS = [2_000, 5_000, 10_000, 20_000]; // after a refusal
const MAX_ATTACHMENT = 25 * 1024 * 1024;
const BUCKET = "email-attachments";

export type ArchiveResult = { address: string; stored: number; month?: string; backfillDone?: boolean; error?: string };

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
let nextSlot = 0;

async function withRetry<T>(fn: () => Promise<T>): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    const at = Math.max(Date.now(), nextSlot);
    nextSlot = at + GAP_MS;
    await sleep(at - Date.now());
    try {
      return await fn();
    } catch (e) {
      if (attempt >= WAITS_MS.length || !(e instanceof Error) || !/said (403|429|5\d\d)|fetch failed/.test(e.message) || /insufficientPermissions|PERMISSION_DENIED/.test(e.message)) throw e;
      await sleep(WAITS_MS[attempt]);
    }
  }
}

const attachmentsOn = () => process.env.MAIL_ATTACHMENTS !== "off";

async function upload(path: string, mime: string, bytes: Buffer): Promise<void> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("SUPABASE_SERVICE_ROLE_KEY is not set (set it, or set MAIL_ATTACHMENTS=off to copy mail without files)");
  const r = await fetch(`${url}/storage/v1/object/${BUCKET}/${path.split("/").map(encodeURIComponent).join("/")}`, {
    method: "POST", headers: { apikey: key, Authorization: `Bearer ${key}`, "Content-Type": mime, "x-upsert": "true" }, body: new Uint8Array(bytes), cache: "no-store",
  });
  if (!r.ok) throw new Error(`Storage said ${r.status} for an attachment: ${(await r.text()).slice(0, 150)}`);
}

async function storeMessage(box: ArchiveBox, token: string, id: string): Promise<boolean> {
  let m: Message & { labelIds?: string[]; snippet?: string };
  try {
    m = await withRetry(() => gmail(token, `/messages/${id}`, { format: "full" }));
  } catch (e) {
    if (e instanceof Error && /said 404/.test(e.message)) return false; // deleted since it was listed
    throw e;
  }
  if (m.labelIds?.some((l) => l === "DRAFT" || l === "CHAT")) return false;
  const bytesOf = async (attachmentId: string) => (await withRetry(() => gmail<{ data?: string }>(token, `/messages/${id}/attachments/${attachmentId}`))).data ?? "";
  const p = await parseMail(m, box.address, bytesOf);

  const meta: { filename: string; mime_type: string; file_size: number; skipped?: string }[] = [];
  const rows: { filename: string; mime_type: string; file_size: number; storage_path: string }[] = [];
  for (const [i, f] of p.files.entries()) {
    const item = { filename: f.filename, mime_type: f.mime, file_size: f.size };
    if (!attachmentsOn()) { meta.push({ ...item, skipped: "attachments are switched off" }); continue; }
    if (f.size > MAX_ATTACHMENT) { meta.push({ ...item, skipped: "larger than 25 MB" }); continue; }
    const data = f.data ?? (f.attachmentId ? await bytesOf(f.attachmentId) : "");
    const path = `${box.id}/${p.gmailMessageId}/attachment_${i}-${storageName(f.filename)}`;
    await upload(path, f.mime, Buffer.from(data, "base64url"));
    meta.push(item);
    rows.push({ ...item, storage_path: path });
  }

  await serviceQuery(
    `with thr as (
       insert into public.mail_threads (mailbox_id, gmail_thread_id, subject, classify_status) values ($1::uuid, $2, $3, 'pending')
       on conflict (mailbox_id, gmail_thread_id) do update set subject = coalesce(public.mail_threads.subject, excluded.subject)
       returning id),
     msg as (
       insert into public.mail_messages (thread_id, gmail_message_id, direction, from_address, to_addresses, cc_addresses, sent_at, snippet, body_text, message_headers, has_attachments, attachments)
       select thr.id, $4, $5::mail_direction, $6, array(select jsonb_array_elements_text($7::jsonb)), array(select jsonb_array_elements_text($8::jsonb)),
              $9::timestamptz, $10, $11, $12::jsonb, $13::boolean, $14::jsonb from thr
       on conflict (thread_id, gmail_message_id) do nothing returning id)
     insert into public.mail_attachments (message_id, filename, mime_type, file_size, storage_bucket, storage_path)
     select msg.id, a.filename, a.mime_type, a.file_size, '${BUCKET}', a.storage_path
       from msg, jsonb_to_recordset($15::jsonb) as a(filename text, mime_type text, file_size bigint, storage_path text)
     on conflict (storage_bucket, storage_path) do nothing`,
    [box.id, p.gmailThreadId, p.subject, p.gmailMessageId, p.direction, p.from, JSON.stringify(p.to), JSON.stringify(p.cc), p.sentAt, p.snippet,
     p.bodyText, JSON.stringify(p.headers), p.files.length > 0, JSON.stringify(meta), JSON.stringify(rows.map((r) => ({ ...r, filename: clean(r.filename) })))],
  );
  return true;
}

/** Every message id Gmail has for a search (spam and trash are left out by Gmail itself). */
async function listIds(token: string, q: string): Promise<string[]> {
  const ids: string[] = [];
  let pageToken: string | undefined;
  do {
    const r = await withRetry(() => gmail<{ messages?: { id: string }[]; nextPageToken?: string }>(token, "/messages", { q: `${q} -in:drafts -in:chats`, maxResults: "500", ...(pageToken ? { pageToken } : {}) }));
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

/** Stores the listed messages until the time is up. `complete` is true when every one was handled. */
async function storeAll(box: ArchiveBox, token: string, ids: string[], deadline: number): Promise<{ stored: number; complete: boolean }> {
  let next = 0, stored = 0, failure: unknown;
  await Promise.all(Array.from({ length: Math.min(PARALLEL, ids.length) }, async () => {
    while (next < ids.length && !failure && Date.now() < deadline) {
      const id = ids[next++];
      try { if (await storeMessage(box, token, id)) stored++; } catch (e) { failure ??= e; }
    }
  }));
  if (failure) throw failure;
  return { stored, complete: next >= ids.length };
}

/** New mail since the last round (the first round looks one day back; older mail is the backfill's work). */
async function syncNew(box: ArchiveBox, token: string, deadline: number): Promise<number> {
  const started = Math.floor(Date.now() / 1000);
  const since = Number(box.sync_cursor) || started - 86_400;
  const ids = await missing(box, await listIds(token, `after:${since - 3600}`)); // an hour of overlap: Gmail can list a mail late
  const r = await storeAll(box, token, ids.reverse(), deadline);
  if (r.complete) await serviceQuery(`update public.mailboxes set sync_cursor = $2 where id = $1`, [box.id, String(started)]);
  return r.stored;
}

const monthStart = (m: string) => Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5, 7)) - 1, 1);
const addMonths = (m: string, n: number) => { const d = new Date(monthStart(m)); d.setUTCMonth(d.getUTCMonth() + n); return d.toISOString().slice(0, 7); };

async function backfill(box: ArchiveBox, token: string, deadline: number): Promise<{ stored: number; month: string; done: boolean }> {
  let month = box.backfill_cursor ?? new Date().toISOString().slice(0, 7);
  let stored = 0;
  if (!box.backfill_cursor) {
    const profile = await gmail<{ messagesTotal?: number }>(token, "/profile");
    await serviceQuery(`update public.mailboxes set backfill_from = $2::date, backfill_cursor = $3, messages_total = $4 where id = $1`, [box.id, `${HISTORY_FROM}-01`, month, profile.messagesTotal ?? null]);
  }
  while (Date.now() < deadline) {
    const all = await listIds(token, `after:${monthStart(month) / 1000 - 1} before:${monthStart(addMonths(month, 1)) / 1000}`);
    const todo = await missing(box, all);
    const r = await storeAll(box, token, todo, deadline);
    stored += r.stored;
    // the proof that a month is complete: what Gmail lists for it against what the database now holds
    const left = r.complete ? (await missing(box, all)).length : todo.length - r.stored;
    await serviceQuery(
      `insert into public.mail_backfill_months (mailbox_id, month, gmail_count, stored_count, complete) values ($1, $2::date, $3, $4, $5)
       on conflict (mailbox_id, month) do update set gmail_count = excluded.gmail_count, stored_count = excluded.stored_count, complete = excluded.complete, checked_at = now()`,
      [box.id, `${month}-01`, all.length, all.length - left, r.complete]);
    if (!r.complete) break;
    if (month <= HISTORY_FROM) {
      await serviceQuery(`update public.mailboxes set backfill_done = true where id = $1`, [box.id]);
      return { stored, month, done: true };
    }
    month = addMonths(month, -1);
    await serviceQuery(`update public.mailboxes set backfill_cursor = $2 where id = $1`, [box.id, month]);
  }
  return { stored, month, done: false };
}

/** One round over every mailbox: new mail first for all of them, then history with the time that is left, shared equally. */
export async function archiveAll(budgetMs = 230_000): Promise<ArchiveResult[]> {
  const end = Date.now() + budgetMs;
  const boxes = await archiveBoxes();
  const results: ArchiveResult[] = boxes.map((b) => ({ address: b.address, stored: 0 }));
  const tokens: (string | null)[] = [];
  const fail = async (i: number, e: unknown) => {
    results[i].error = e instanceof Error ? e.message.slice(0, 300) : "failed";
    await serviceQuery(`update public.mailboxes set archive_error = $2 where id = $1`, [boxes[i].id, results[i].error]);
  };
  for (const [i, box] of boxes.entries()) {
    try {
      tokens[i] = await accessToken(unseal(box.token_enc));
      results[i].stored += await syncNew(box, tokens[i]!, Math.min(end, Date.now() + budgetMs / 4 / boxes.length));
      await serviceQuery(`update public.mailboxes set archive_error = null where id = $1`, [box.id]);
    } catch (e) { await fail(i, e); }
  }
  // older mail is fetched only when asked for: a large mailbox can outgrow the database and file storage
  const pending = process.env.MAIL_BACKFILL === "on" ? boxes.map((_, i) => i).filter((i) => !boxes[i].backfill_done && !results[i].error) : [];
  for (const [n, i] of pending.entries()) {
    try {
      const r = await backfill(boxes[i], tokens[i]!, Date.now() + Math.max(0, end - Date.now()) / (pending.length - n));
      results[i].stored += r.stored; results[i].month = r.month; results[i].backfillDone = r.done;
    } catch (e) { await fail(i, e); }
  }
  await finalizeThreads(boxes.map((b) => b.id));
  return results;
}
