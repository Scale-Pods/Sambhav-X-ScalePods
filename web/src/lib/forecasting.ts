import "server-only";
import { q } from "./db";
import { todayIST } from "./filters";

// Forecasting & the 12 parameters. One rule runs through this file: every figure shown comes from the records (stock book, payment sheets, orders,
// quotations, mill orders, Tally). Where the records cannot give a figure it is null, and the screen says "not available" and why. Nothing is assumed.
//
// Sources: sales, receivables and supplier spend = the payment sheets (both companies, the same as the Invoices and payments pages);
// gross profit = Tally basic sales less basic purchases (Decision #5; only the company that syncs Tally); stock and weight sold = the stock book.
// Sheet sales amounts include GST; where they are added to order values (which do not), they are divided by 1.18.

/** Financial year quarter helpers (Decision #1: Q1 Apr–Jun, Q2 Jul–Sep, Q3 Oct–Dec, Q4 Jan–Mar). */
export type QuarterCode = 1 | 2 | 3 | 4;
export type CompanyFilter = "BOTH" | "SPF" | "SAI";
export type TargetMode = "conservative" | "aggressive";
export type StockZone = "red" | "yellow" | "green" | "excess" | "idle";

export interface ForecastFilter {
  fyQuarter: string; // e.g. "FY26-27 Q4": the quarter the forecast and targets are for
  company: CompanyFilter;
  salesperson: string | null;
  grade: string | null;
  thicknessMm: number | null;
  customer: string | null;
  targetMode: TargetMode;
}

export const KEY_PERSONS: { person: string; company: "SPF" | "SAI" }[] = [
  { person: "Harshil", company: "SPF" },
  { person: "Sagar", company: "SPF" },
  { person: "Mukesh", company: "SPF" },
  { person: "Ronik", company: "SPF" },
  { person: "Aishwariya", company: "SPF" },
  { person: "Siddh", company: "SPF" },
  { person: "Ronak", company: "SAI" },
  { person: "Harshil", company: "SAI" },
  { person: "Mukesh", company: "SAI" },
];

export const ALL_SALESPERSONS = Array.from(new Set(KEY_PERSONS.map((k) => k.person)));

const GST = 1.18;
const INTEREST = 0.015; // 1.5% a month on the purchase value of stock (the client's figure)

type Quarter = { label: string; fyStartYear: number; quarter: QuarterCode; from: string; to: string };

export function fyQuarterBounds(fyStartYear: number, quarter: QuarterCode): Quarter {
  const fyLabel = `FY${String(fyStartYear).slice(2)}-${String(fyStartYear + 1).slice(2)}`;
  const ranges: Record<QuarterCode, [string, string]> = {
    1: [`${fyStartYear}-04-01`, `${fyStartYear}-06-30`],
    2: [`${fyStartYear}-07-01`, `${fyStartYear}-09-30`],
    3: [`${fyStartYear}-10-01`, `${fyStartYear}-12-31`],
    4: [`${fyStartYear + 1}-01-01`, `${fyStartYear + 1}-03-31`],
  };
  const [from, to] = ranges[quarter];
  return { label: `${fyLabel} Q${quarter}`, fyStartYear, quarter, from, to };
}

export function currentFyQuarter(today = todayIST()): Quarter {
  const [y, m] = today.split("-").map(Number);
  const fyStartYear = m >= 4 ? y : y - 1;
  const quarter: QuarterCode = m >= 4 && m <= 6 ? 1 : m >= 7 && m <= 9 ? 2 : m >= 10 && m <= 12 ? 3 : 4;
  return fyQuarterBounds(fyStartYear, quarter);
}

const shiftQuarter = (x: Quarter, by: 1 | -1): Quarter =>
  by === 1
    ? x.quarter === 4 ? fyQuarterBounds(x.fyStartYear + 1, 1) : fyQuarterBounds(x.fyStartYear, (x.quarter + 1) as QuarterCode)
    : x.quarter === 1 ? fyQuarterBounds(x.fyStartYear - 1, 4) : fyQuarterBounds(x.fyStartYear, (x.quarter - 1) as QuarterCode);

export function parseFyQuarter(input?: string | null): Quarter | null {
  const m = input?.trim().match(/^FY(\d{2})-(\d{2})\s*Q([1-4])$/i);
  return m ? fyQuarterBounds(2000 + Number(m[1]), Number(m[3]) as QuarterCode) : null;
}

/** The coming quarter (the one forecasts are for), then the current one and the past five years. */
export function availableFyQuarters(today = todayIST()): string[] {
  let x = currentFyQuarter(today);
  const list = [shiftQuarter(x, 1).label];
  for (let i = 0; i < 20; i++) { list.push(x.label); x = shiftQuarter(x, -1); }
  return list;
}

export interface StockCell {
  grade: string;
  thicknessMm: number;
  stockKg: number;
  plates: number;
  incomingMillKg: number;
  projectedKg: number;
  avgMonthlySoldKg: number;
  monthsOfCover: number | null; // null: nothing of this size sold in a year, so cover cannot be worked out
  daysOfStock: number | null;
  leadTimeDays: number;
  safetyStockDays: number;
  zone: StockZone;
  stockValueInr: number | null; // from the purchase rate in the stock sheet (or the grade's average rate); null when no rate is known
  monthlyInterestInr: number | null;
  valuedKg: number;
  age6to12mKg: number;
  ageOver1yKg: number;
  poAction: "ORDER_NOW" | "ORDER_SOON" | "OK" | "PUSH_SALES";
  recommendedOrderKg: number;
}

export interface SalesTargetRow {
  fyQuarter: string;
  company: "SPF" | "SAI";
  salesperson: string;
  conservativeInr: number;
  aggressiveInr: number;
  newCustomersTarget: number;
  debtorDaysTarget: number;
  confirmedInr: number;
  expectedRepeatInr: number;
  forecastInr: number;
  attainmentPct: number | null; // null: no target entered
}

export interface AlertRuleRow {
  code: string;
  title: string;
  category: string;
  conditionSummary: string;
  thresholdValue: number | null;
  thresholdUnit: string | null;
  cooldownHours: number;
  channels: string[];
  promptTemplate: string;
  enabled: boolean;
}

export interface ActiveAlert {
  code: string;
  severity: "red" | "yellow" | "info";
  title: string;
  detail: string;
  action: string;
  promptPreview: string;
}

export interface Dream11Account {
  customer: string;
  slot: "Grow" | "Win back" | "Crack";
  salesperson: string | null;
  note: string;
}

export interface ScorecardItem {
  name: string;
  sub: string;
  status: "green" | "yellow" | "red" | "neutral";
  metrics: { label: string; value: string }[];
}

export interface ReadinessItem {
  id: number;
  item: string;
  why: string;
  owner: string;
  status: "ready" | "partial" | "pending";
  detail: string;
}

export interface ForecastingSnapshot {
  filter: ForecastFilter;
  quarterBounds: { label: string; from: string; to: string };
  quarters: string[];
  persons: string[];
  warnings: string[]; // parts that could not be loaded: shown on the screen, never hidden
  // Parameter 1: last completed quarter, and the chosen quarter in earlier years
  pastSales: {
    label: string;
    salesInr: number;
    grossProfitInr: number | null;
    tonnage: number;
    fiveYearSameQuarter: { fyLabel: string; salesInr: number | null; gpInr: number | null; tonnage: number | null }[];
  };
  // Parameter 2
  nextQuarterForecast: {
    confirmedInr: number;
    openLines: number;
    unpricedLines: number;
    likelyInr: number | null;
    likelyWhy: string;
    expectedRepeatInr: number;
    repeatCustomers: number;
    totalForecastInr: number;
    targetInr: number | null;
    gapInr: number | null;
  };
  // Parameters 3 & 10
  stockSummary: {
    totalKg: number;
    totalValueInr: number | null; // null: no purchase rate is visible (only the owner and administrators can read them)
    valuedPct: number;
    monthlyInterestInr: number | null;
    redCount: number;
    yellowCount: number;
    greenCount: number;
    excessCount: number;
    idleCount: number;
    deadStock6mKg: number;
    deadStock1yKg: number;
    deadStockInterestMonthlyInr: number | null;
    unmatchedMillKg: number;
  };
  stockCells: StockCell[];
  // Parameters 4 & 5
  topCustomers: { customer: string; salesInr: number; invoices: number; lastInvoice: string | null; owedInr: number; overdueDays: number | null }[];
  futureTopCustomers: { customer: string; recentQuotes: number; earlierQuotes: number }[];
  // Parameter 6
  dream11: Dream11Account[];
  // Parameter 7
  funnel: { days: number; leads: number; quotations: number; orders: number; quotesMarkedWon: number };
  // Parameter 8
  receivables: {
    totalOwedInr: number;
    overdueInr: number;
    avgAgeDays: number | null;
    targetDebtorDays: number | null;
    buckets: { label: string; amountInr: number; count: number }[];
    slowingPayers: { customer: string; owedInr: number; overdueDays: number }[];
  };
  // Parameter 9 (gross profit by grade or person cannot be worked out yet, so weight and sales are shown)
  leaderboard: { byGrade: { name: string; tonnes: number }[]; bySalesperson: { name: string; salesInr: number; invoices: number }[] };
  // Parameter 11
  suppliers: { vendor: string; bills: number; spendInr: number }[];
  // Parameter 12
  deliveryHealth: { openOrders: number; pastDeliveryDate: number; withinDatePct: number | null; byPerson: { salesperson: string; open: number; late: number }[] };
  targets: SalesTargetRow[];
  scorecards: { teamMembers: ScorecardItem[]; salesPartners: ScorecardItem[]; operations: ScorecardItem[] };
  alertRules: AlertRuleRow[];
  activeAlerts: ActiveAlert[];
  readiness: ReadinessItem[];
}

const n = (v: unknown) => Number(v ?? 0);
const round = (v: unknown) => Math.round(n(v));
const first = (s: string | null | undefined) => (s ?? "").trim().split(/\s+/)[0]?.toLowerCase() ?? "";
const likeOf = (s: string) => `%${s.replace(/[\\%_]/g, (c) => "\\" + c)}%`;
const FIRST_NAME = (col: string) => `lower(split_part(btrim(coalesce(${col}, '')), ' ', 1))`;

/** The mill writes short grade names ("GR 11", "GR 16M03"); the stock book writes them in full. Both are reduced to one key. */
export function millGradeKey(name: string): string | null {
  const s = name.toUpperCase();
  if (/16\s*M[O0]\s*3/.test(s)) return "16MO3";
  const m = /GR(?:ADE)?\.?\s*:?\s*(\d{1,2})\b/.exec(s);
  if (m && (/387/.test(s) || /^\s*GR/.test(s))) return `GR${m[1]}`;
  return null;
}

function classifyZone(months: number): StockZone {
  if (months < 1) return "red";
  if (months < 2) return "yellow";
  if (months <= 6) return "green";
  return "excess";
}

function renderTemplate(tpl: string, vars: Record<string, string | number>): string {
  return tpl.replace(/\{\{(\w+)\}\}/g, (_, k) => String(vars[k] ?? `{{${k}}}`));
}

export async function getForecastingSnapshot(partial?: Partial<ForecastFilter>): Promise<ForecastingSnapshot> {
  const today = todayIST();
  const current = currentFyQuarter(today);
  const qb = parseFyQuarter(partial?.fyQuarter) ?? shiftQuarter(current, 1);
  const last = shiftQuarter(current, -1);
  const filter: ForecastFilter = {
    fyQuarter: qb.label,
    company: partial?.company === "SPF" || partial?.company === "SAI" ? partial.company : "BOTH",
    salesperson: partial?.salesperson?.trim() || null,
    grade: partial?.grade?.trim() || null,
    thicknessMm: partial?.thicknessMm && Number.isFinite(partial.thicknessMm) ? partial.thicknessMm : null,
    customer: partial?.customer?.trim() || null,
    targetMode: partial?.targetMode === "aggressive" ? "aggressive" : "conservative",
  };
  const co = filter.company === "BOTH" ? null : filter.company;
  const sp = filter.salesperson ? first(filter.salesperson) : null;
  const cust = filter.customer ? likeOf(filter.customer) : null;

  const warnings = new Set<string>();
  // one part failing must not take the page down, but it must be said
  async function read<T>(what: string, sql: string, params: unknown[] = []): Promise<T[]> {
    try {
      return await q<T>(sql, params);
    } catch (e) {
      console.warn(`[forecast] ${what}: ${e instanceof Error ? e.message : "failed"}`);
      warnings.add(what);
      return [];
    }
  }

  // ---------------------------------------------------------------- stock by grade x thickness (every line, not only the largest)
  const gradeLike = filter.grade ? likeOf(filter.grade) : null;
  type StockRow = { grade: string; thk: number; kg: number; plates: number; value: number | null; valued_kg: number; age6_12: number; age_1y: number; value_old: number | null };
  const stockRows = await read<StockRow>("stock", `
    with s as (
      select coalesce(g.code, l.grade_raw, 'UNASSIGNED') grade, round(coalesce(l.thickness_mm, 0)::numeric, 1) thk, l.balance_kg kg, ($1::date - l.receipt_date) age, r.rate
        from public.v_lots_current l
        left join public.grades g on g.id = l.grade_id
        left join lateral (
          select case when x.raw->>'rate_per_kg' ~ '^[0-9]+(\\.[0-9]+)?$' then case when (x.raw->>'rate_per_kg')::numeric between 20 and 1000 then (x.raw->>'rate_per_kg')::numeric end end rate
            from public.legacy_refs x where x.record_id = l.id and x.table_name = 'lots' limit 1) r on true
       where l.current_status = 'available' and l.balance_kg > 0.5
         and ($2::text is null or coalesce(g.code, l.grade_raw, '') ilike $2)
         and ($3::numeric is null or abs(coalesce(l.thickness_mm, 0) - $3::numeric) <= 0.5)
    ), avg_rate as (
      select grade, sum(rate * kg) filter (where rate is not null) / nullif(sum(kg) filter (where rate is not null), 0) rate from s group by grade
    )
    select s.grade, s.thk::float8 thk, round(sum(s.kg)::numeric, 1)::float8 kg, count(*)::int plates,
           round(sum(s.kg * coalesce(s.rate, a.rate))::numeric)::float8 value,
           round(coalesce(sum(s.kg) filter (where coalesce(s.rate, a.rate) is not null), 0)::numeric, 1)::float8 valued_kg,
           round(coalesce(sum(s.kg) filter (where s.age > 180 and s.age <= 365), 0)::numeric, 1)::float8 age6_12,
           round(coalesce(sum(s.kg) filter (where s.age > 365), 0)::numeric, 1)::float8 age_1y,
           round(sum(s.kg * coalesce(s.rate, a.rate)) filter (where s.age > 180)::numeric)::float8 value_old
      from s join avg_rate a on a.grade = s.grade
     group by s.grade, s.thk`, [today, gradeLike, filter.thicknessMm]);

  const velocity = await read<{ grade: string; thk: number; s90: number; s180: number; s365: number }>("weight sold", `
    select coalesce(g.code, l.grade_raw, 'UNASSIGNED') grade, round(coalesce(l.thickness_mm, 0)::numeric, 1)::float8 thk,
           round(coalesce(-sum(m.weight_kg) filter (where m.movement_date >= $1::date - 90), 0)::numeric, 1)::float8 s90,
           round(coalesce(-sum(m.weight_kg) filter (where m.movement_date >= $1::date - 180), 0)::numeric, 1)::float8 s180,
           round(-sum(m.weight_kg)::numeric, 1)::float8 s365
      from public.stock_movements m
      join public.lots l on l.id = m.lot_id
      left join public.grades g on g.id = l.grade_id
     where m.movement_type::text = 'sale' and m.movement_date >= $1::date - 365 and m.movement_date <= $1::date
       and ($2::text is null or coalesce(g.code, l.grade_raw, '') ilike $2)
       and ($3::numeric is null or abs(coalesce(l.thickness_mm, 0) - $3::numeric) <= 0.5)
     group by 1, 2`, [today, gradeLike, filter.thicknessMm]);

  const millRows = await read<{ grade: string; size_mm: number | null; kg: number }>("mill orders", `
    select coalesce(grade_raw, '') grade, size_mm::float8 size_mm, sum(pending_kg)::float8 kg from public.mill_po_lines where pending_kg > 0 group by 1, 2`);
  const rules = await read<{ grade_code: string; lead_time_days: number; safety_stock_days: number }>("lead times",
    `select grade_code, lead_time_days, safety_stock_days from public.stock_forecast_rules`);
  const ruleOf = new Map(rules.map((r) => [r.grade_code.toUpperCase(), r]));

  const key = (grade: string, thk: number) => `${grade}|${thk}`;
  const velOf = new Map(velocity.map((v) => [key(v.grade, v.thk), v]));
  const byKey = new Map<string, StockRow>(stockRows.map((r) => [key(r.grade, r.thk), r]));
  // a size that sold in the last six months and has nothing left must show too: that is the reddest line of all
  for (const v of velocity) {
    if (v.s180 > 0 && !byKey.has(key(v.grade, v.thk))) byKey.set(key(v.grade, v.thk), { grade: v.grade, thk: v.thk, kg: 0, plates: 0, value: 0, valued_kg: 0, age6_12: 0, age_1y: 0, value_old: 0 });
  }

  // each pending mill line goes to one stock line of the same grade and thickness
  const incoming = new Map<string, number>();
  let unmatchedMillKg = 0;
  for (const m of millRows) {
    const mk = millGradeKey(m.grade);
    const hit = mk && m.size_mm != null ? [...byKey.values()].find((r) => millGradeKey(r.grade) === mk && Math.abs(r.thk - n(m.size_mm)) <= 0.5) : undefined;
    if (hit) incoming.set(key(hit.grade, hit.thk), (incoming.get(key(hit.grade, hit.thk)) ?? 0) + n(m.kg));
    else unmatchedMillKg += n(m.kg);
  }

  const stockCells: StockCell[] = [...byKey.entries()].map(([k, r]) => {
    const v = velOf.get(k);
    const avg = v ? Math.max(v.s90 / 3, v.s365 / 12) : 0;
    const incomingMillKg = Math.round(incoming.get(k) ?? 0);
    const projectedKg = Math.round(r.kg + incomingMillKg);
    const months = avg > 0 ? Number((projectedKg / avg).toFixed(2)) : null;
    const days = months == null ? null : Math.round(months * 30);
    const rule = ruleOf.get(r.grade.toUpperCase());
    const lead = rule?.lead_time_days ?? 35, safety = rule?.safety_stock_days ?? 15;
    const zone: StockZone = months == null ? "idle" : classifyZone(months);
    const poAction: StockCell["poAction"] =
      zone === "idle" || zone === "excess" ? "PUSH_SALES"
      : zone === "red" || (days ?? 0) <= lead ? "ORDER_NOW"
      : (days ?? 0) <= lead + safety ? "ORDER_SOON"
      : "OK";
    const value = r.valued_kg > 0 || r.kg === 0 ? round(r.value) : null;
    return {
      grade: r.grade, thicknessMm: r.thk, stockKg: r.kg, plates: r.plates, incomingMillKg, projectedKg,
      avgMonthlySoldKg: Math.round(avg), monthsOfCover: months, daysOfStock: days, leadTimeDays: lead, safetyStockDays: safety, zone,
      stockValueInr: value, monthlyInterestInr: value == null ? null : Math.round(value * INTEREST), valuedKg: r.valued_kg,
      age6to12mKg: r.age6_12, ageOver1yKg: r.age_1y, poAction,
      recommendedOrderKg: poAction === "ORDER_NOW" || poAction === "ORDER_SOON" ? Math.max(0, Math.round(avg * 3 - projectedKg)) : 0,
    };
  });
  const ZONE_ORDER: Record<StockZone, number> = { red: 0, yellow: 1, excess: 2, idle: 3, green: 4 };
  stockCells.sort((a, b) => ZONE_ORDER[a.zone] - ZONE_ORDER[b.zone] || b.stockKg - a.stockKg || b.avgMonthlySoldKg - a.avgMonthlySoldKg);

  const totalKg = stockCells.reduce((s, c) => s + c.stockKg, 0);
  const totalValue = stockCells.reduce((s, c) => s + (c.stockValueInr ?? 0), 0);
  const count = (z: StockZone) => stockCells.filter((c) => c.zone === z).length;
  const stockSummary = {
    totalKg: Math.round(totalKg),
    totalValueInr: Math.round(totalValue),
    valuedPct: totalKg > 0 ? Math.round((stockCells.reduce((s, c) => s + c.valuedKg, 0) / totalKg) * 100) : 0,
    monthlyInterestInr: Math.round(totalValue * INTEREST),
    redCount: count("red"), yellowCount: count("yellow"), greenCount: count("green"), excessCount: count("excess"), idleCount: count("idle"),
    deadStock6mKg: Math.round(stockCells.reduce((s, c) => s + c.age6to12mKg, 0)),
    deadStock1yKg: Math.round(stockCells.reduce((s, c) => s + c.ageOver1yKg, 0)),
    deadStockInterestMonthlyInr: Math.round(stockRows.reduce((s, r) => s + n(r.value_old), 0) * INTEREST),
    unmatchedMillKg: Math.round(unmatchedMillKg),
  } as ForecastingSnapshot["stockSummary"];
  // purchase rates are readable by the owner and administrators only: without them there is no value to show, not a value of zero
  if (stockSummary.valuedPct === 0 && stockSummary.totalKg > 0) {
    stockSummary.totalValueInr = null;
    stockSummary.monthlyInterestInr = null;
    stockSummary.deadStockInterestMonthlyInr = null;
  }

  // ---------------------------------------------------------------- Parameter 1: sales, gross profit and weight by quarter
  async function quarterFigures(b: Quarter) {
    const [s] = await read<{ amt: number; cnt: number }>("sales history", `
      select coalesce(sum(amount), 0)::float8 amt, count(*)::int cnt from public.v_sales_invoices
       where invoice_date between $1::date and $2::date and ($3::text is null or entity = $3)
         and ($4::text is null or ${FIRST_NAME("salesperson")} = $4) and ($5::text is null or client ilike $5)`, [b.from, b.to, co, sp, cust]);
    // gross profit (Decision #5): basic sales less basic purchases, from the item lines of the Tally vouchers (they carry no GST)
    const [g] = await read<{ sales: number | null; pur: number | null }>("gross profit", `
      select sum(i.amount) filter (where v.voucher_type = 'Sales')::float8 sales, sum(i.amount) filter (where v.voucher_type = 'Purchase')::float8 pur
        from public.tally_vouchers v
        join public.tally_voucher_items i on i.voucher_id = v.id
        join public.tally_companies tc on tc.id = v.company_id
        left join public.entities en on en.id = tc.entity_id
       where not v.is_cancelled and v.deleted_at is null and v.voucher_type in ('Sales', 'Purchase')
         and v.voucher_date between $1::date and $2::date and ($3::text is null or en.code = $3)`, [b.from, b.to, co]);
    const [w] = await read<{ kg: number }>("weight sold", `
      select coalesce(-sum(weight_kg), 0)::float8 kg from public.stock_movements where movement_type::text = 'sale' and movement_date between $1::date and $2::date`, [b.from, b.to]);
    return {
      sales: n(s?.cnt) > 0 ? round(s?.amt) : null,
      gp: g?.sales != null && g?.pur != null && !sp && !cust ? round(n(g.sales) - n(g.pur)) : null,
      tonnes: n(w?.kg) > 0 ? Number((n(w?.kg) / 1000).toFixed(1)) : null,
    };
  }
  const lastQ = await quarterFigures(last);
  const sameQuarter = [];
  for (const offset of [0, 1, 2, 3, 4]) {
    const b = fyQuarterBounds(qb.fyStartYear - offset, qb.quarter);
    const f = b.from <= today ? await quarterFigures(b) : { sales: null, gp: null, tonnes: null };
    sameQuarter.push({ fyLabel: b.label, salesInr: f.sales, gpInr: f.gp, tonnage: f.tonnes });
  }

  // ---------------------------------------------------------------- Parameter 2: forecast = open orders + what repeat customers usually buy
  const openLines = await read<{ company: string | null; person: string; value: number | null; lines: number; unpriced: number }>("open orders", `
    select l.company, ${FIRST_NAME("l.salesperson")} person,
           sum(l.qty * l.rate) filter (where l.qty > 0 and l.rate > 0)::float8 value, count(*)::int lines,
           count(*) filter (where not coalesce(l.qty > 0 and l.rate > 0, false))::int unpriced
      from public.v_order_lines l
     where l.done is not true and exists (select 1 from public.v_orders o where o.order_no = l.order_no and o.status = 'Open')
       and ($1::text is null or l.company = $1) and ($2::text is null or ${FIRST_NAME("l.salesperson")} = $2) and ($3::text is null or l.client ilike $3)
     group by 1, 2`, [co, sp, cust]);
  // repeat customers: bought in two or more of the last four completed quarters. Their quarterly average is what they are likely to buy again.
  const repeatTo = current.from, repeatFrom = fyQuarterBounds(current.fyStartYear - 1, current.quarter).from;
  const repeat = await read<{ entity: string; person: string; value: number; customers: number }>("repeat customers", `
    with inv as (
      select entity, client, ${FIRST_NAME("salesperson")} person, amount, date_trunc('quarter', invoice_date) qtr from public.v_sales_invoices
       where invoice_date >= $1::date and invoice_date < $2::date and ($3::text is null or entity = $3)
         and ($4::text is null or ${FIRST_NAME("salesperson")} = $4) and ($5::text is null or client ilike $5)
    ), rep as (select entity, client from inv group by 1, 2 having count(distinct qtr) >= 2)
    select i.entity, i.person, (sum(i.amount) / ${GST} / 4)::float8 value, count(distinct i.client)::int customers
      from inv i join rep r on r.entity = i.entity and r.client = i.client group by 1, 2`, [repeatFrom, repeatTo, co, sp, cust]);
  const [outcomes] = await read<{ won: number; total: number }>("quotation outcomes",
    `select count(*) filter (where outcome::text = 'won')::int won, count(*) filter (where outcome::text in ('won', 'lost'))::int total from public.quotation_outcomes`);
  const [openQuotes] = await read<{ cnt: number; valued: number; value: number }>("quotations", `
    select count(*)::int cnt, count(*) filter (where order_value > 0)::int valued, coalesce(sum(order_value), 0)::float8 value
      from public.v_quotations where lower(coalesce(status, '')) in ('quoted', 'open', 'pending', 'sent', '')`);
  // the "likely" layer needs both a value on the open quotations and a win rate from recorded outcomes; without either it stays blank
  const winRate = n(outcomes?.total) >= 20 ? n(outcomes?.won) / n(outcomes?.total) : null;
  const likelyInr = winRate != null && n(openQuotes?.valued) > 0 ? Math.round(n(openQuotes?.value) * winRate) : null;
  const likelyWhy = likelyInr != null
    ? `Value of ${openQuotes?.valued} open quotations × ${Math.round((winRate ?? 0) * 100)}% recorded win rate`
    : `Not available: ${n(openQuotes?.valued) === 0 ? `none of the ${n(openQuotes?.cnt)} open quotations has a value` : "no value on the open quotations"}${winRate == null ? `, and fewer than 20 quotation outcomes are recorded (${n(outcomes?.total)})` : ""}`;

  const confirmedInr = round(openLines.reduce((s, r) => s + n(r.value), 0));
  const repeatInr = round(repeat.reduce((s, r) => s + n(r.value), 0));
  const totalForecastInr = confirmedInr + (likelyInr ?? 0) + repeatInr;

  const dbTargets = await read<{ company: string; salesperson: string; conservative_inr: number; aggressive_inr: number; new_customers_target: number; debtor_days_target: number }>("sales targets", `
    select company, salesperson, conservative_inr::float8, aggressive_inr::float8, new_customers_target, debtor_days_target from public.sales_targets where fy_quarter = $1`, [filter.fyQuarter]);
  const persons = KEY_PERSONS.filter((k) => (!co || k.company === co) && (!sp || k.person.toLowerCase() === sp));
  const targets: SalesTargetRow[] = persons.map((kp) => {
    const row = dbTargets.find((t) => t.company === kp.company && t.salesperson.toLowerCase() === kp.person.toLowerCase());
    const mine = (company: string | null, person: string) => company === kp.company && person === kp.person.toLowerCase();
    const confirmed = round(openLines.filter((r) => mine(r.company, r.person)).reduce((s, r) => s + n(r.value), 0));
    const rep = round(repeat.filter((r) => mine(r.entity, r.person)).reduce((s, r) => s + n(r.value), 0));
    const cons = n(row?.conservative_inr), aggr = n(row?.aggressive_inr);
    const active = filter.targetMode === "aggressive" ? aggr : cons;
    return {
      fyQuarter: filter.fyQuarter, company: kp.company, salesperson: kp.person, conservativeInr: cons, aggressiveInr: aggr,
      newCustomersTarget: row?.new_customers_target ?? 0, debtorDaysTarget: row?.debtor_days_target ?? 0,
      confirmedInr: confirmed, expectedRepeatInr: rep, forecastInr: confirmed + rep,
      attainmentPct: active > 0 ? Math.round(((confirmed + rep) / active) * 100) : null,
    };
  });
  const targetSum = targets.reduce((s, t) => s + (filter.targetMode === "aggressive" ? t.aggressiveInr : t.conservativeInr), 0);
  const targetInr = targetSum > 0 ? targetSum : null;

  // ---------------------------------------------------------------- Parameters 4 & 5: customers
  const invWhere = `($2::text is null or entity = $2) and ($3::text is null or ${FIRST_NAME("salesperson")} = $3) and ($4::text is null or client ilike $4)`;
  const topRows = await read<{ client: string; sales: number; invoices: number; last: string | null }>("top customers", `
    select client, round(sum(amount))::float8 sales, count(*)::int invoices, max(invoice_date)::text "last" from public.v_sales_invoices
     where client is not null and invoice_date >= $1::date - 365 and ${invWhere} group by client order by 2 desc limit 20`, [today, co, sp, cust]);
  const owed = await read<{ party: string; owed: number; od: number }>("money owed", `
    select party, round(sum(pending))::float8 owed, greatest(max($1::date - coalesce(due_date, invoice_date)), 0)::int od
      from public.v_receivables where pending > 0 and ($2::text is null or entity = $2) group by party`, [today, co]);
  const owedOf = new Map(owed.map((r) => [r.party?.toUpperCase(), r]));
  const topCustomers = topRows.map((c) => {
    const o = owedOf.get(c.client.toUpperCase());
    return { customer: c.client, salesInr: c.sales, invoices: c.invoices, lastInvoice: c.last, owedInr: o?.owed ?? 0, overdueDays: o ? o.od : null };
  });
  const rising = await read<{ client_name: string; recent: number; earlier: number }>("rising enquiries", `
    select client_name, count(*) filter (where quoted_at >= $1::date - 90)::int recent, count(*) filter (where quoted_at < $1::date - 90)::int earlier
      from public.v_quotations where client_name is not null and quoted_at >= $1::date - 180 and ($2::text is null or client_name ilike $2)
     group by client_name having count(*) filter (where quoted_at >= $1::date - 90) >= 3
       and count(*) filter (where quoted_at >= $1::date - 90) > count(*) filter (where quoted_at < $1::date - 90)
     order by 2 desc limit 20`, [today, cust]);
  const topNames = new Set(topCustomers.slice(0, 10).map((t) => t.customer.toUpperCase()));
  const futureTopCustomers = rising.filter((r) => !topNames.has(r.client_name.toUpperCase())).slice(0, 5)
    .map((r) => ({ customer: r.client_name, recentQuotes: r.recent, earlierQuotes: r.earlier }));

  // ---------------------------------------------------------------- Parameter 6: Dream 11 (4 grow, 4 win back, 3 crack), each by a stated rule
  const grow = await read<{ client: string; person: string | null; recent: number; invoices: number }>("accounts to grow", `
    select client, mode() within group (order by salesperson) person, round(sum(amount) filter (where invoice_date >= $1::date - 90))::float8 recent, count(*)::int invoices
      from public.v_sales_invoices where client is not null and invoice_date >= $1::date - 365 and ${invWhere}
     group by client having count(*) >= 2 and sum(amount) filter (where invoice_date >= $1::date - 90) > 0 order by 3 desc limit 4`, [today, co, sp, cust]);
  const winBack = await read<{ client: string; person: string | null; sales: number; last: string }>("accounts to win back", `
    select client, mode() within group (order by salesperson) person, round(sum(amount))::float8 sales, max(invoice_date)::text "last"
      from public.v_sales_invoices where client is not null and invoice_date >= $1::date - 540 and ${invWhere}
     group by client having max(invoice_date) < $1::date - 120 order by 3 desc limit 4`, [today, co, sp, cust]);
  const crack = sp ? [] : await read<{ client_name: string; quotes: number }>("accounts to crack", `
    with sold as materialized (select distinct app.norm_text(client) k from public.v_sales_invoices where client is not null)
    select q.client_name, count(*)::int quotes from public.v_quotations q
     where q.client_name is not null and q.quoted_at >= $1::date - 180 and ($2::text is null or q.client_name ilike $2)
       and not exists (select 1 from sold s where s.k = app.norm_text(q.client_name))
     group by q.client_name order by 2 desc limit 3`, [today, cust]);
  const lakh = (v: number) => `₹${(v / 1e5).toFixed(1)} L`;
  const dream11: Dream11Account[] = [
    ...grow.map((r) => ({ customer: r.client, slot: "Grow" as const, salesperson: r.person, note: `${lakh(r.recent)} in the last 90 days, ${r.invoices} invoices in a year` })),
    ...winBack.map((r) => ({ customer: r.client, slot: "Win back" as const, salesperson: r.person, note: `${lakh(r.sales)} before; nothing since ${r.last}` })),
    ...crack.map((r) => ({ customer: r.client_name, slot: "Crack" as const, salesperson: null, note: `${r.quotes} quotations in 6 months, no sales invoice under this name` })),
  ];

  // ---------------------------------------------------------------- Parameter 7: enquiry, quotation, order (counts of the same 90 days)
  const [fun] = await read<{ leads: number; quotes: number; orders: number; won: number }>("enquiry funnel", `
    select (select count(*) from public.v_leads where received_at >= $1::date - 90)::int leads,
           (select count(*) from public.v_quotations where quoted_at >= $1::date - 90)::int quotes,
           (select count(*) from public.v_orders where order_date >= $1::date - 90 and ($2::text is null or company = $2))::int orders,
           (select count(*) from public.v_quotations where quoted_at >= $1::date - 90 and (source_tab = 'Won' or lower(coalesce(status, '')) = 'order received'))::int won`, [today, co]);
  const funnel = { days: 90, leads: n(fun?.leads), quotations: n(fun?.quotes), orders: n(fun?.orders), quotesMarkedWon: n(fun?.won) };

  // ---------------------------------------------------------------- Parameter 8: receivables (payment sheets)
  const recWhere = `pending > 0 and ($2::text is null or entity = $2) and ($3::text is null or ${FIRST_NAME("salesperson")} = $3) and ($4::text is null or party ilike $4)`;
  const recRows = await read<{ b: number; amt: number; cnt: number }>("money owed", `
    select case when $1::date - coalesce(due_date, invoice_date) <= 0 then 0 when $1::date - coalesce(due_date, invoice_date) <= 30 then 1
                when $1::date - coalesce(due_date, invoice_date) <= 60 then 2 else 3 end b, round(sum(pending))::float8 amt, count(*)::int cnt
      from public.v_receivables where ${recWhere} group by 1`, [today, co, sp, cust]);
  const buckets = ["Not yet due", "1–30 days overdue", "31–60 days overdue", "Over 60 days overdue"].map((label, i) => {
    const r = recRows.find((x) => x.b === i);
    return { label, amountInr: n(r?.amt), count: n(r?.cnt) };
  });
  const [age] = await read<{ days: number | null }>("age of unpaid bills", `
    select round(sum(pending * ($1::date - invoice_date)) / nullif(sum(pending) filter (where invoice_date is not null), 0))::int days
      from public.v_receivables where ${recWhere}`, [today, co, sp, cust]);
  const slowing = await read<{ party: string; owed: number; od: number }>("slow payers", `
    select party, round(sum(pending))::float8 owed, max($1::date - coalesce(due_date, invoice_date))::int od from public.v_receivables
     where ${recWhere} and $1::date - coalesce(due_date, invoice_date) > 30 group by party order by 2 desc limit 8`, [today, co, sp, cust]);
  const totalOwedInr = buckets.reduce((s, b) => s + b.amountInr, 0);
  const overdueInr = buckets.slice(1).reduce((s, b) => s + b.amountInr, 0);
  const targetDays = targets.find((t) => t.debtorDaysTarget > 0)?.debtorDaysTarget ?? null;

  // ---------------------------------------------------------------- Parameter 9: what sold most, and who sold most
  const byGrade = await read<{ name: string; kg: number }>("sales by grade", `
    select coalesce(g.code, l.grade_raw, 'UNASSIGNED') name, -sum(m.weight_kg)::float8 kg from public.stock_movements m
      join public.lots l on l.id = m.lot_id left join public.grades g on g.id = l.grade_id
     where m.movement_type::text = 'sale' and m.movement_date >= $1::date - 365 and m.movement_date <= $1::date group by 1 order by 2 desc limit 8`, [today]);
  const bySp = await read<{ name: string; sales: number; invoices: number }>("sales by person", `
    select initcap(${FIRST_NAME("salesperson")}) name, round(sum(amount))::float8 sales, count(*)::int invoices from public.v_sales_invoices
     where invoice_date >= $1::date - 365 and ($2::text is null or entity = $2) and btrim(coalesce(salesperson, '')) <> '' group by 1 order by 2 desc limit 9`, [today, co]);

  // ---------------------------------------------------------------- Parameter 11: suppliers
  const supplierRows = await read<{ vendor: string; bills: number; spend: number }>("suppliers", `
    select vendor, count(*)::int bills, round(sum(amount))::float8 spend from public.v_purchase_invoices
     where vendor is not null and invoice_date >= $1::date - 365 and ($2::text is null or entity = $2) group by vendor order by 3 desc limit 10`, [today, co]);
  const suppliers = supplierRows.map((r) => ({ vendor: r.vendor, bills: r.bills, spendInr: r.spend }));

  // ---------------------------------------------------------------- Parameter 12: delivery dates
  const deliv = await read<{ person: string; open: number; late: number }>("open orders", `
    select coalesce(nullif(initcap(${FIRST_NAME("salesperson")}), ''), 'Not named') person, count(*)::int "open", count(*) filter (where etd < $1::date)::int late
      from public.v_orders where status = 'Open' and ($2::text is null or company = $2) and ($3::text is null or ${FIRST_NAME("salesperson")} = $3)
     group by 1 order by 2 desc`, [today, co, sp]);
  const openOrders = deliv.reduce((s, r) => s + r.open, 0), pastDeliveryDate = deliv.reduce((s, r) => s + r.late, 0);
  const withinDatePct = openOrders > 0 ? Math.round(((openOrders - pastDeliveryDate) / openOrders) * 100) : null;

  // ---------------------------------------------------------------- scorecards: facts only, no invented scores
  const teamMembers: ScorecardItem[] = targets.map((t) => {
    const d = deliv.find((x) => x.person.toLowerCase() === t.salesperson.toLowerCase());
    const late = d?.late ?? 0;
    return {
      name: t.salesperson, sub: t.company, status: late > 5 ? "red" : late > 0 ? "yellow" : "green",
      metrics: [
        { label: "Open / late orders", value: `${d?.open ?? 0} / ${late}` },
        { label: "Forecast", value: lakh(t.forecastInr) },
        { label: "Of target", value: t.attainmentPct == null ? "No target" : `${t.attainmentPct}%` },
      ],
    };
  });
  const salesPartners: ScorecardItem[] = suppliers.slice(0, 6).map((s) => ({
    name: s.vendor, sub: "Supplier, last 12 months", status: "neutral",
    metrics: [{ label: "Bills", value: String(s.bills) }, { label: "Spend", value: lakh(s.spendInr) }],
  }));
  const operations: ScorecardItem[] = [
    {
      name: "Dispatch & delivery", sub: "Open orders", status: pastDeliveryDate === 0 ? "green" : (withinDatePct ?? 0) >= 65 ? "yellow" : "red",
      metrics: [{ label: "Open", value: String(openOrders) }, { label: "Past date", value: String(pastDeliveryDate) }, { label: "Within date", value: withinDatePct == null ? "-" : `${withinDatePct}%` }],
    },
    {
      name: "Stock health", sub: `${stockCells.length} grade × size lines`, status: stockSummary.redCount === 0 ? "green" : "yellow",
      metrics: [
        { label: "Red / yellow / green", value: `${stockSummary.redCount} / ${stockSummary.yellowCount} / ${stockSummary.greenCount}` },
        { label: "Over 6 months' cover", value: String(stockSummary.excessCount) },
        { label: "No sale in a year", value: String(stockSummary.idleCount) },
      ],
    },
  ];

  // ---------------------------------------------------------------- alerts (shown on screen; nothing is sent from here)
  const alertRows = await read<{ code: string; title: string; category: string; condition_summary: string; threshold_value: number | null; threshold_unit: string | null; cooldown_hours: number; channels: string[]; prompt_template: string; enabled: boolean }>("alert rules",
    `select code, title, category, condition_summary, threshold_value::float8, threshold_unit, cooldown_hours, channels, prompt_template, enabled from public.alert_trigger_rules order by code`);
  const alertRules: AlertRuleRow[] = alertRows.map((r) => ({
    code: r.code, title: r.title, category: r.category, conditionSummary: r.condition_summary, thresholdValue: r.threshold_value, thresholdUnit: r.threshold_unit,
    cooldownHours: r.cooldown_hours, channels: r.channels, promptTemplate: r.prompt_template, enabled: r.enabled,
  }));
  const ruleBy = new Map(alertRules.map((r) => [r.code, r]));
  const on = (code: string) => ruleBy.get(code)?.enabled !== false;
  const activeAlerts: ActiveAlert[] = [];
  if (on("RED_STOCK_REORDER")) {
    for (const c of stockCells.filter((x) => x.zone === "red").sort((a, b) => b.avgMonthlySoldKg - a.avgMonthlySoldKg).slice(0, 3)) {
      const tpl = ruleBy.get("RED_STOCK_REORDER")?.promptTemplate ?? "";
      activeAlerts.push({
        code: "RED_STOCK_REORDER", severity: "red", title: `${c.stockKg === 0 ? "Out of stock" : "Low stock"}: ${c.grade} ${c.thicknessMm}mm`,
        detail: `${c.monthsOfCover} months' cover (${c.stockKg.toLocaleString("en-IN")} kg in stock, ${c.incomingMillKg.toLocaleString("en-IN")} kg due from the mill). Lead time ${c.leadTimeDays} days.`,
        action: `Order about ${c.recommendedOrderKg.toLocaleString("en-IN")} kg`,
        promptPreview: renderTemplate(tpl, { grade: c.grade, thickness_mm: c.thicknessMm, months_of_cover: c.monthsOfCover ?? 0, stock_kg: c.stockKg, lead_time_days: c.leadTimeDays, recommended_kg: c.recommendedOrderKg, days_of_stock: c.daysOfStock ?? 0 }),
      });
    }
  }
  if (pastDeliveryDate > 0 && on("ORDER_PAST_DELIVERY")) {
    activeAlerts.push({ code: "ORDER_PAST_DELIVERY", severity: "red", title: `${pastDeliveryDate} open orders are past their delivery date`, detail: `${openOrders} orders are open in all.`, action: "Follow up", promptPreview: "" });
  }
  if (stockSummary.deadStock6mKg + stockSummary.deadStock1yKg > 0 && on("EXCESS_DEAD_STOCK")) {
    activeAlerts.push({
      code: "EXCESS_DEAD_STOCK", severity: "yellow", title: `${(stockSummary.deadStock6mKg + stockSummary.deadStock1yKg).toLocaleString("en-IN")} kg has been in stock over 6 months`,
      detail: stockSummary.deadStockInterestMonthlyInr == null ? "Interest at 1.5% a month is building up on it." : `Interest on it at 1.5% a month: about ${lakh(stockSummary.deadStockInterestMonthlyInr)}.`, action: "Push sales", promptPreview: "",
    });
  }
  if (overdueInr > 0 && on("DEBTOR_SLOWING_PAYER")) {
    activeAlerts.push({
      code: "DEBTOR_SLOWING_PAYER", severity: "yellow", title: `₹${(overdueInr / 1e7).toFixed(2)} Cr is overdue from customers`,
      detail: `${buckets[3].count} bills are more than 60 days overdue.`, action: "Send reminders (Invoices and payments)", promptPreview: "",
    });
  }

  // ---------------------------------------------------------------- what the forecasts still need
  const [data] = await read<{ tally_from: string | null; tally_n: number; boxes: number; aliasless: number }>("data checks", `
    select (select min(voucher_date)::text from public.tally_vouchers where deleted_at is null) tally_from,
           (select count(*) from public.tally_vouchers where deleted_at is null)::int tally_n,
           (select count(distinct mailbox_id) from public.mail_threads)::int boxes, 0 aliasless`);
  const readiness: ReadinessItem[] = [
    { id: 1, item: "Record each quotation as won or lost", why: "The 'likely' sales layer and win rates need it", owner: "Sales team", status: n(outcomes?.total) >= 20 ? "ready" : "pending", detail: `${n(outcomes?.total)} outcomes recorded` },
    { id: 2, item: "Put a value on quotations", why: "The 'likely' sales layer adds up open quotation values", owner: "Sales team", status: n(openQuotes?.valued) > 0 ? "partial" : "pending", detail: `${n(openQuotes?.valued)} of ${n(openQuotes?.cnt)} open quotations have a value` },
    { id: 3, item: "Older and both-company Tally data", why: "Five-year comparison and gross profit for both companies", owner: "ScalePods + CA", status: "partial", detail: data?.tally_from ? `${n(data.tally_n)} vouchers, from ${data.tally_from}` : "No Tally data" },
    { id: 4, item: "Sales targets per person", why: "Forecast against target", owner: "HJ", status: targetInr ? "ready" : "pending", detail: targetInr ? `${lakh(targetInr)} entered for ${filter.fyQuarter}` : `No targets entered for ${filter.fyQuarter}` },
    { id: 5, item: "Mill order grade names matched to stock grades", why: "Stock coming from the mill counts towards cover", owner: "ScalePods", status: unmatchedMillKg > 0 ? "partial" : "ready", detail: unmatchedMillKg > 0 ? `${stockSummary.unmatchedMillKg.toLocaleString("en-IN")} kg of pending mill orders not matched to a stock size` : "All pending mill lines matched" },
    { id: 6, item: "Pipes and fittings item list", why: "Stock cover is for plates only until it exists", owner: "Both", status: "pending", detail: "Not received" },
  ];

  return {
    filter,
    quarterBounds: { label: qb.label, from: qb.from, to: qb.to },
    quarters: availableFyQuarters(today),
    persons: ALL_SALESPERSONS,
    warnings: [...warnings],
    pastSales: { label: last.label, salesInr: lastQ.sales ?? 0, grossProfitInr: lastQ.gp, tonnage: lastQ.tonnes ?? 0, fiveYearSameQuarter: sameQuarter },
    nextQuarterForecast: {
      confirmedInr, openLines: openLines.reduce((s, r) => s + r.lines, 0), unpricedLines: openLines.reduce((s, r) => s + r.unpriced, 0),
      likelyInr, likelyWhy, expectedRepeatInr: repeatInr, repeatCustomers: repeat.reduce((s, r) => s + r.customers, 0),
      totalForecastInr, targetInr, gapInr: targetInr == null ? null : totalForecastInr - targetInr,
    },
    stockSummary,
    stockCells,
    topCustomers,
    futureTopCustomers,
    dream11,
    funnel,
    receivables: { totalOwedInr, overdueInr, avgAgeDays: age?.days ?? null, targetDebtorDays: targetDays, buckets, slowingPayers: slowing.map((r) => ({ customer: r.party, owedInr: r.owed, overdueDays: r.od })) },
    leaderboard: { byGrade: byGrade.map((g) => ({ name: g.name, tonnes: Number((g.kg / 1000).toFixed(1)) })), bySalesperson: bySp.map((r) => ({ name: r.name, salesInr: r.sales, invoices: r.invoices })) },
    suppliers,
    deliveryHealth: { openOrders, pastDeliveryDate, withinDatePct, byPerson: deliv.map((r) => ({ salesperson: r.person, open: r.open, late: r.late })) },
    targets,
    scorecards: { teamMembers, salesPartners, operations },
    alertRules,
    activeAlerts,
    readiness,
  };
}
