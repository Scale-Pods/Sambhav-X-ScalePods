import "server-only";
import { has } from "../access";
import { canSeeBusiness, currentStaff } from "../auth";
import { serviceQuery } from "../db";
import { EXCLUDED_ADDRESSES } from "./scope";

// What the Tracker screens read: the results worked out from mail. Mail is open to every staff login, so each function checks that and nothing more.

async function staffOnly() {
  const me = await currentStaff().catch(() => null);
  if (!canSeeBusiness(me?.role) || !has(me, "mail")) throw new Error("Your login does not include Mail and leads.");
}

export const PAGE = 40;
export const VIEWS = [
  ["all", "All business conversations"], ["reply", "Waiting for our reply"], ["follow", "Needs follow-up"], ["dead", "Dead leads"],
  ["won", "Won"], ["lost", "Lost"], ["noreply", "No reply"], ["check", "AI result to check"],
] as const;

const VIEW_SQL: Record<string, string> = {
  all: "true",
  reply: "t.needs_reply",
  follow: "t.lead_status = 'needs_follow_up'",
  dead: "t.lead_status = 'dead_lead'",
  won: "c.outcome = 'won'",
  lost: "c.outcome = 'lost'",
  noreply: "c.outcome = 'no_reply'",
  check: "c.outcome is not null and c.needs_review and not coalesce(c.manual_override, false)",
};

// a business conversation: not set aside by the rules, and either read as customer mail or not analysed yet
const BUSINESS = `t.classify_status <> 'skipped' and (t.category in ('customer_inquiry', 'customer_order_ops') or t.classify_status in ('pending', 'processing', 'batched', 'error') and t.category <> 'internal')`;
const OURS = `lower(mb.address) <> all($1::text[])`;
const UUID = /^[0-9a-f-]{36}$/i;
const like = (s: string) => (s.trim() ? `%${s.trim().replace(/[\\%_]/g, (c) => "\\" + c)}%` : null);
export const uuid = (v: string | undefined) => (v && UUID.test(v) ? v : null);
const date = (v: string | undefined) => (v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null);

export type Filters = { view: string; mb: string | null; owner: string | null; q: string; from: string | null; to: string | null; page: number };
export const readFilters = (sp: Record<string, string | undefined>): Filters => ({
  view: VIEW_SQL[sp.view ?? ""] ? sp.view! : "all", mb: uuid(sp.mb), owner: uuid(sp.owner), q: sp.q ?? "", from: date(sp.from), to: date(sp.to), page: Math.max(1, Number(sp.page) || 1),
});

export type ThreadRow = {
  id: string; mailbox_id: string; mailbox: string; gmail_thread_id: string; subject: string | null; last_at: string | null; needs_reply: boolean; lead_status: string | null;
  party_id: string | null; client: string | null; owner: string | null; analysed: boolean;
  outcome: string | null; competitor: string | null; competitor_rate: string | null; manual: boolean; evidence: string | null;
  materials: { item?: string; grade?: string; size?: string; qty?: string; unit?: string }[] | null;
};

const ROW = `t.id, t.mailbox_id, mb.address mailbox, t.gmail_thread_id, t.subject, t.last_message_at::text last_at, coalesce(t.needs_reply, false) needs_reply, t.lead_status,
  t.party_id, p.name client, s.full_name owner, t.classify_status = 'done' analysed,
  c.outcome, c.competitor, c.competitor_rate, coalesce(c.manual_override, false) manual, c.evidence, c.materials`;
const FROM = `from public.mail_threads t join public.mailboxes mb on mb.id = t.mailbox_id
  left join public.thread_classification c on c.thread_id = t.id
  left join public.parties p on p.id = t.party_id
  left join public.staff s on s.id = t.owner_staff_id`;

export async function threads(f: Filters) {
  await staffOnly();
  const where = `${OURS} and ${BUSINESS} and ${VIEW_SQL[f.view]}
    and ($2::uuid is null or t.mailbox_id = $2) and ($3::uuid is null or t.owner_staff_id = $3)
    and ($4::text is null or t.subject ilike $4 or p.name ilike $4 or p.city ilike $4 or p.country ilike $4 or c.materials::text ilike $4
         or exists (select 1 from public.party_contacts pc where pc.party_id = t.party_id and (pc.email ilike $4 or pc.name ilike $4)))
    and ($5::date is null or t.last_message_at >= $5::date) and ($6::date is null or t.last_message_at < $6::date + 1)`;
  const args = [EXCLUDED_ADDRESSES, f.mb, f.owner, like(f.q), f.from, f.to];
  const [n] = await serviceQuery<{ n: number }>(`select count(*)::int n ${FROM} where ${where}`, args);
  const rows = await serviceQuery<ThreadRow>(`select ${ROW} ${FROM} where ${where} order by t.last_message_at desc nulls last limit ${PAGE} offset ${(f.page - 1) * PAGE}`, args);
  return { rows, total: n?.n ?? 0, pages: Math.max(1, Math.ceil((n?.n ?? 0) / PAGE)) };
}

export async function clientThreads(partyId: string) {
  await staffOnly();
  return serviceQuery<ThreadRow>(`select ${ROW} ${FROM} where ${OURS} and t.party_id = $2 order by t.last_message_at desc nulls last limit 200`, [EXCLUDED_ADDRESSES, partyId]);
}

export type BoxSummary = { id: string; address: string; threads: number; reply: number; follow: number; dead: number; waiting_ai: number };
export async function summary() {
  await staffOnly();
  return serviceQuery<BoxSummary>(
    `select mb.id, mb.address, count(t.id) filter (where ${BUSINESS})::int threads,
            count(t.id) filter (where ${BUSINESS} and t.needs_reply)::int reply,
            count(t.id) filter (where t.lead_status = 'needs_follow_up')::int follow,
            count(t.id) filter (where t.lead_status = 'dead_lead')::int dead,
            count(t.id) filter (where t.classify_status in ('pending', 'processing', 'batched'))::int waiting_ai
       from public.mailboxes mb join public.mailbox_tokens k on k.mailbox_id = mb.id left join public.mail_threads t on t.mailbox_id = mb.id
      where ${OURS} group by mb.id, mb.address order by mb.address`, [EXCLUDED_ADDRESSES]);
}

export async function staffList() {
  await staffOnly();
  return serviceQuery<{ id: string; full_name: string }>(`select id, full_name from public.staff where role::text <> 'partner_rs' order by full_name`);
}

// ---------------------------------------------------------------- clients
const MAIL_CLIENT = `exists (select 1 from public.mail_threads t join public.mailboxes mb on mb.id = t.mailbox_id where t.party_id = p.id and ${OURS})`;
export type ClientRow = { id: string; name: string; company: string | null; city: string | null; country: string | null; owner: string | null; contacts: string | null;
  inquiries: number; won: number; lost: number; no_reply: number; last_contact: string | null };
const CLIENT = `select p.id, p.name, e.code company, p.city, p.country, s.full_name owner,
    (select string_agg(coalesce(pc.name || ' ', '') || '<' || pc.email || '>' || coalesce(' ' || pc.phone, ''), ', ' order by pc.msg_count desc) from public.party_contacts pc where pc.party_id = p.id) contacts,
    x.inquiries, x.won, x.lost, x.no_reply, x.last_contact
  from public.parties p
  left join public.entities e on e.id = p.entity_id
  left join public.staff s on s.id = p.owner_staff_id
  join lateral (select count(*)::int inquiries, count(*) filter (where c.outcome = 'won')::int won, count(*) filter (where c.outcome = 'lost')::int lost,
                       count(*) filter (where c.outcome = 'no_reply')::int no_reply, max(t.last_message_at)::text last_contact
                  from public.mail_threads t left join public.thread_classification c on c.thread_id = t.id where t.party_id = p.id) x on true`;

const STATUS_SQL: Record<string, string> = {
  all: "true",
  active: "p.client_status = 'active'",
  lost: "p.client_status = 'lost_client'",
  revive: "(p.client_status = 'lost_client' or exists (select 1 from public.mail_threads d where d.party_id = p.id and d.lead_status = 'dead_lead'))",
};

export type ClientFilters = { q: string; status: string; owner: string | null; page: number };
export async function clients(f: ClientFilters) {
  await staffOnly();
  const where = `${MAIL_CLIENT} and ${STATUS_SQL[f.status] ?? "true"} and ($2::uuid is null or p.owner_staff_id = $2)
    and ($3::text is null or p.name ilike $3 or p.city ilike $3 or p.country ilike $3
         or exists (select 1 from public.party_contacts pc where pc.party_id = p.id and (pc.email ilike $3 or pc.name ilike $3 or pc.phone ilike $3)))`;
  const args = [EXCLUDED_ADDRESSES, f.owner, like(f.q)];
  const [n] = await serviceQuery<{ n: number }>(`select count(*)::int n from public.parties p where ${where}`, args);
  const rows = await serviceQuery<ClientRow>(`${CLIENT} where ${where} order by x.last_contact desc nulls last limit ${PAGE} offset ${(f.page - 1) * PAGE}`, args);
  return { rows, total: n?.n ?? 0, pages: Math.max(1, Math.ceil((n?.n ?? 0) / PAGE)) };
}

export async function client(id: string) {
  await staffOnly();
  if (!uuid(id)) return null;
  return (await serviceQuery<ClientRow>(`${CLIENT} where ${MAIL_CLIENT} and p.id = $2`, [EXCLUDED_ADDRESSES, id]))[0] ?? null;
}

/** Clients that wrote to two people's mailboxes and have no owner decided yet. */
export async function clashes() {
  await staffOnly();
  return serviceQuery<{ party_id: string; name: string; mailboxes: string }>(
    `select x.party_id, p.name, (select string_agg(m.address, ', ' order by m.address) from public.mailboxes m where m.id = any(x.mailbox_ids)) mailboxes
       from public.party_conflicts x join public.parties p on p.id = x.party_id where x.resolved_at is null order by p.name limit 20`);
}

// ---------------------------------------------------------------- the study, and the rule settings
export type MonthRow = { month: string; conversations: number; won: number; lost: number; no_reply: number };
export async function monthly() {
  await staffOnly();
  return serviceQuery<MonthRow>(
    `select to_char(date_trunc('month', t.first_message_at at time zone 'Asia/Kolkata'), 'YYYY-MM') as month, count(*)::int conversations,
            count(*) filter (where c.outcome = 'won')::int won, count(*) filter (where c.outcome = 'lost')::int lost, count(*) filter (where c.outcome = 'no_reply')::int no_reply
       from public.mail_threads t join public.mailboxes mb on mb.id = t.mailbox_id left join public.thread_classification c on c.thread_id = t.id
      where ${OURS} and t.category in ('customer_inquiry', 'customer_order_ops') and t.first_message_at is not null
      group by 1 order by 1 desc limit 180`, [EXCLUDED_ADDRESSES]);
}

export const RULES = [
  ["follow_up_days", "Needs follow-up after (days without a reply)"],
  ["dead_lead_days", "Dead lead after (days: quoted, never ordered)"],
  ["lost_client_days", "Lost client after (days with no order)"],
] as const;

export async function ruleValues() {
  await staffOnly();
  const rows = await serviceQuery<{ key: string; value: string }>(`select key, value::text from public.mail_settings`);
  return new Map(rows.map((r) => [r.key, Number(r.value)]));
}
