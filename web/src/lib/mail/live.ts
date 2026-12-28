import "server-only";
import { serviceQuery } from "../db";
import { unseal } from "./crypto";
import { accessToken, collect, gmail, gmailWrite, header, isBusy, type Message, type Part } from "./google";

// The mailbox view: a connected Gmail mailbox read live, the way Gmail shows it (labels, conversations, search, attachments).
// The mails themselves are not copied into the database: each page asks Gmail. Changes (drafts, sending, star, archive...) go through the functions at the end of this file.
//
// What it costs. Gmail counts units: one mailbox may use 6,000 a minute, for everybody together. A list is 10, one conversation's headers 40, one conversation in full 120.
// Asking for the headers of all 25 conversations of a page came to 1,010 a page, and a few clicks a minute were refused. So the line of each conversation is remembered
// (table mail_rows) with Gmail's change number, and only conversations that changed are asked for again.

export type Box = { id: string; address: string };

/** The mailboxes connected to the app (active, with a Google login). */
export const liveMailboxes = () =>
  serviceQuery<Box>(`select m.id, m.address from public.mailboxes m join public.mailbox_tokens t on t.mailbox_id = m.id where m.active order by m.address`);

// a mailbox's short-lived access token is kept for most of its life, so a page of 25 conversations does not ask Google for a new login every time
const cache = new Map<string, { token: string; until: number }>();
const asking = new Map<string, Promise<string>>(); // a page makes several calls at once: they share one login, not one each
async function tokenOf(mailboxId: string): Promise<string> {
  const hit = cache.get(mailboxId);
  if (hit && hit.until > Date.now()) return hit.token;
  const going = asking.get(mailboxId);
  if (going) return going;
  const p = (async () => {
    const [row] = await serviceQuery<{ token_enc: string }>(`select token_enc from public.mailbox_tokens where mailbox_id = $1`, [mailboxId]);
    if (!row) throw new Error("That mailbox is not connected.");
    const token = await accessToken(unseal(row.token_enc));
    cache.set(mailboxId, { token, until: Date.now() + 45 * 60_000 });
    return token;
  })().finally(() => asking.delete(mailboxId));
  asking.set(mailboxId, p);
  return p;
}
const forget = (mailboxId: string) => cache.delete(mailboxId);

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const WAITS = [700, 1_800]; // after "slow down": a short wait helps when many calls came at the same moment; longer is not worth a person's time

/** A Gmail call that logs in again once if the stored access token had expired, and waits a moment when Gmail asks to slow down. */
async function patient<T>(mailboxId: string, fn: (token: string) => Promise<T>): Promise<T> {
  let renewed = false;
  for (let i = 0; ; ) {
    try { return await fn(await tokenOf(mailboxId)); }
    catch (e) {
      if (!renewed && e instanceof Error && /Gmail said 401/.test(e.message)) { renewed = true; forget(mailboxId); continue; }
      if (!isBusy(e) || i >= WAITS.length) throw e;
      await sleep(WAITS[i++] + Math.random() * 400);
    }
  }
}
const call = <T>(mailboxId: string, path: string, params: Record<string, string | string[]> = {}) => patient<T>(mailboxId, (token) => gmail<T>(token, path, params));

// ---------------------------------------------------------------- labels (the folders of the left column)
export const LABELS = [
  { key: "inbox", name: "Inbox", id: "INBOX", q: "" },
  { key: "starred", name: "Starred", id: "STARRED", q: "" },
  { key: "sent", name: "Sent", id: "SENT", q: "" },
  { key: "drafts", name: "Drafts", id: "DRAFT", q: "" },
  { key: "all", name: "All mail", id: "", q: "-in:spam -in:trash" },
  { key: "spam", name: "Spam", id: "SPAM", q: "" },
  { key: "trash", name: "Trash", id: "TRASH", q: "" },
] as const;
export type LabelKey = (typeof LABELS)[number]["key"];
export const isLabelKey = (v: string | undefined): v is LabelKey => LABELS.some((l) => l.key === v);

export async function unreadCounts(mailboxId: string): Promise<{ inbox: number; drafts: number }> {
  const [inbox, drafts] = await Promise.all([
    call<{ threadsUnread?: number }>(mailboxId, "/labels/INBOX").catch(() => ({ threadsUnread: 0 })),
    call<{ threadsTotal?: number }>(mailboxId, "/labels/DRAFT").catch(() => ({ threadsTotal: 0 })),
  ]);
  return { inbox: inbox.threadsUnread ?? 0, drafts: drafts.threadsTotal ?? 0 };
}

// ---------------------------------------------------------------- addresses
export type Addr = { name: string; addr: string };
export function parseAddr(v: string | null | undefined): Addr {
  const s = (v ?? "").trim();
  const m = /^(.*?)\s*<([^>]+)>\s*$/.exec(s);
  if (m) return { name: m[1].replace(/^["']+|["']+$/g, "").trim() || m[2], addr: m[2].trim() };
  return { name: s, addr: s };
}
export const parseList = (v: string | null | undefined): Addr[] => (v ? v.split(/,(?=(?:[^"]*"[^"]*")*[^"]*$)/).map(parseAddr).filter((a) => a.addr) : []);

// ---------------------------------------------------------------- the list of conversations
export type ThreadRow = { id: string; subject: string; who: string; last: Addr; snippet: string; at: string; unread: boolean; starred: boolean; count: number };

async function pool<T, R>(items: T[], size: number, fn: (x: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(size, items.length) }, async () => {
    while (next < items.length) { const i = next++; out[i] = await fn(items[i]); }
  }));
  return out;
}

export const PER_PAGE = 25;
const words = (s: string) => s.replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">");
type Known = Omit<ThreadRow, "snippet"> & { history: string };

/** The remembered lines of these conversations. Until the table is there, nothing is known and Gmail is asked for each one, as before. */
async function knownRows(mailboxId: string, ids: string[]): Promise<Map<string, Known>> {
  if (!ids.length) return new Map();
  const rows = await serviceQuery<Known & { name: string; addr: string }>(
    `select gmail_thread_id id, history_id history, subject, who, last_name name, last_addr addr, last_at at, unread, starred, messages count from public.mail_rows where mailbox_id = $1 and gmail_thread_id = any($2::text[])`, [mailboxId, ids]).catch(() => []);
  return new Map(rows.map((r) => [r.id, { id: r.id, history: r.history, subject: r.subject, who: r.who, last: { name: r.name, addr: r.addr }, at: new Date(r.at).toISOString(), unread: r.unread, starred: r.starred, count: r.count }]));
}
async function remember(mailboxId: string, rows: Known[]): Promise<void> {
  if (!rows.length) return;
  await serviceQuery(
    `insert into public.mail_rows (mailbox_id, gmail_thread_id, history_id, subject, who, last_name, last_addr, last_at, unread, starred, messages)
     select $1, x.id, x.history, x.subject, x.who, x.name, x.addr, x.at, x.unread, x.starred, x.count from jsonb_to_recordset($2::jsonb) x(id text, history text, subject text, who text, name text, addr text, at timestamptz, unread boolean, starred boolean, count int)
     on conflict (mailbox_id, gmail_thread_id) do update set history_id = excluded.history_id, subject = excluded.subject, who = excluded.who, last_name = excluded.last_name, last_addr = excluded.last_addr, last_at = excluded.last_at,
       unread = excluded.unread, starred = excluded.starred, messages = excluded.messages, seen_at = now()`,
    [mailboxId, JSON.stringify(rows.map((r) => ({ id: r.id, history: r.history, subject: r.subject, who: r.who, name: r.last.name, addr: r.last.addr, at: r.at, unread: r.unread, starred: r.starred, count: r.count })))]).catch(() => {});
}

/** One page of a list: Gmail says which conversations and in what order; their lines come from memory, and from Gmail for those that are new or changed.
 *  `missed`: how many could not be shown because Gmail asked us to slow down. */
export async function listThreads(mailboxId: string, label: LabelKey, q: string, pageToken: string | null): Promise<{ rows: ThreadRow[]; next: string | null; missed: number; asked: number }> {
  const def = LABELS.find((l) => l.key === label)!;
  const query = [q, def.q].filter(Boolean).join(" ");
  const list = await call<{ threads?: { id: string; historyId?: string; snippet?: string }[]; nextPageToken?: string }>(mailboxId, "/threads", {
    maxResults: String(PER_PAGE), ...(def.id ? { labelIds: def.id } : {}), ...(query ? { q: query } : {}), ...(pageToken ? { pageToken } : {}),
  });
  const found = list.threads ?? [], known = await knownRows(mailboxId, found.map((t) => t.id)), fresh: Known[] = [];
  let missed = 0, asked = 0, busy = false;
  const rows = await pool(found, 5, async (t): Promise<ThreadRow | null> => {
    const old = known.get(t.id), line = (k: Known): ThreadRow => { const { history: _, ...row } = k; void _; return { ...row, snippet: words(t.snippet ?? "") }; };
    if (old && t.historyId && old.history === t.historyId) return line(old);
    if (busy) { if (!old) missed++; return old ? line(old) : null; } // once Gmail has said "slow down", more questions only make it longer
    try {
      asked++;
      const g = await call<{ historyId?: string; messages?: (Message & { labelIds?: string[] })[] }>(mailboxId, `/threads/${t.id}`, { format: "metadata", metadataHeaders: ["From", "Subject"] });
      const ms = g.messages ?? [];
      if (ms.length === 0) return null;
      const last = ms[ms.length - 1], names: string[] = [], has = (l: string) => ms.some((m) => m.labelIds?.includes(l));
      for (const m of ms) { const a = parseAddr(header(m, "From")); const n = (a.name.split(/\s+/)[0] || a.addr).replace(/[<>"]/g, ""); if (n && !names.includes(n)) names.push(n); }
      const row: Known = { id: t.id, history: g.historyId ?? "", subject: (header(ms[0], "Subject") ?? "").trim() || "(no subject)", who: names.slice(-3).join(", "), last: parseAddr(header(last, "From")),
        at: new Date(Number(last.internalDate ?? 0)).toISOString(), unread: has("UNREAD"), starred: has("STARRED"), count: ms.length };
      if (row.history && !has("SPAM") && !has("TRASH") && !has("DRAFT")) fresh.push(row);
      return line(row);
    } catch (e) {
      if (isBusy(e)) busy = true;
      if (!old) missed++;
      return old ? line(old) : null; // a line a little out of date is better than none
    }
  });
  await remember(mailboxId, fresh);
  return { rows: rows.filter((r): r is ThreadRow => r != null), next: list.nextPageToken ?? null, missed, asked };
}

/** Run by the scheduler every five minutes: the first page of every inbox is made ready, so the first person to open it does not wait. */
export async function warmLists(deadline: number): Promise<void> {
  for (const b of await liveMailboxes()) {
    if (Date.now() > deadline) return;
    await listThreads(b.id, "inbox", "", null).catch((e) => console.warn(`[mailbox] ${b.address}: ${e instanceof Error ? e.message : "failed"}`));
  }
  await serviceQuery(`delete from public.mail_rows where seen_at < now() - interval '90 days'`).catch(() => {});
}

// ---------------------------------------------------------------- one conversation, in full
export type Attachment = { name: string; mime: string; size: number; attachmentId: string };
export type MailMessage = { id: string; from: Addr; to: Addr[]; cc: Addr[]; replyTo: Addr[]; at: string; subject: string; html: string | null; text: string | null; attachments: Attachment[]; labels: string[]; messageId: string | null; references: string | null; isDraft: boolean };
export type MailThread = { id: string; subject: string; messages: MailMessage[]; address: string; hidden: number };
const MAX_SHOWN = 25; // a very long conversation shows its latest messages; the rest is one click away in Gmail

const b64std = (s: string) => s.replace(/-/g, "+").replace(/_/g, "/");

type Walked = { attachments: Attachment[]; cids: Map<string, { attachmentId: string; mime: string; size: number }> };
function walk(p: Part, out: Walked = { attachments: [], cids: new Map() }): Walked {
  const mime = (p.mimeType ?? "").toLowerCase();
  const cid = p.headers?.find((h) => h.name.toLowerCase() === "content-id")?.value?.replace(/[<>\s]/g, "");
  if (p.body?.attachmentId) {
    if (cid && mime.startsWith("image/")) out.cids.set(cid.toLowerCase(), { attachmentId: p.body.attachmentId, mime, size: p.body.size ?? 0 });
    else if (p.filename) out.attachments.push({ name: p.filename, mime: mime || "application/octet-stream", size: p.body.size ?? 0, attachmentId: p.body.attachmentId });
  }
  for (const c of p.parts ?? []) walk(c, out);
  return out;
}

const escHtml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

// The quotation screen, the AI reading and the summary look at the same conversation within seconds of each other: they may share one reading of it. The mailbox page never does.
const recent = new Map<string, { until: number; t: Promise<MailThread> }>();
export function recentThread(mailboxId: string, threadId: string, address: string): Promise<MailThread> {
  const key = `${mailboxId}:${threadId}`, hit = recent.get(key);
  if (hit && hit.until > Date.now()) return hit.t;
  const t = getThread(mailboxId, threadId, address);
  recent.set(key, { until: Date.now() + 90_000, t });
  t.catch(() => recent.delete(key));
  if (recent.size > 30) recent.delete(recent.keys().next().value!);
  return t;
}

export async function getThread(mailboxId: string, threadId: string, address: string): Promise<MailThread> {
  const t = await call<{ messages?: (Message & { labelIds?: string[] })[] }>(mailboxId, `/threads/${threadId}`, { format: "full" });
  const messages: MailMessage[] = [];
  const all = t.messages ?? [];
  for (const m of all.slice(-MAX_SHOWN)) {
    const f = collect(m.payload);
    const w = walk(m.payload);
    let html = f.html.length ? f.html.join("\n<hr>\n") : null;
    // pictures that sit inside the mail (cid:) are put in as data, so they show without any outside request
    if (html && w.cids.size) {
      const wanted = [...new Set([...html.matchAll(/cid:([^"'\s)>]+)/gi)].map((x) => decodeURIComponent(x[1]).toLowerCase()))].filter((c) => w.cids.has(c)).slice(0, 12);
      const data = new Map<string, string>();
      await pool(wanted, 3, async (c) => {
        const a = w.cids.get(c)!;
        if (a.size > 900_000) return;
        try { const j = await call<{ data?: string }>(mailboxId, `/messages/${m.id}/attachments/${a.attachmentId}`); if (j.data) data.set(c, `data:${a.mime};base64,${b64std(j.data)}`); } catch { /* the picture just does not show */ }
      });
      html = html.replace(/cid:([^"'\s)>]+)/gi, (all, c: string) => data.get(decodeURIComponent(c).toLowerCase()) ?? all);
    }
    messages.push({
      id: m.id, from: parseAddr(header(m, "From")), to: parseList(header(m, "To")), cc: parseList(header(m, "Cc")), replyTo: parseList(header(m, "Reply-To")),
      at: new Date(Number(m.internalDate ?? 0)).toISOString(), subject: header(m, "Subject") ?? "", html,
      text: f.text.length ? f.text.join("\n\n") : html ? null : (m as { snippet?: string }).snippet ? escHtml((m as { snippet?: string }).snippet!) : null,
      attachments: w.attachments, labels: m.labelIds ?? [], messageId: header(m, "Message-ID") ?? header(m, "Message-Id"), references: header(m, "References"), isDraft: (m.labelIds ?? []).includes("DRAFT"),
    });
  }
  const subject = (all[0] ? header(all[0], "Subject") : null)?.trim() || messages[0]?.subject.trim() || "(no subject)";
  return { id: threadId, subject, messages, address, hidden: Math.max(0, all.length - messages.length) };
}

/** The bytes of one attachment, for the download route. */
export async function attachmentBytes(mailboxId: string, messageId: string, attachmentId: string): Promise<Buffer> {
  const j = await call<{ data?: string }>(mailboxId, `/messages/${messageId}/attachments/${attachmentId}`);
  if (!j.data) throw new Error("The attachment is empty.");
  return Buffer.from(b64std(j.data), "base64");
}

// ---------------------------------------------------------------- changes (need the gmail.modify permission)
const write = <T>(mailboxId: string, method: "POST" | "PUT" | "DELETE", path: string, body?: unknown) => patient<T | null>(mailboxId, (token) => gmailWrite<T>(token, method, path, body)); // a call refused for speed was not carried out, so asking again cannot send twice

const scopeCache = new Map<string, { token: string; ok: boolean }>();
/** Does this mailbox's login hold the permission to change things? (A mailbox connected before the upgrade holds read-only access until it is connected again.) */
export async function canWrite(mailboxId: string): Promise<boolean> {
  const token = await tokenOf(mailboxId);
  const hit = scopeCache.get(mailboxId);
  if (hit && hit.token === token) return hit.ok;
  let ok = false;
  try {
    const r = await fetch(`https://oauth2.googleapis.com/tokeninfo?access_token=${encodeURIComponent(token)}`, { cache: "no-store" });
    const j = (await r.json()) as { scope?: string };
    ok = /gmail\.modify|mail\.google\.com/.test(j.scope ?? "");
  } catch { ok = false; }
  scopeCache.set(mailboxId, { token, ok });
  return ok;
}

export const modifyThread = (mailboxId: string, threadId: string, add: string[], remove: string[]) => write(mailboxId, "POST", `/threads/${threadId}/modify`, { addLabelIds: add, removeLabelIds: remove });
export const trashThread = (mailboxId: string, threadId: string) => write(mailboxId, "POST", `/threads/${threadId}/trash`);
export const untrashThread = (mailboxId: string, threadId: string) => write(mailboxId, "POST", `/threads/${threadId}/untrash`);

export type Sent = { id: string; threadId: string };
export const sendRaw = async (mailboxId: string, raw: string, threadId?: string) => (await write<Sent>(mailboxId, "POST", "/messages/send", { raw, ...(threadId ? { threadId } : {}) }))!;
export const saveDraft = async (mailboxId: string, raw: string, threadId?: string, draftId?: string) =>
  (await write<{ id: string; message: Sent }>(mailboxId, draftId ? "PUT" : "POST", draftId ? `/drafts/${draftId}` : "/drafts", { message: { raw, ...(threadId ? { threadId } : {}) } }))!;
export const sendDraft = async (mailboxId: string, draftId: string) => (await write<Sent>(mailboxId, "POST", "/drafts/send", { id: draftId }))!;
export const deleteDraft = (mailboxId: string, draftId: string) => write(mailboxId, "DELETE", `/drafts/${draftId}`);

/** The draft that sits in a conversation (to open it for editing). */
export async function draftOfThread(mailboxId: string, threadId: string): Promise<string | null> {
  const l = await call<{ drafts?: { id: string; message?: { threadId?: string } }[] }>(mailboxId, "/drafts", { maxResults: "100" });
  return l.drafts?.find((d) => d.message?.threadId === threadId)?.id ?? null;
}

/** The attachments of a mail, to send along when it is forwarded (up to maxBytes together). */
export async function forwardAttachments(mailboxId: string, messageId: string, maxBytes: number): Promise<{ name: string; mime: string; bytes: Buffer }[]> {
  const m = await call<Message>(mailboxId, `/messages/${messageId}`, { format: "full" });
  const out: { name: string; mime: string; bytes: Buffer }[] = [];
  let total = 0;
  for (const a of walk(m.payload).attachments) {
    if (total + a.size > maxBytes) continue;
    const bytes = await attachmentBytes(mailboxId, messageId, a.attachmentId);
    total += bytes.length;
    out.push({ name: a.name, mime: a.mime, bytes });
  }
  return out;
}

/** The conversation to reply into: the newest one whose subject has these words, with the headers a reply needs to stay in it. */
export async function findThreadTarget(mailboxId: string, subject: string): Promise<{ threadId: string; inReplyTo: string | null; references: string | null } | null> {
  const core = subject.replace(/^\s*((re|fwd?):\s*)+/i, "").replace(/["\\]/g, " ").trim().slice(0, 150);
  if (!core) return null;
  const l = await call<{ threads?: { id: string }[] }>(mailboxId, "/threads", { q: `subject:"${core}" -in:trash -in:spam`, maxResults: "1" });
  const id = l.threads?.[0]?.id;
  if (!id) return null;
  const t = await call<{ messages?: Message[] }>(mailboxId, `/threads/${id}`, { format: "metadata", metadataHeaders: ["Message-ID", "References"] });
  const last = t.messages?.[t.messages.length - 1];
  if (!last) return null;
  const mid = header(last, "Message-ID") ?? header(last, "Message-Id");
  return { threadId: id, inReplyTo: mid, references: [header(last, "References"), mid].filter(Boolean).join(" ").trim() || null };
}
