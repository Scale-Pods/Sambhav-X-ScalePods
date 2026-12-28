import "server-only";
import { logActivity } from "../activity";
import { q, serviceQuery } from "../db";
import { liveMailboxes, recentThread, type MailMessage, type MailThread } from "../mail/live";
import { isOurs } from "../mail/ours";
import { clientRefOf, itemsFromHtml, notesOf, ownPart, ownText } from "./enquiry";
import { baseNo, cleanNo, noInSubject, yearOf, type Company, type Line, type Quote, type Term, type Unit } from "./model";
import type { Pictures } from "./pdf";

// What the quotation screens read from the database and from Gmail (tables: migration 20261231190000_quotation_maker).

const UUID = /^[0-9a-f-]{36}$/i;
export type Stage = "draft" | "in_mail" | "sent";
export type Saved = {
  id: string; quote: Quote; stage: Stage; status: string; reason: string | null; revisionOf: string | null; mailbox: string | null; thread: string | null; subject: string | null; by: string | null; total: number | null; sentAt: string | null;
};

const pictures = new Map<Company, { at: number; p: Pictures }>();
export async function picturesOf(c: Company): Promise<Pictures> {
  const hit = pictures.get(c);
  if (hit && Date.now() - hit.at < 600_000) return hit.p;
  const rows = await serviceQuery<{ kind: keyof Pictures; bytes: Buffer }>(`select kind, bytes from public.quotation_pictures where company = $1`, [c]).catch(() => []);
  const p: Pictures = { header: null, footer: null, stamp: null };
  for (const r of rows) p[r.kind] = Buffer.from(r.bytes);
  pictures.set(c, { at: Date.now(), p });
  return p;
}

type Row = { id: string; company: Company; quote_no: string; quote_date: string; party_name: string | null; address: string | null; attn: string | null; email: string | null; phone: string | null; enquiry_date: string | null; client_ref: string | null;
  show_total: boolean; terms: Term[]; stage: Stage; status: string; revision_reason: string | null; revision_of: string | null; mailbox_id: string | null; gmail_thread_id: string | null; enquiry_subject: string | null; by: string | null; total: number | null; sent_at: string | null };
const HEAD = `select q.id, case e.name when 'Sai Steel & Engineering' then 'SAI' else 'SPF' end company, q.quote_no, q.quote_date::text, q.party_name, q.address, q.attn, q.email, q.phone, q.enquiry_date::text, q.client_ref, q.show_total, q.terms, q.stage, q.status::text,
    q.revision_reason, q.revision_of, q.mailbox_id, q.gmail_thread_id, q.enquiry_subject, s.full_name "by", q.total_value::float8 total, q.sent_at::text
  from public.quotations q join public.entities e on e.id = q.entity_id left join public.staff s on s.id = q.created_by`;

export async function quoteById(id: string): Promise<Saved | null> {
  if (!UUID.test(id)) return null;
  const [[r], lines] = await Promise.all([
    q<Row>(`${HEAD} where q.id = $1`, [id]),
    q<{ kind: "item" | "head"; description: string; quantity: string | null; unit: Unit | null; rate: string | null; per_unit: Unit | null; regret: boolean; was_rate: string | null }>(
      `select kind, description, quantity::float8::text quantity, unit, rate::float8::text rate, per_unit, regret, was_rate::float8::text was_rate from public.quotation_lines where quotation_id = $1 order by line_no`, [id])]);
  if (!r) return null;
  return {
    id: r.id, stage: r.stage, status: r.status, reason: r.revision_reason, revisionOf: r.revision_of, mailbox: r.mailbox_id, thread: r.gmail_thread_id, subject: r.enquiry_subject, by: r.by, total: r.total, sentAt: r.sent_at,
    quote: { company: r.company, no: r.quote_no, date: r.quote_date, party: r.party_name ?? "", address: r.address ?? "", attn: r.attn ?? "", email: r.email ?? "", phone: r.phone ?? "", enquiryDate: r.enquiry_date ?? "", clientRef: r.client_ref ?? "", showTotal: r.show_total, terms: r.terms ?? [],
      lines: lines.map((l): Line => ({ kind: l.kind, text: l.description, qty: l.quantity ?? "", unit: l.unit ?? "KG", rate: l.rate ?? "", per: l.per_unit ?? "KG", regret: l.regret, was: l.was_rate ?? "" })) },
  };
}

export type Brief = { id: string; no: string; company: Company; stage: Stage; status: string };
/** The quotations made in the app for one conversation, newest first. Answers "none" until the tables are there. */
export const quotesOfThread = (thread: string) =>
  q<Brief>(`select q.id, q.quote_no no, case e.name when 'Sai Steel & Engineering' then 'SAI' else 'SPF' end company, q.stage, q.status::text from public.quotations q join public.entities e on e.id = q.entity_id where q.gmail_thread_id = $1 and q.status <> 'withdrawn' order by q.created_at desc limit 6`, [thread]).catch(() => [] as Brief[]);
/** Every revision made in the app of a number, so the next one gets the next letter. */
export async function lastOfNumber(company: Company, no: string, date: string): Promise<string> {
  const rows = await q<{ no: string }>(`select q.quote_no no from public.quotations q join public.entities e on e.id = q.entity_id where (e.name = 'Sai Steel & Engineering') = $1 and q.fy = $2 and regexp_replace(q.quote_no, 'R\\d*$', '') = $3 and q.status <> 'withdrawn'`, [company === "SAI", yearOf(date), baseNo(no)]);
  const rank = (n: string) => { const m = /R(\d*)$/.exec(n); return m ? 1 + Number(m[1] || 0) : 0; };
  return rows.map((r) => r.no).concat(cleanNo(no)).sort((a, b) => rank(b) - rank(a))[0];
}

const BOX = { SPF: `b.address <> 'saisteelengg@gmail.com'`, SAI: `b.address = 'saisteelengg@gmail.com'` };
/** The numbers of the quotations that went out last, read from the subjects of the sent mails: a help for the person who types the next one. */
export async function lastNumbers(company: Company): Promise<{ no: string; day: string }[]> {
  const rows = await q<{ subject: string; day: string }>(
    `select t.subject, to_char(max(m.sent_at) at time zone 'Asia/Kolkata', 'DD Mon') as day from public.mail_threads t join public.mailboxes b on b.id = t.mailbox_id join public.mail_messages m on m.thread_id = t.id
      where b.address = $1 and t.subject ~* '^\\s*QUOTATION NO' and t.last_message_at > now() - interval '30 days' and m.direction = 'out' group by t.id, t.subject order by max(m.sent_at) desc limit 12`, [company === "SAI" ? "saisteelengg@gmail.com" : "sambhavpipes@gmail.com"]).catch(() => []);
  const out: { no: string; day: string }[] = [];
  for (const r of rows) { const n = noInSubject(r.subject); if (n && !out.some((o) => o.no === n)) out.push({ no: n, day: r.day }); }
  return out.slice(0, 5);
}
/** Mails of this financial year that already carry the number (another customer may hold it). */
export async function numberInMail(company: Company, no: string, date: string): Promise<{ subject: string; day: string }[]> {
  const n = cleanNo(no);
  if (!/^\d{1,5}(R\d{0,2})?$/.test(n)) return [];
  const m = /^(\d+)(R\d*)?$/.exec(n)!;
  return q<{ subject: string; day: string }>(
    `select distinct on (t.subject) t.subject, to_char(t.last_message_at at time zone 'Asia/Kolkata', 'DD Mon') as day from public.mail_threads t join public.mailboxes b on b.id = t.mailbox_id
      where ${BOX[company]} and t.subject ~* $1 and t.last_message_at >= $2::date order by t.subject limit 4`,
    [`quotation\\s*no\\.?\\s*-?\\s*${m[1]}\\s*${m[2] ?? ""}(?![0-9R])\\s*(-|$)`, `${yearOf(date).slice(0, 4)}-04-01`]).catch(() => []);
}

/** What we already know of a customer from an address: from the last quotation made here. */
async function knownCustomer(email: string): Promise<{ party: string; address: string; phone: string } | null> {
  if (!email || isOurs(email)) return null;
  const [a] = await q<{ party: string; address: string | null; phone: string | null }>(`select party_name party, address, phone from public.quotations where lower(email) = lower($1) and status <> 'withdrawn' order by created_at desc limit 1`, [email]).catch(() => []);
  if (a) return { party: a.party, address: a.address ?? "", phone: a.phone ?? "" };
  return null;
}

// ---------------------------------------------------------------- the enquiry a quotation is made from
export type Enquiry = { thread: MailThread; ask: MailMessage; lines: Line[]; notes: string[]; clientRef: string; text: string; customer: { party: string; address: string; phone: string } | null };
const forwarded = (m: MailMessage) => /^\s*(fw|fwd)\s*:/i.test(m.subject);
export const partOf = (m: MailMessage) => (m.html ? (forwarded(m) ? m.html : ownPart(m.html)) : null);
/** The client's mails, newest first; when the conversation holds only our own (an enquiry passed on inside the office), those. */
export function clientMails(t: MailThread): MailMessage[] {
  const all = t.messages.filter((m) => !m.isDraft).reverse(), theirs = all.filter((m) => !isOurs(m.from.addr));
  return theirs.length ? theirs : all;
}
export async function enquiryOf(mailbox: string, thread: string): Promise<Enquiry | null> {
  const box = (await liveMailboxes()).find((b) => b.id === mailbox);
  if (!box) return null;
  const t = await recentThread(box.id, thread, box.address), mails = clientMails(t);
  if (mails.length === 0) return null;
  let ask = mails[0], lines: Line[] = [];
  for (const m of mails) { const html = partOf(m); lines = html ? itemsFromHtml(html) : []; if (lines.length) { ask = m; break; } }
  const text = forwarded(ask) ? ownText((ask.html ?? "").replace(/gmail_quote|gmail_attr|divRplyFwdMsg|appendonsend/g, "x").replace(/border-top:\s*solid #\w+/gi, ""), ask.text) : ownText(ask.html, ask.text);
  return { thread: t, ask, lines, notes: notesOf(text), clientRef: clientRefOf(t.subject, text), text: text.slice(0, 6000), customer: await knownCustomer((ask.replyTo[0] ?? ask.from).addr) };
}

// ---------------------------------------------------------------- what we quoted before for the same material
export type Past = { heading: string; text: string; rate: number; per: string; party: string; no: string; day: string; status: string; same: boolean };
export async function pastRates(items: { heading: string; text: string }[], notId: string | null): Promise<(Past | null)[]> {
  const list = items.slice(0, 150);
  const rows = await q<{ i: number; heading: string | null; description: string; rate: number; per: string; party: string; no: string; day: string; status: string; same: boolean }>(
    `select x.i::int i, r.* from unnest($1::text[], $2::text[]) with ordinality x(h, d, i) cross join lateral (
        select l.heading, l.description, l.rate::float8 rate, l.per_unit per, q.party_name party, q.quote_no no, to_char(q.quote_date, 'DD Mon YYYY') as day, q.status::text status, app.norm_text(l.description) = app.norm_text(x.d) same
          from public.quotation_lines l join public.quotations q on q.id = l.quotation_id
         where l.kind = 'item' and l.rate is not null and q.status <> 'withdrawn' and q.id is distinct from $3::uuid
           and app.norm_text(l.heading) = app.norm_text(x.h) and (app.norm_text(x.h) <> '' or app.norm_text(l.description) = app.norm_text(x.d))
         order by (app.norm_text(l.description) = app.norm_text(x.d)) desc, q.quote_date desc, q.created_at desc limit 1) r`,
    [list.map((i) => i.heading), list.map((i) => i.text), notId]).catch(() => []);
  return list.map((_, i) => { const r = rows.find((x) => x.i === i + 1); return r ? { heading: r.heading ?? "", text: r.description, rate: r.rate, per: r.per, party: r.party, no: r.no, day: r.day, status: r.status, same: r.same } : null; });
}

// ---------------------------------------------------------------- the list
export type ListRow = { id: string; no: string; company: Company; day: string; party: string; items: number; what: string | null; total: number | null; stage: Stage; status: string; reason: string | null; by: string | null; mailbox: string | null; thread: string | null; days: number | null };
export const PAGE = 50;
export async function madeQuotes(p: { q: string; show: string; page: number }): Promise<{ rows: ListRow[]; total: number; pages: number }> {
  const rows = await q<ListRow & { n: string }>(
    `select q.id, q.quote_no no, case e.name when 'Sai Steel & Engineering' then 'SAI' else 'SPF' end company, to_char(q.quote_date, 'DD Mon YYYY') as day, coalesce(q.party_name, '') party,
            (select count(*)::int from public.quotation_lines l where l.quotation_id = q.id and l.kind = 'item') items, (select coalesce(l.heading, l.description) from public.quotation_lines l where l.quotation_id = q.id and l.kind = 'item' order by l.line_no limit 1) what,
            q.total_value::float8 total, q.stage, q.status::text, (select o.lost_reason from public.quotation_outcomes o where o.quotation_id = q.id limit 1) reason, s.full_name "by", q.mailbox_id mailbox, q.gmail_thread_id thread,
            case when q.sent_at is not null then (now()::date - q.sent_at::date) end days, count(*) over () n
       from public.quotations q join public.entities e on e.id = q.entity_id left join public.staff s on s.id = q.created_by
      where case $2 when 'draft' then q.stage <> 'sent' and q.status <> 'withdrawn' when 'open' then q.stage = 'sent' and q.status = 'quoted' when 'won' then q.status = 'won' when 'lost' then q.status in ('lost', 'no_reply') when 'aside' then q.status = 'withdrawn' else q.status <> 'withdrawn' end
        and ($1 = '' or q.quote_no ilike $1 || '%' or q.party_name ilike '%' || $1 || '%' or exists (select 1 from public.quotation_lines l where l.quotation_id = q.id and l.description ilike '%' || $1 || '%'))
      order by q.created_at desc limit ${PAGE} offset $3`, [p.q.replace(/[\\%_]/g, "").slice(0, 80), p.show, (p.page - 1) * PAGE]);
  const total = Number(rows[0]?.n ?? 0);
  return { rows, total, pages: Math.max(1, Math.ceil(total / PAGE)) };
}

/** After the mail window saved or sent the mail of a quotation. Never makes the sending fail. */
export async function quoteMailed(id: string, o: { sent: boolean; mailbox: string; thread: string | null; message: string | null; staffId: string }): Promise<void> {
  if (!UUID.test(id)) return;
  try {
    const [r] = await serviceQuery<{ quote_no: string; party_name: string; revision_of: string | null }>(
      `update public.quotations set stage = case when $2 then 'sent' when stage = 'draft' then 'in_mail' else stage end, sent_at = case when $2 then coalesce(sent_at, now()) else sent_at end, sent_by = case when $2 then coalesce(sent_by, $3) else sent_by end,
          mailbox_id = $4, gmail_thread_id = coalesce(gmail_thread_id, $5), gmail_message_id = coalesce($6, gmail_message_id) where id = $1 and status <> 'withdrawn' returning quote_no, party_name, revision_of`,
      [id, o.sent, o.staffId, o.mailbox, o.thread, o.message]);
    if (!r || !o.sent) return;
    if (r.revision_of) await serviceQuery(`update public.quotations set status = 'revised' where id = $1 and status in ('quoted', 'no_reply')`, [r.revision_of]);
    await logActivity(o.staffId, "quotation_sent", "quotations", { number: r.quote_no, party: r.party_name });
  } catch { /* the mail has gone; the list can be put right by hand */ }
}
