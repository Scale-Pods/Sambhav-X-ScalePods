import "server-only";
import { q, qTx } from "./db";
import type { OrderParams } from "./orders";
import { W } from "./payments";

// Orders of each customer, month by month. Archived orders are counted too: they were archived to keep the order list short, not
// because they did not happen. The same customer written in different ways is one row (app.party_key).

export const MONTHS_SHOWN = 12;
export const CLIENTS_PAGE = 50;
export type ClientRow = { key: string; name: string; byMonth: Record<string, number>; total: number };
export type ClientOrder = { order_no: string; order_key: string; client: string; order_date: string; etd: string | null; lines: string; done_lines: string; status: string; salesperson: string | null; company: string | null; archived: boolean };

const PERSON = "initcap(lower(split_part(btrim(salesperson), ' ', 1)))"; // "MUKESH" and "Mukesh Jain" are one person

function where(p: OrderParams, person: string, search: boolean) {
  const w = new W();
  w.and("order_date is not null and coalesce(btrim(client), '') <> ''");
  w.range("order_date", p.f);
  if (p.company) w.and(`company like ${w.p("%" + p.company + "%")}`);
  if (person) w.and(`${PERSON} = ${w.p(person)}`);
  if (search) w.search(p.q, ["client"]);
  return w;
}

export async function clientMonths(p: OrderParams, person: string) {
  const w = where(p, person, true), all = where(p, "", false);
  const [cells, people] = await qTx((run) => Promise.all([
    run<{ k: string; name: string; m: string; n: number }>(
      `select app.party_key(client) k, (array_agg(client order by order_date desc))[1] name, to_char(order_date, 'YYYY-MM') m, count(*)::int n
         from public.v_orders_all where ${w.sql} group by 1, 3`, w.params),
    run<{ v: string }>(`select distinct ${PERSON} v from public.v_orders_all where ${all.sql} and coalesce(btrim(salesperson), '') <> '' order by 1`, all.params),
  ]));

  // every month from the first to the last with an order, the latest twelve of them
  const found = [...new Set(cells.map((c) => c.m))].sort();
  const months: string[] = [];
  if (found.length) {
    let [y, m] = found[0].split("-").map(Number);
    for (;;) {
      const at = `${y}-${String(m).padStart(2, "0")}`;
      months.push(at);
      if (at >= found[found.length - 1]) break;
      if (++m > 12) { m = 1; y++; }
    }
  }
  const shown = months.slice(-MONTHS_SHOWN);

  const byKey = new Map<string, ClientRow & { last: string }>();
  for (const c of cells) {
    if (!shown.includes(c.m)) continue;
    const row = byKey.get(c.k) ?? { key: c.k, name: c.name, byMonth: {}, total: 0, last: "" };
    row.byMonth[c.m] = c.n;
    row.total += c.n;
    if (c.m > row.last) { row.last = c.m; row.name = c.name; } // the name as it was written most recently
    byKey.set(c.k, row);
  }
  const rows: ClientRow[] = [...byKey.values()].sort((a, b) => b.total - a.total || a.name.localeCompare(b.name));
  const totals: Record<string, number> = {};
  for (const r of rows) for (const [m, n] of Object.entries(r.byMonth)) totals[m] = (totals[m] ?? 0) + n;
  return { months: shown, earlier: months.length - shown.length, rows, totals, orders: rows.reduce((s, r) => s + r.total, 0), people: people.map((x) => x.v).filter(Boolean) };
}

/** The orders behind one number: a customer, in one month or in all the months shown. */
export function clientOrders(p: OrderParams, person: string, key: string, months: string[]): Promise<ClientOrder[]> {
  const w = where(p, person, false);
  w.and(`app.party_key(client) = ${w.p(key)}`);
  w.and(`to_char(order_date, 'YYYY-MM') = any(${w.p(months)})`);
  return q<ClientOrder>(
    `select order_no, order_key, client, order_date::text, etd::text, lines::text, done_lines::text, status, salesperson, company,
            exists (select 1 from public.pay_hidden h where h.kind = 'order' and h.row_key = o.order_key) as archived
       from public.v_orders_all o where ${w.sql} order by o.order_date desc, o.order_no desc limit 200`, w.params);
}
