import "server-only";
import { q, qTx } from "@/lib/db";
import { RELATIONS, STATUSES, TIERS } from "./labels";

// The market list. What a person may see is decided in the database (migration 20261221100000_market): the owner and administrators
// see every company, anyone else only the ones assigned to them; competitors and export buyers are for the owner and administrators.

export const PAGE_SIZE = 50;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type Company = {
  id: string; gstin: string; name: string; segment: string; tier: string; score: number; value: number; txns: number;
  materials: string[]; groups: string[]; relevance: string; state: string; city: string | null; areas: string[]; pins: string[];
  address: string | null; territory: string[]; assignedTo: string | null; assignee: string | null; status: string; nextDate: string | null;
  rel: string; bills: number; billed: number; lastBill: string | null;
};

export type Filters = {
  q: string; state: string; city: string; tier: string; material: string; rel: string; segment: string; territory: string;
  status: string; who: string; competitor: string; sort: string; page: number;
};

const SORTS: Record<string, string> = {
  value: "value_inr desc, name",
  score: "score desc, value_inr desc",
  name: "name",
  next: "next_date asc nulls last, value_inr desc",
  billed: "billed desc nulls last, value_inr desc",
};

export function readFilters(sp: Record<string, string | undefined>): Filters {
  const text = (k: string) => (sp[k] && sp[k] !== "all" ? sp[k]!.slice(0, 100) : "");
  return {
    q: (sp.q ?? "").trim().slice(0, 100), state: text("state"), city: text("city"),
    tier: TIERS.some(([v]) => v === sp.tier) ? sp.tier! : "",
    material: text("material"), rel: RELATIONS.some(([v]) => v === sp.rel) ? sp.rel! : "", segment: text("segment"), territory: text("territory"),
    status: sp.status === "due" || STATUSES.some(([v]) => v === sp.status) ? sp.status! : "",
    who: sp.who === "none" || UUID.test(sp.who ?? "") ? sp.who! : "",
    competitor: text("competitor"), sort: SORTS[sp.sort ?? ""] ? sp.sort! : "value", page: Math.max(1, Math.floor(Number(sp.page)) || 1),
  };
}

// each company set against Tally by GSTIN: billed by us, bought from, or only known as a ledger
const BASE = `
  with sales as (
    select upper(btrim(party_gstin)) as gstin, count(*)::int as bills, sum(abs(amount)) as billed, max(voucher_date) as last_bill
      from public.tally_vouchers
     where voucher_type = 'Sales' and deleted_at is null and not coalesce(is_cancelled, false) and party_gstin is not null
     group by 1),
  bought as (
    select distinct upper(btrim(party_gstin)) as gstin from public.tally_vouchers
     where voucher_type = 'Purchase' and deleted_at is null and not coalesce(is_cancelled, false) and party_gstin is not null),
  books as (select distinct upper(btrim(gstin)) as gstin from public.tally_ledgers where deleted_at is null and gstin is not null),
  c as (
    select m.*, coalesce(s.bills, 0) as bills, coalesce(s.billed, 0) as billed, s.last_bill, p.full_name as assignee,
           case when s.gstin is not null then 'customer' when b.gstin is not null then 'supplier' when l.gstin is not null then 'in_books' else 'new' end as rel
      from public.market_companies m
      left join sales s on s.gstin = m.gstin
      left join bought b on b.gstin = m.gstin
      left join books l on l.gstin = m.gstin
      left join public.staff p on p.id = m.assigned_to)`;

const FIELDS = `id, gstin, name, segment, tier, score, value_inr::float8 as value, txns, materials, material_groups as groups, relevance, state, city, areas, pins,
  address, territory, assigned_to as "assignedTo", assignee, status, to_char(next_date, 'YYYY-MM-DD') as "nextDate",
  rel, bills, billed::float8 as billed, to_char(last_bill, 'YYYY-MM-DD') as "lastBill"`;

const DUE = `next_date <= (now() at time zone 'Asia/Kolkata')::date and status not in ('converted', 'not_interested')`;

function where(f: Filters): { sql: string; params: unknown[] } {
  const parts: string[] = [];
  const params: unknown[] = [];
  const add = (make: (n: string) => string, v: unknown) => { params.push(v); parts.push(make("$" + params.length)); };
  if (f.q) add((n) => `(name ilike ${n} or gstin ilike ${n} or coalesce(address, '') ilike ${n} or coalesce(city, '') ilike ${n} or array_to_string(areas, ' ') ilike ${n} or array_to_string(pins, ' ') ilike ${n})`, `%${f.q.replace(/[\\%_]/g, "\\$&")}%`);
  if (f.state) add((n) => `state = ${n}`, f.state);
  if (f.city) add((n) => `city = ${n}`, f.city);
  if (f.tier) add((n) => `tier = ${n}`, f.tier);
  if (f.material) add((n) => `material_groups @> array[${n}::text]`, f.material);
  if (f.rel) add((n) => `rel = ${n}`, f.rel);
  if (f.segment) add((n) => `segment = ${n}`, f.segment);
  if (f.territory) add((n) => `territory @> array[${n}::text]`, f.territory);
  if (f.status === "due") parts.push(DUE);
  else if (f.status) add((n) => `status = ${n}`, f.status);
  if (f.who === "none") parts.push("assigned_to is null");
  else if (f.who) add((n) => `assigned_to = ${n}::uuid`, f.who);
  // for anyone but the owner and administrators this table is empty, so the filter cannot be used to guess who supplies whom
  if (f.competitor) add((n) => `exists (select 1 from public.market_suppliers x where x.company_id = c.id and x.supplier = ${n})`, f.competitor);
  return { sql: parts.length ? "where " + parts.join(" and ") : "", params };
}

export type Totals = { n: number; tierA: number; customers: number; value: number; due: number };

export async function marketList(f: Filters): Promise<{ totals: Totals; rows: Company[] }> {
  const w = where(f);
  return qTx(async (run) => {
    const [totals] = await run<Totals>(
      `${BASE} select count(*)::int as n, count(*) filter (where tier = 'A')::int as "tierA", count(*) filter (where rel = 'customer')::int as customers,
              coalesce(sum(value_inr), 0)::float8 as value, count(*) filter (where ${DUE})::int as due from c ${w.sql}`, w.params);
    const last = Math.max(1, Math.ceil(totals.n / PAGE_SIZE));
    const rows = await run<Company>(`${BASE} select ${FIELDS} from c ${w.sql} order by ${SORTS[f.sort]} limit ${PAGE_SIZE} offset ${(Math.min(f.page, last) - 1) * PAGE_SIZE}`, w.params);
    return { totals, rows };
  });
}

/** Every company the filters pick, for a bulk assignment or a download. */
export async function marketAll(f: Filters): Promise<Company[]> {
  const w = where(f);
  return q<Company>(`${BASE} select ${FIELDS} from c ${w.sql} order by ${SORTS[f.sort]}`, w.params);
}

export type Choice = { value: string; n: number };
export type Person = { id: string; name: string; login: boolean };

export async function marketChoices(f: Filters, admin: boolean) {
  return qTx(async (run) => {
    const states = await run<Choice>(`select state as value, count(*)::int as n from public.market_companies group by 1 order by 2 desc`);
    const cities = f.state ? await run<Choice>(`select city as value, count(*)::int as n from public.market_companies where state = $1 and city is not null group by 1 order by 2 desc, 1`, [f.state]) : [];
    const materials = await run<Choice>(`select g as value, count(*)::int as n from public.market_companies, unnest(material_groups) g group by 1 order by 2 desc`);
    const territories = await run<Choice>(`select t as value, count(*)::int as n from public.market_companies, unnest(territory) t group by 1 order by 2 desc`);
    const competitors = admin ? await run<Choice>(`select supplier as value, count(*)::int as n from public.market_suppliers group by 1 order by 2 desc`) : [];
    const people = admin ? await run<Person>(`select id, full_name as name, auth_user_id is not null as login from public.staff where active and role::text <> 'partner_rs' order by full_name`) : [];
    return { states, cities, materials, territories, competitors, people };
  });
}

export type Note = { id: string; staffId: string | null; status: string; nextDate: string | null; note: string | null; at: string; by: string | null; companyId: string; company: string };

const NOTE = `select n.id, n.status, to_char(n.next_date, 'YYYY-MM-DD') as "nextDate", n.note, to_char(n.created_at at time zone 'Asia/Kolkata', 'DD-MM-YYYY HH24:MI') as at,
  p.full_name as by, n.staff_id as "staffId", c.id as "companyId", c.name as company
  from public.market_notes n join public.market_companies c on c.id = n.company_id left join public.staff p on p.id = n.staff_id`;

export async function marketCompany(id: string) {
  if (!UUID.test(id)) return null;
  return qTx(async (run) => {
    const [company] = await run<Company>(`${BASE} select ${FIELDS} from c where id = $1`, [id]);
    if (!company) return null;
    const suppliers = (await run<{ supplier: string }>(`select supplier from public.market_suppliers where company_id = $1 order by supplier`, [id])).map((r) => r.supplier);
    const notes = await run<Note>(`${NOTE} where n.company_id = $1 order by n.created_at desc limit 100`, [id]);
    const nearby = company.pins.length
      ? await run<Company>(`${BASE} select ${FIELDS} from c where pins && $2::text[] and state = $3 and id <> $1 order by value_inr desc limit 15`, [id, company.pins, company.state])
      : [];
    return { company, suppliers, notes, nearby };
  });
}

export type PersonRow = { id: string; name: string; total: number; open: number; contacted: number; meetings: number; quoted: number; converted: number; due: number; last: string | null };

export async function marketActivity() {
  return qTx(async (run) => {
    const people = await run<PersonRow>(
      `select p.id, p.full_name as name, count(*)::int as total,
              count(*) filter (where c.status = 'not_contacted')::int as open,
              count(*) filter (where c.status = 'called')::int as contacted,
              count(*) filter (where c.status = 'meeting_fixed')::int as meetings,
              count(*) filter (where c.status in ('quotation_sent', 'negotiating'))::int as quoted,
              count(*) filter (where c.status = 'converted')::int as converted,
              count(*) filter (where ${DUE})::int as due,
              (select to_char(max(n.created_at) at time zone 'Asia/Kolkata', 'DD-MM-YYYY') from public.market_notes n where n.staff_id = p.id) as last
         from public.market_companies c join public.staff p on p.id = c.assigned_to group by p.id, p.full_name order by total desc`);
    const upcoming = await run<Company>(
      `${BASE} select ${FIELDS} from c where next_date is not null and status not in ('converted', 'not_interested')
         and next_date <= (now() at time zone 'Asia/Kolkata')::date + 14 order by next_date limit 100`);
    const notes = await run<Note>(`${NOTE} order by n.created_at desc limit 50`);
    return { people, upcoming, notes };
  });
}

export type Buyer = { code: string; name: string; country: string | null; value: number; shipments: number; materials: string[]; suppliers: string[] };

export async function exportBuyers(find: string): Promise<Buyer[]> {
  return q<Buyer>(
    `select code, name, country, value_inr::float8 as value, shipments, materials, suppliers from public.market_export_buyers
      where $1 = '' or name ilike $1 or coalesce(country, '') ilike $1 or array_to_string(materials, ' ') ilike $1 order by value_inr desc`,
    [find ? `%${find.replace(/[\\%_]/g, "\\$&")}%` : ""]);
}

export type Demand = { name: string; companies: number; customers: number; value: number };

/** Where the demand is, for the Forecasting page. The file gives no dates, so this is who buys what, not how demand moves over time. */
export async function marketDemand() {
  return qTx(async (run) => {
    const materials = await run<Demand>(
      `${BASE} select g as name, count(*)::int as companies, count(*) filter (where rel = 'customer')::int as customers, sum(value_inr)::float8 as value
         from c, unnest(material_groups) g group by 1 order by 4 desc`);
    const states = await run<Demand>(
      `${BASE} select state as name, count(*)::int as companies, count(*) filter (where rel = 'customer')::int as customers, sum(value_inr)::float8 as value
         from c group by 1 order by 4 desc limit 10`);
    const prospects = await run<Company>(`${BASE} select ${FIELDS} from c where tier = 'A' and rel = 'new' and status <> 'not_interested' order by value_inr desc limit 15`);
    return { materials, states, prospects };
  });
}
