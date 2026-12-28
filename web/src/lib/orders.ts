import "server-only";
import { q, qTx } from "./db";
import { parseFilter, todayIST, type Filter } from "./filters";
import { W, list, type Page } from "./payments";
import { readColState, type ColState } from "./colstate";

// Orders and dispatch, read from the typed views over the synced Google Sheets (migrations 21-23).

export type Company = "SPF" | "SAI" | null;
export type OrderParams = { company: Company; f: Filter; q: string; page: number; show: string; plot: string; all?: boolean; cf?: ColState; valuesFor?: string };

export function readOrderParams(sp: Record<string, string | string[] | undefined>): OrderParams {
  const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
  const c = one(sp.entity);
  return {
    company: c === "SPF" || c === "SAI" ? c : null,
    f: parseFilter(sp as Record<string, string | undefined>, "fy"),
    q: (one(sp.q) ?? "").trim().slice(0, 80),
    page: Math.max(1, Number(one(sp.page)) || 1),
    show: one(sp.show) ?? "all",
    plot: one(sp.plot) === "753" || one(sp.plot) === "D15" ? (one(sp.plot) as string) : "all",
    cf: readColState(sp),
  };
}

const n = (v: string | number | null | undefined) => Number(v ?? 0);
const sfx = (c: number) => `${c} order${c === 1 ? "" : "s"}`;

// ---------------------------------------------------------------- orders
export type OrderRow = {
  order_no: string; order_no_num: number | null; company: string | null; salesperson: string | null; po_no: string | null; client: string | null; delivery_location: string | null;
  order_date: string | null; etd: string | null; po_url: string | null; lines: string; done_lines: string; status: string; grades: string | null; material: string | null;
  transporters: string | null; vehicles: string | null; has_testing: boolean | null;
  app_order_id: string | null; // set for an order typed into the app, null for one from the sheet
  order_key: string; // number and customer: the form gives some numbers to two customers
  ticks_status: string; // what the sent ticks alone say: Open or Complete
  status_by_hand: boolean; // status was chosen by someone, so it no longer follows the ticks
};

function orderWhere(p: OrderParams, withPeriod = true) {
  const w = new W();
  if (p.company) w.and(`company like ${w.p("%" + p.company + "%")}`);
  if (withPeriod) w.range("order_date", p.f);
  w.search(p.q, ["order_no", "client", "po_no", "salesperson", "grades", "vehicles", "transporters", "delivery_location"]);
  return w;
}

export function ordersList(p: OrderParams): Promise<Page<OrderRow>> {
  const w = orderWhere(p);
  if (p.show === "open") w.and("status = 'Open'");
  if (p.show === "complete") w.and("status = 'Complete'");
  if (p.show === "closed") w.and("status = 'Closed'");
  if (p.show === "late") w.and(`status = 'Open' and etd < ${w.p(todayIST())}::date`);
  return list<OrderRow>("v_orders", w, "entered_at desc nulls last, order_no_num desc nulls last, order_no desc", p, "lines");
}

/**
 * The order (or orders: one number can belong to two customers) under a number, archived or not. `customer` picks one of them.
 */
export async function orderDetail(no: string, customer?: string) {
  const found = await q<OrderRow>(`select * from public.v_orders_all where order_no = $1 order by entered_at desc nulls last`, [no]);
  const order = customer !== undefined ? (found.find((o) => o.order_key === `${no}|${customer}`) ?? null) : found.length === 1 ? found[0] : null;
  if (!order) return { order: null, others: found, lines: [], archivedId: null };
  const [lines, archived] = await Promise.all([
    q<Record<string, string | boolean | null>>(`select * from public.v_order_lines_all where order_key = $1 order by case when sr_no ~ '^[0-9]+$' then sr_no::int end nulls last, row_no`, [order.order_key]),
    q<{ id: string }>(`select id from public.pay_hidden where kind = 'order' and row_key = $1`, [order.order_key]),
  ]);
  return { order, others: found.filter((o) => o.order_key !== order.order_key), lines, archivedId: archived[0]?.id ?? null };
}

/** Who entered an order typed into the app, and when. */
export async function appOrderBy(id: string) {
  const [r] = await q<{ full_name: string | null; created_at: string }>(
    `select s.full_name, to_char(o.created_at at time zone 'Asia/Kolkata', 'DD Mon YYYY') created_at from public.app_orders o left join public.staff s on s.id = o.created_by where o.id = $1`, [id]);
  return r ?? null;
}

export type OrderFormOptions = { salespeople: string[]; clients: string[]; places: string[]; grades: string[]; transporters: string[]; labs: string[]; people: string[] };

/** Suggestions for the order form, taken from the last year and a half of orders, most used first. */
export async function orderFormOptions(): Promise<OrderFormOptions> {
  const rows = await q<{ k: string; v: string }>(
    `with l as (select * from public.v_order_lines_all where order_date >= current_date - 550),
     t as (select 'salespeople' k, btrim(salesperson) v from l union all select 'clients', btrim(client) from l union all select 'places', upper(btrim(delivery_location)) from l
           union all select 'grades', upper(btrim(grade)) from l union all select 'transporters', upper(btrim(transporter)) from l union all select 'labs', btrim(lab) from l
           union all select 'people', initcap(btrim(x)) from l, unnest(string_to_array(people_needed, ',')) x)
     select k, max(v) v from t where v is not null and upper(v) not in ('', 'NA', 'N/A', 'NO', 'NIL', '-', 'PENDING', 'PENIDNG') group by k, upper(v) order by k, count(*) desc`);
  const of = (k: string, max: number) => rows.filter((r) => r.k === k).map((r) => r.v).slice(0, max);
  // "Sagar" is left out when "Sagar Chauhan" is in the list
  const names = of("salespeople", 20);
  return {
    salespeople: names.filter((n) => n.includes(" ") || !names.some((m) => m.toLowerCase().startsWith(n.toLowerCase() + " "))),
    clients: of("clients", 600), places: of("places", 100), grades: of("grades", 80), transporters: of("transporters", 60), labs: of("labs", 10),
    // the people who load most often; a short form ("Vena" for Venaram) is left out
    people: of("people", 12).filter((n, _, all) => !all.some((m) => m !== n && m.toLowerCase().startsWith(n.toLowerCase()))).slice(0, 8),
  };
}

export type OrderFile = { id: string; order_key: string; kind: "po" | "invoice" | "dispatch" | "other"; dispatch_id: string | null; file_name: string; by: string | null; at: string };

/** The files attached to these orders, oldest first. */
export async function orderFiles(keys: string[]): Promise<OrderFile[]> {
  if (!keys.length) return [];
  return q<OrderFile>(
    `select f.id, f.order_key, f.kind, f.dispatch_id, f.file_name, s.full_name as by, to_char(f.created_at at time zone 'Asia/Kolkata', 'DD Mon YY') as at
       from public.order_files f left join public.staff s on s.id = f.created_by where f.order_key = any($1) order by f.created_at`, [keys]);
}

/** Who set this order's status by hand, and when. Nothing for an order that follows its ticks. */
export async function orderStatusBy(key: string) {
  const [r] = await q<{ full_name: string | null; at: string }>(
    `select s.full_name, to_char(h.set_at at time zone 'Asia/Kolkata', 'DD Mon YY') as at from public.order_hand_status h left join public.staff s on s.id = h.set_by where h.order_key = $1`, [key]);
  return r ?? null;
}

export type OrderDispatch = { id: string; dispatch_date: string; vehicle_no: string | null; transporter: string | null; lr_no: string | null; note: string | null; by: string | null };

/** The dispatch details typed for an order, oldest first. */
export async function orderDispatches(key: string): Promise<OrderDispatch[]> {
  return q<OrderDispatch>(
    `select d.id, d.dispatch_date::text as dispatch_date, d.vehicle_no, d.transporter, d.lr_no, d.note, s.full_name as by
       from public.order_dispatches d left join public.staff s on s.id = d.created_by where d.order_key = $1 order by d.dispatch_date, d.created_at`, [key]);
}

export async function orderOverview(p: OrderParams) {
  const today = todayIST();
  const mk = (period = true) => orderWhere({ ...p, q: "" }, period);
  const lineW = () => { const w = new W(); if (p.company) w.and(`company = ${w.p(p.company)}`); w.range("order_date", p.f); return w; };
  const openW = mk(false); const lateFrom = openW.p(today);

  const [inPeriod, open, monthly, topClients, bySales, grades, material, transport, openOldest] = await qTx((q) => {
    const run = <T,>(sql: (w: W) => string, w: W) => q<T>(sql(w), w.params);
    return Promise.all([
    run<{ n: string; done: string; lines: string }>((w) => `select count(*) n, count(*) filter (where status = 'Complete') done, coalesce(sum(lines),0) lines from public.v_orders where ${w.sql}`, mk()),
    run<{ n: string; lines: string; late: string; open_lines: string }>((w) =>
      `select count(*) filter (where status = 'Open') n, coalesce(sum(lines - done_lines) filter (where status = 'Open'),0) open_lines,
              count(*) filter (where status = 'Open' and etd < ${lateFrom}::date) late, 0 lines from public.v_orders where ${w.sql}`, openW),
    run<{ m: string; spf: string; sai: string }>((w) =>
      `select to_char(date_trunc('month', order_date), 'YYYY-MM-DD') m, count(*) filter (where company like '%SPF%') spf, count(*) filter (where company like '%SAI%') sai
       from public.v_orders where ${w.sql} and order_date is not null group by 1 order by 1`, mk()),
    run<{ label: string; v: string; n: string }>((w) =>
      `select max(coalesce(client, '(no name)')) label, count(*) v, coalesce(sum(lines),0) n from public.v_orders where ${w.sql} group by btrim(regexp_replace(regexp_replace(upper(coalesce(client, '')), '\m(PRIVATE|PVT|LIMITED|LTD|LLP|CO)\M', '', 'g'), '[^A-Z0-9]+', ' ', 'g')) order by 2 desc, 3 desc limit 10`, mk()),
    run<{ label: string; v: string; n: string }>((w) =>
      `select coalesce(initcap(lower(split_part(btrim(salesperson), ' ', 1))), '(none)') label, count(*) v, coalesce(sum(lines),0) n from public.v_orders where ${w.sql} group by 1 order by 2 desc`, mk()),
    run<{ label: string; v: string }>((w) =>
      `select g label, count(*) v from (select unnest(string_to_array(grades, ', ')) g from public.v_orders where ${w.sql}) t where g is not null group by 1 order by 2 desc limit 10`, mk()),
    run<{ label: string; v: string }>((w) =>
      `select coalesce(material, '(not stated)') label, count(*) v from public.v_order_lines where ${w.sql} group by 1 order by 2 desc`, lineW()),
    run<{ label: string; v: string }>((w) =>
      `select t label, count(*) v from (select unnest(string_to_array(transporters, ', ')) t from public.v_orders where ${w.sql}) x where t is not null and upper(btrim(t)) not in ('NA','N/A','NO','PENDING','-','') group by 1 order by 2 desc limit 8`, mk()),
    run<{ order_no: string; order_key: string; client: string | null; order_date: string | null; etd: string | null; lines: string; done_lines: string; salesperson: string | null }>((w) =>
      `select order_no, order_key, client, order_date, etd, lines, done_lines, salesperson from public.v_orders where ${w.sql} and status = 'Open' order by etd asc nulls last, order_no_num desc limit 12`, mk(false)),
  ]);
  });
  return {
    period: { n: n(inPeriod[0].n), done: n(inPeriod[0].done), lines: n(inPeriod[0].lines) },
    open: { n: n(open[0].n), late: n(open[0].late), lines: n(open[0].open_lines) },
    monthly: monthly.map((m) => ({ k: m.m, spf: n(m.spf), sai: n(m.sai) })),
    topClients: topClients.map((r) => ({ label: r.label, value: n(r.v), extra: `${n(r.n)} lines` })),
    bySales: bySales.map((r) => ({ label: r.label, value: n(r.v), extra: `${n(r.n)} lines` })),
    grades: grades.map((r) => ({ label: r.label, value: n(r.v), extra: sfx(n(r.v)) })),
    material: material.map((r) => ({ label: r.label, value: n(r.v) })),
    transport: transport.map((r) => ({ label: r.label, value: n(r.v), extra: sfx(n(r.v)) })),
    openOldest,
  };
}

// ---------------------------------------------------------------- vehicle / outward register
export type TripRow = { month_tab: string; row_no: number; plot: string; vehicle_no: string | null; grade: string | null; dispatch_date: string | null; invoice_no: string | null; weight_kg: string | null; entity: string | null; ref: string };

function tripWhere(p: OrderParams, search = true) {
  const w = new W();
  if (p.company) w.and(`entity ilike ${w.p(p.company === "SAI" ? "SAI%" : "SPF%")}`);
  if (p.plot !== "all") w.and(`plot = ${w.p(p.plot)}`);
  w.range("dispatch_date", p.f);
  if (search) w.search(p.q, ["vehicle_no", "grade", "invoice_no", "entity"]);
  return w;
}

export function tripsList(p: OrderParams): Promise<Page<TripRow>> {
  return list<TripRow>("v_vehicle_register", tripWhere(p), "dispatch_date desc nulls last, row_no desc", p, "weight_kg");
}

export async function vehiclesOverview(p: OrderParams) {
  const w = () => tripWhere({ ...p, q: "" }, false);
  const [tot, monthly, byEntity, byGrade, typed, undated] = await qTx((q) => {
    const run = <T,>(sql: (w: W) => string) => { const x = w(); return q<T>(sql(x), x.params); };
    return Promise.all([
    run<{ trips: string; kg: string }>((x) => `select count(*) trips, coalesce(sum(weight_kg),0) kg from public.v_vehicle_register where ${x.sql}`),
    run<{ m: string; p753: string; d15: string }>((x) =>
      `select to_char(date_trunc('month', dispatch_date), 'YYYY-MM-DD') m, coalesce(sum(weight_kg) filter (where plot = '753'),0) p753, coalesce(sum(weight_kg) filter (where plot = 'D15'),0) d15
       from public.v_vehicle_register where ${x.sql} and dispatch_date is not null group by 1 order by 1`),
    run<{ label: string; kg: string; n: string }>((x) =>
      `select coalesce(entity, '(not stated)') label, coalesce(sum(weight_kg),0) kg, count(*) n from public.v_vehicle_register where ${x.sql} group by 1 order by 2 desc`),
    run<{ label: string; kg: string; n: string }>((x) =>
      `select coalesce(case when upper(regexp_replace(grade, '\\s+', '', 'g')) ~ '^[0-9]+$' then 'GR' || upper(regexp_replace(grade, '\\s+', '', 'g')) else upper(regexp_replace(grade, '\\s+', '', 'g')) end, '(not stated)') label, coalesce(sum(weight_kg),0) kg, count(*) n from public.v_vehicle_register where ${x.sql} group by 1 order by 2 desc limit 10`),
    q<{ cells: string[] }>(`select cells from public.sheet_rows where source_key = 'dispatch_26_27' and tab = '26-27' and row_no between 2 and 13 and deleted_at is null order by row_no`),
    q<{ n: string }>(`select count(*) n from public.v_vehicle_register where dispatch_date is null`),
  ]);
  });
  const num = (t: string | undefined) => Number(String(t ?? "").replace(/[^0-9.\-]/g, "")) || 0;
  return {
    trips: n(tot[0].trips), kg: n(tot[0].kg),
    monthly: monthly.map((m) => ({ k: m.m, p753: n(m.p753), d15: n(m.d15) })),
    byEntity: byEntity.map((r) => ({ label: r.label, kg: n(r.kg), n: n(r.n) })),
    byGrade: byGrade.map((r) => ({ label: r.label, kg: n(r.kg), n: n(r.n) })),
    typed: typed.filter((r) => r.cells[0] && num(r.cells[3])).map((r) => ({ month: r.cells[0], p753: num(r.cells[1]), d15: num(r.cells[2]), total: num(r.cells[3]), rs: num(r.cells[4]) })),
    undated: n(undated[0].n),
  };
}
