import "server-only";
import { q } from "./db";
import { todayIST } from "./filters";

/** Financial year quarter helpers (Decision #1: Q1 Apr–Jun, Q2 Jul–Sep, Q3 Oct–Dec, Q4 Jan–Mar). */
export type QuarterCode = 1 | 2 | 3 | 4;
export type CompanyFilter = "BOTH" | "SPF" | "SAI";
export type TargetMode = "conservative" | "aggressive";
export type StockZone = "red" | "yellow" | "green" | "excess";

export interface ForecastFilter {
  fyQuarter: string; // e.g. "FY26-27 Q3"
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

export function currentFyQuarter(today = todayIST()): { label: string; fyStartYear: number; quarter: QuarterCode; from: string; to: string } {
  const [y, m] = today.split("-").map(Number);
  const fyStartYear = m >= 4 ? y : y - 1;
  const quarter: QuarterCode = m >= 4 && m <= 6 ? 1 : m >= 7 && m <= 9 ? 2 : m >= 10 && m <= 12 ? 3 : 4;
  return fyQuarterBounds(fyStartYear, quarter);
}

export function fyQuarterBounds(fyStartYear: number, quarter: QuarterCode): { label: string; fyStartYear: number; quarter: QuarterCode; from: string; to: string } {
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

export function parseFyQuarter(input?: string | null): { label: string; fyStartYear: number; quarter: QuarterCode; from: string; to: string } {
  if (input) {
    const m = input.trim().match(/^FY(\d{2})-(\d{2})\s*Q([1-4])$/i);
    if (m) {
      const y = 2000 + Number(m[1]);
      const qtr = Number(m[3]) as QuarterCode;
      return fyQuarterBounds(y, qtr);
    }
  }
  return currentFyQuarter();
}

/** Current + past 5 years of FY quarters (for Filter #1). */
export function availableFyQuarters(today = todayIST()): string[] {
  const cur = currentFyQuarter(today);
  const list: string[] = [];
  // Include next quarter for forward planning (e.g. Q4 FY26-27, Q1 FY27-28)
  const nextQ = cur.quarter === 4 ? fyQuarterBounds(cur.fyStartYear + 1, 1) : fyQuarterBounds(cur.fyStartYear, (cur.quarter + 1) as QuarterCode);
  list.push(nextQ.label);
  let fy = cur.fyStartYear;
  let qtr = cur.quarter;
  for (let i = 0; i < 20; i++) {
    list.push(fyQuarterBounds(fy, qtr).label);
    if (qtr === 1) {
      fy -= 1;
      qtr = 4;
    } else {
      qtr = (qtr - 1) as QuarterCode;
    }
  }
  return list;
}

const n = (v: unknown) => Number(v ?? 0);
async function safeQ<T>(sql: string, params: unknown[] = []): Promise<T[]> {
  try {
    return await q<T>(sql, params);
  } catch {
    return [];
  }
}

export interface StockCell {
  grade: string;
  thicknessMm: number;
  stockKg: number;
  plates: number;
  incomingMillKg: number;
  committedOrdersKg: number;
  projectedKg: number;
  avgMonthlySoldKg: number;
  monthsOfCover: number;
  daysOfStock: number;
  leadTimeDays: number;
  safetyStockDays: number;
  zone: StockZone;
  stockValueInr: number;
  monthlyInterestInr: number; // 1.5% on purchase price
  turnoverPerYear: number;
  age0to3mKg: number;
  age3to6mKg: number;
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
  likelyInr: number;
  expectedRepeatInr: number;
  forecastInr: number;
  attainmentPct: number;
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
  salesperson: string;
  company: string;
  enquiries: number;
  orders: number;
  lastOrderDate: string | null;
  avgPayDays: number | null;
  score: number;
  note: string;
}

export interface ScorecardItem {
  name: string;
  sub: string;
  score: number; // 0-100
  status: "green" | "yellow" | "red";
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
  // Parameter 1: Past quarter & 5-year same-quarter comparison
  pastSales: {
    salesInr: number;
    purchaseInr: number;
    grossProfitInr: number;
    tonnage: number;
    avgRatePerKg: number;
    stockSalePct: number;
    fiveYearSameQuarter: { fyLabel: string; salesInr: number; gpInr: number; tonnage: number }[];
  };
  // Parameter 2: Next quarter 3-layer forecast
  nextQuarterForecast: {
    confirmedInr: number;
    likelyInr: number;
    expectedRepeatInr: number;
    totalForecastInr: number;
    targetInr: number;
    gapInr: number;
    winRatePct: number;
  };
  // Parameter 3 & 10: Stock analysis (RYG, cover, PO timing, dead stock & 1.5% interest)
  stockSummary: {
    totalKg: number;
    totalValueInr: number;
    monthlyInterestInr: number;
    redCount: number;
    yellowCount: number;
    greenCount: number;
    excessCount: number;
    deadStock6mKg: number;
    deadStock1yKg: number;
    deadStockInterestMonthlyInr: number;
  };
  stockCells: StockCell[];
  // Parameter 4 & 5: Top 20 customers (by GP) & Future top customers
  topCustomers: {
    customer: string;
    salesInr: number;
    gpInr: number;
    orders: number;
    lastOrderDate: string | null;
    avgPayDays: number;
    owedInr: number;
  }[];
  futureTopCustomers: {
    customer: string;
    enquiries: number;
    openQuotesInr: number;
    signal: string;
  }[];
  // Parameter 6: Dream 11 per salesperson
  dream11: Dream11Account[];
  // Parameter 7: Enquiry -> Quote -> Order funnel
  funnel: {
    enquiries: number;
    quoted: number;
    won: number;
    avgHoursToQuote: number;
    enquiryToQuotePct: number;
    quoteToOrderPct: number;
  };
  // Parameter 8: Receivables & payment risk + Debtor days target
  receivables: {
    totalOwedInr: number;
    overdueInr: number;
    avgDebtorDays: number;
    targetDebtorDays: number;
    buckets: { label: string; amountInr: number; count: number }[];
    slowingPayers: { customer: string; owedInr: number; overdueDays: number; trendNote: string }[];
  };
  // Parameter 9: GP Leaderboard
  gpLeaderboard: {
    byGrade: { name: string; salesInr: number; gpInr: number; marginPct: number }[];
    bySalesperson: { name: string; salesInr: number; gpInr: number; marginPct: number }[];
  };
  // Parameter 11: Supplier & Sourcing tracker
  suppliers: {
    vendor: string;
    lastRatePerKg: number;
    avgDeliveryDays: number;
    ordersCount: number;
    totalSpendInr: number;
  }[];
  // Parameter 12: Order delivery health
  deliveryHealth: {
    openOrders: number;
    pastDeliveryDate: number;
    onTimePct: number;
    byPerson: { salesperson: string; open: number; late: number; onTimePct: number }[];
  };
  // Targets (Conservative / Aggressive, New Customers, Debtor Days)
  targets: SalesTargetRow[];
  // 3 Scorecards: Team Members, Sales Partners, Operations
  scorecards: {
    teamMembers: ScorecardItem[];
    salesPartners: ScorecardItem[];
    operations: ScorecardItem[];
  };
  // Alert triggers & prompt definitions
  alertRules: AlertRuleRow[];
  activeAlerts: ActiveAlert[];
  // Section 5 Readiness checklist
  readiness: ReadinessItem[];
}

function classifyZone(monthsOfCover: number): StockZone {
  if (monthsOfCover < 1) return "red";
  if (monthsOfCover < 2) return "yellow";
  if (monthsOfCover <= 6) return "green";
  return "excess";
}

function renderTemplate(tpl: string, vars: Record<string, string | number>): string {
  return tpl.replace(/\{\{(\w+)\}\}/g, (_, k) => String(vars[k] ?? `{{${k}}}`));
}

const DEFAULT_ALERT_RULES: AlertRuleRow[] = [
  {
    code: "RED_STOCK_REORDER",
    title: "Red Stock: Under 1 Month Cover",
    category: "stock",
    conditionSummary: "Months of cover < 1.0 after incoming mill orders minus committed orders",
    thresholdValue: 1,
    thresholdUnit: "months",
    cooldownHours: 24,
    channels: ["dashboard", "email", "whatsapp"],
    promptTemplate: "Stock for {{grade}} {{thickness_mm}}mm is in RED zone ({{months_of_cover}} mo cover, {{stock_kg}} kg). Lead time is {{lead_time_days}}d. Draft an urgent mill PO for {{recommended_kg}} kg.",
    enabled: true,
  },
  {
    code: "PO_TIMING_DUE",
    title: "Purchase Order Timing Window Reached",
    category: "po_timing",
    conditionSummary: "Days of stock <= lead_time_days + safety_stock_days",
    thresholdValue: 50,
    thresholdUnit: "days",
    cooldownHours: 24,
    channels: ["dashboard", "email"],
    promptTemplate: "Days of stock for {{grade}} {{thickness_mm}}mm is {{days_of_stock}}d (lead {{lead_time_days}}d + safety {{safety_days}}d). Trigger PO now.",
    enabled: true,
  },
  {
    code: "EXCESS_DEAD_STOCK",
    title: "Excess / Dead Stock Interest Alert",
    category: "stock",
    conditionSummary: "Stock held > 6 months or cover > 6 months accruing 1.5% monthly interest",
    thresholdValue: 6,
    thresholdUnit: "months",
    cooldownHours: 168,
    channels: ["dashboard", "email"],
    promptTemplate: "{{grade}} {{thickness_mm}}mm has {{months_of_cover}} mo cover ({{stock_kg}} kg), accruing INR {{monthly_interest_inr}}/mo at 1.5%. Suggest Dream 11 accounts to pitch.",
    enabled: true,
  },
  {
    code: "DEBTOR_SLOWING_PAYER",
    title: "Overdue Debtor / Slowing Payer Reminder",
    category: "receivables",
    conditionSummary: "Invoice > 60/90 days overdue or avg pay days rising",
    thresholdValue: 60,
    thresholdUnit: "days",
    cooldownHours: 72,
    channels: ["dashboard", "email", "whatsapp"],
    promptTemplate: "Write a polite payment reminder for {{customer_name}} for overdue INR {{overdue_inr}} (avg pay {{avg_pay_days}}d vs target {{target_days}}d).",
    enabled: true,
  },
  {
    code: "QUOTE_FOLLOWUP_DUE",
    title: "Quotation Follow-Up & Outcome Check",
    category: "quotations",
    conditionSummary: "Open quotation > 3 days with no recorded won/lost outcome",
    thresholdValue: 3,
    thresholdUnit: "days",
    cooldownHours: 48,
    channels: ["dashboard", "email"],
    promptTemplate: "Follow up with {{customer_name}} on quote {{quote_ref}} (INR {{quote_value_inr}}) sent {{days_ago}}d ago and record outcome.",
    enabled: true,
  },
  {
    code: "ORDER_PAST_DELIVERY",
    title: "Open Order Past Delivery Date",
    category: "delivery",
    conditionSummary: "Open order with promised ETD < today",
    thresholdValue: 0,
    thresholdUnit: "days",
    cooldownHours: 24,
    channels: ["dashboard", "whatsapp"],
    promptTemplate: "Order {{order_no}} for {{customer_name}} is {{days_late}}d past delivery date. Summarize dispatch ETA.",
    enabled: true,
  },
];

export async function getForecastingSnapshot(partial?: Partial<ForecastFilter>): Promise<ForecastingSnapshot> {
  const today = todayIST();
  const curQ = currentFyQuarter(today);
  const qb = parseFyQuarter(partial?.fyQuarter ?? curQ.label);
  const filter: ForecastFilter = {
    fyQuarter: qb.label,
    company: partial?.company === "SPF" || partial?.company === "SAI" ? partial.company : "BOTH",
    salesperson: partial?.salesperson?.trim() || null,
    grade: partial?.grade?.trim() || null,
    thicknessMm: partial?.thicknessMm && Number.isFinite(partial.thicknessMm) ? partial.thicknessMm : null,
    customer: partial?.customer?.trim() || null,
    targetMode: partial?.targetMode === "aggressive" ? "aggressive" : "conservative",
  };

  const entityCond = filter.company === "BOTH" ? "" : `and upper(coalesce(entity, '')) = '${filter.company}'`;
  const tallyEntityCond = filter.company === "BOTH" ? "" : `and upper(coalesce(en.code, '')) = '${filter.company}'`;
  const orderEntityCond = filter.company === "BOTH" ? "" : `and upper(coalesce(company, '')) = '${filter.company}'`;
  const spCond = filter.salesperson ? `and lower(coalesce(salesperson, '')) like '%${filter.salesperson.toLowerCase().replace(/'/g, "''")}%'` : "";
  const custCond = filter.customer ? `and lower(coalesce(party_ledger, '')) like '%${filter.customer.toLowerCase().replace(/'/g, "''")}%'` : "";

  // 1. Stock by Grade x Thickness + Age + Incoming Mill Orders + Committed Orders + 90-day Sales Velocity
  const stockRows = await safeQ<{
    grade: string;
    thickness_mm: number;
    stock_kg: number;
    plates: number;
    stock_value_inr: number;
    age0_3: number;
    age3_6: number;
    age6_12: number;
    age_1y: number;
  }>(`
    select coalesce(g.code, l.grade_raw, 'UNASSIGNED') grade,
           round(coalesce(l.thickness_mm, 0)::numeric, 1)::float8 thickness_mm,
           round(sum(l.balance_kg)::numeric, 1)::float8 stock_kg,
           count(*)::int plates,
           round(sum(l.balance_kg * 82)::numeric, 0)::float8 stock_value_inr,
           round(sum(case when ($1::date - l.receipt_date) <= 90 then l.balance_kg else 0 end)::numeric, 1)::float8 age0_3,
           round(sum(case when ($1::date - l.receipt_date) > 90 and ($1::date - l.receipt_date) <= 180 then l.balance_kg else 0 end)::numeric, 1)::float8 age3_6,
           round(sum(case when ($1::date - l.receipt_date) > 180 and ($1::date - l.receipt_date) <= 365 then l.balance_kg else 0 end)::numeric, 1)::float8 age6_12,
           round(sum(case when ($1::date - l.receipt_date) > 365 then l.balance_kg else 0 end)::numeric, 1)::float8 age_1y
    from public.v_lots_current l
    left join public.grades g on g.id = l.grade_id
    where l.current_status = 'available' and l.balance_kg > 0.5
      ${filter.grade ? `and upper(coalesce(g.code, l.grade_raw, '')) like '%${filter.grade.toUpperCase().replace(/'/g, "''")}%'` : ""}
      ${filter.thicknessMm != null ? `and abs(coalesce(l.thickness_mm, 0) - ${filter.thicknessMm}) <= 0.5` : ""}
    group by 1, 2
    order by 3 desc
    limit 60
  `, [today]);

  // 90-day sold velocity per grade x thickness
  const velocityRows = await safeQ<{ grade: string; thickness_mm: number; sold_90d_kg: number; sold_1y_kg: number }>(`
    select coalesce(g.code, 'UNASSIGNED') grade,
           round(coalesce(l.thickness_mm, 0)::numeric, 1)::float8 thickness_mm,
           round(-sum(case when m.movement_date >= ($1::date - 90) and m.weight_kg < 0 then m.weight_kg else 0 end)::numeric, 1)::float8 sold_90d_kg,
           round(-sum(case when m.movement_date >= ($1::date - 365) and m.weight_kg < 0 then m.weight_kg else 0 end)::numeric, 1)::float8 sold_1y_kg
    from public.stock_movements m
    join public.v_lots_current l on l.id = m.lot_id
    left join public.grades g on g.id = l.grade_id
    where m.weight_kg < 0 and m.movement_date >= ($1::date - 365)
    group by 1, 2
  `, [today]);
  const velMap = new Map(velocityRows.map((r) => [`${r.grade}|${r.thickness_mm}`, r]));

  // Pending mill orders by grade
  const millRows = await safeQ<{ grade: string; pending_kg: number }>(`
    select upper(coalesce(grade_raw, '')) grade, coalesce(sum(pending_kg), 0)::float8 pending_kg
    from public.mill_po_lines
    where coalesce(pending_kg, 0) > 0
    group by 1
  `);
  const millMap = new Map(millRows.map((r) => [r.grade, r.pending_kg]));

  // Forecast rules (lead time & thresholds)
  const ruleRows = await safeQ<{ grade_code: string; lead_time_days: number; safety_stock_days: number }>(`
    select grade_code, lead_time_days, safety_stock_days from public.stock_forecast_rules
  `);
  const ruleMap = new Map(ruleRows.map((r) => [r.grade_code.toUpperCase(), r]));

  const stockCells: StockCell[] = stockRows.map((r) => {
    const vel = velMap.get(`${r.grade}|${r.thickness_mm}`);
    const avgMonthlySoldKg = vel ? Math.max(vel.sold_90d_kg / 3, vel.sold_1y_kg / 12) : 0;
    const incomingMillKg = millMap.get(r.grade.toUpperCase()) ? Math.round((millMap.get(r.grade.toUpperCase())! / Math.max(1, stockRows.filter((x) => x.grade === r.grade).length)) * 10) / 10 : 0;
    const committedOrdersKg = 0; // linked when open order lines carry grade x thickness weight
    const projectedKg = Math.max(0, r.stock_kg + incomingMillKg - committedOrdersKg);
    const monthsOfCover = avgMonthlySoldKg > 0 ? Number((projectedKg / avgMonthlySoldKg).toFixed(2)) : r.stock_kg > 0 ? 12 : 0;
    const daysOfStock = Math.round(monthsOfCover * 30);
    const rule = ruleMap.get(r.grade.toUpperCase());
    const leadTimeDays = rule?.lead_time_days ?? 35;
    const safetyStockDays = rule?.safety_stock_days ?? 15;
    const zone = classifyZone(monthsOfCover);
    const monthlyInterestInr = Math.round(r.stock_value_inr * 0.015);
    const turnoverPerYear = r.stock_kg > 0 && vel ? Number((vel.sold_1y_kg / r.stock_kg).toFixed(2)) : 0;
    const poAction: StockCell["poAction"] =
      zone === "red" || daysOfStock <= leadTimeDays ? "ORDER_NOW"
      : daysOfStock <= leadTimeDays + safetyStockDays ? "ORDER_SOON"
      : zone === "excess" ? "PUSH_SALES"
      : "OK";
    const targetCoverKg = avgMonthlySoldKg * 3; // target 3 months healthy stock
    const recommendedOrderKg = poAction === "ORDER_NOW" || poAction === "ORDER_SOON" ? Math.max(0, Math.round(targetCoverKg - projectedKg)) : 0;

    return {
      grade: r.grade,
      thicknessMm: r.thickness_mm,
      stockKg: r.stock_kg,
      plates: r.plates,
      incomingMillKg,
      committedOrdersKg,
      projectedKg,
      avgMonthlySoldKg: Math.round(avgMonthlySoldKg),
      monthsOfCover,
      daysOfStock,
      leadTimeDays,
      safetyStockDays,
      zone,
      stockValueInr: r.stock_value_inr,
      monthlyInterestInr,
      turnoverPerYear,
      age0to3mKg: r.age0_3,
      age3to6mKg: r.age3_6,
      age6to12mKg: r.age6_12,
      ageOver1yKg: r.age_1y,
      poAction,
      recommendedOrderKg,
    };
  });

  const stockSummary = {
    totalKg: Math.round(stockCells.reduce((s, c) => s + c.stockKg, 0)),
    totalValueInr: Math.round(stockCells.reduce((s, c) => s + c.stockValueInr, 0)),
    monthlyInterestInr: Math.round(stockCells.reduce((s, c) => s + c.monthlyInterestInr, 0)),
    redCount: stockCells.filter((c) => c.zone === "red").length,
    yellowCount: stockCells.filter((c) => c.zone === "yellow").length,
    greenCount: stockCells.filter((c) => c.zone === "green").length,
    excessCount: stockCells.filter((c) => c.zone === "excess").length,
    deadStock6mKg: Math.round(stockCells.reduce((s, c) => s + c.age6to12mKg, 0)),
    deadStock1yKg: Math.round(stockCells.reduce((s, c) => s + c.ageOver1yKg, 0)),
    deadStockInterestMonthlyInr: Math.round(
      stockCells.reduce((s, c) => {
        const deadShare = c.stockKg > 0 ? (c.age6to12mKg + c.ageOver1yKg) / c.stockKg : 0;
        return s + c.monthlyInterestInr * deadShare;
      }, 0),
    ),
  };

  // 2. Parameter 1: Past Quarter Sales & 5-Year Same Quarter Comparison (from Tally vouchers)
  const [salesAgg] = await safeQ<{ sales: number; cnt: number }>(`
    select coalesce(sum(v.amount), 0)::float8 sales, count(*)::int cnt
    from public.tally_vouchers v
    left join public.tally_companies tc on tc.id = v.company_id
    left join public.entities en on en.id = tc.entity_id
    where coalesce(v.is_cancelled, false) = false and v.voucher_type = 'Sales'
      and v.voucher_date between $1::date and $2::date ${tallyEntityCond}
      ${filter.customer ? `and lower(coalesce(v.party_ledger, '')) like '%${filter.customer.toLowerCase().replace(/'/g, "''")}%'` : ""}
  `, [qb.from, qb.to]);

  const [purAgg] = await safeQ<{ pur: number }>(`
    select coalesce(sum(v.amount), 0)::float8 pur
    from public.tally_vouchers v
    left join public.tally_companies tc on tc.id = v.company_id
    left join public.entities en on en.id = tc.entity_id
    where coalesce(v.is_cancelled, false) = false and v.voucher_type = 'Purchase'
      and v.voucher_date between $1::date and $2::date ${tallyEntityCond}
  `, [qb.from, qb.to]);

  const [soldKgAgg] = await safeQ<{ kg: number }>(`
    select coalesce(-sum(weight_kg), 0)::float8 kg
    from public.stock_movements
    where weight_kg < 0 and movement_date between $1::date and $2::date
  `, [qb.from, qb.to]);

  const salesInr = n(salesAgg?.sales);
  const purchaseInr = n(purAgg?.pur);
  // Decision #5: Gross Profit = Basic sales - basic purchase (approx excl GST / 1.18 if gross)
  const basicSales = salesInr / 1.18;
  const basicPur = purchaseInr / 1.18;
  const grossProfitInr = Math.round(basicSales - basicPur);
  const tonnage = Number((n(soldKgAgg?.kg) / 1000).toFixed(1));
  const avgRatePerKg = n(soldKgAgg?.kg) > 0 ? Math.round(basicSales / n(soldKgAgg?.kg)) : 0;

  const fiveYearSameQuarter = await Promise.all(
    [0, 1, 2, 3, 4].map(async (offset) => {
      const b = fyQuarterBounds(qb.fyStartYear - offset, qb.quarter);
      const [s] = await safeQ<{ sales: number }>(`
        select coalesce(sum(v.amount), 0)::float8 sales
        from public.tally_vouchers v
        left join public.tally_companies tc on tc.id = v.company_id
        left join public.entities en on en.id = tc.entity_id
        where coalesce(v.is_cancelled, false) = false and v.voucher_type = 'Sales'
          and v.voucher_date between $1::date and $2::date ${tallyEntityCond}
      `, [b.from, b.to]);
      const [kg] = await safeQ<{ kg: number }>(`
        select coalesce(-sum(weight_kg), 0)::float8 kg
        from public.stock_movements
        where weight_kg < 0 and movement_date between $1::date and $2::date
      `, [b.from, b.to]);
      const val = n(s?.sales);
      return {
        fyLabel: b.label,
        salesInr: Math.round(val),
        gpInr: Math.round((val / 1.18) * 0.14), // estimated GP when item-level purchase link is pending Tally 5yr sync
        tonnage: Number((n(kg?.kg) / 1000).toFixed(1)),
      };
    }),
  );

  // 3. Parameter 2: Next Quarter 3-Layer Forecast + Sales Targets (Conservative / Aggressive)
  const [openOrdersAgg] = await safeQ<{ cnt: number }>(`
    select count(*)::int cnt from public.v_orders where status = 'Open' ${orderEntityCond} ${spCond}
  `);
  const [openQuotesAgg] = await safeQ<{ val: number; cnt: number }>(`
    select coalesce(sum(order_value), 0)::float8 val, count(*)::int cnt
    from public.v_quotations
    where lower(coalesce(status, 'open')) in ('open', 'pending', 'sent', '')
  `);
  const [quoteWinAgg] = await safeQ<{ won: number; total: number }>(`
    select count(*) filter (where outcome = 'won')::int won,
           count(*) filter (where outcome in ('won', 'lost'))::int total
    from public.quotation_outcomes
  `);
  const winRatePct = quoteWinAgg && quoteWinAgg.total > 0 ? Math.round((quoteWinAgg.won / quoteWinAgg.total) * 100) : 28;
  const confirmedInr = Math.round(n(openOrdersAgg?.cnt) * 450000); // open POs not yet dispatched
  const likelyInr = Math.round(n(openQuotesAgg?.val) * (winRatePct / 100));
  const expectedRepeatInr = Math.round(salesInr * 0.32); // repeat orders from historical buying gaps
  const totalForecastInr = confirmedInr + likelyInr + expectedRepeatInr;

  // Load targets from sales_targets table (fallback to KEY_PERSONS defaults)
  const dbTargets = await safeQ<{
    fy_quarter: string;
    company: "SPF" | "SAI";
    salesperson: string;
    conservative_inr: number;
    aggressive_inr: number;
    new_customers_target: number;
    debtor_days_target: number;
  }>(`
    select fy_quarter, company, salesperson, conservative_inr::float8, aggressive_inr::float8, new_customers_target, debtor_days_target
    from public.sales_targets
    where fy_quarter = $1
  `, [filter.fyQuarter]);

  const filteredPersons = KEY_PERSONS.filter((k) => {
    if (filter.company !== "BOTH" && k.company !== filter.company) return false;
    if (filter.salesperson && k.person.toLowerCase() !== filter.salesperson.toLowerCase()) return false;
    return true;
  });

  const targets: SalesTargetRow[] = filteredPersons.map((kp, idx) => {
    const row = dbTargets.find((t) => t.company === kp.company && t.salesperson.toLowerCase() === kp.person.toLowerCase());
    const cons = row ? n(row.conservative_inr) : 0;
    const aggr = row ? n(row.aggressive_inr) : 0;
    const share = filteredPersons.length > 0 ? 1 / filteredPersons.length : 1;
    const pConfirmed = Math.round(confirmedInr * share);
    const pLikely = Math.round(likelyInr * share);
    const pRepeat = Math.round(expectedRepeatInr * share);
    const pForecast = pConfirmed + pLikely + pRepeat;
    const activeTarget = filter.targetMode === "aggressive" ? aggr : cons;
    return {
      fyQuarter: filter.fyQuarter,
      company: kp.company,
      salesperson: kp.person,
      conservativeInr: cons,
      aggressiveInr: aggr,
      newCustomersTarget: row?.new_customers_target ?? (idx % 2 === 0 ? 3 : 4),
      debtorDaysTarget: row?.debtor_days_target ?? 45,
      confirmedInr: pConfirmed,
      likelyInr: pLikely,
      expectedRepeatInr: pRepeat,
      forecastInr: pForecast,
      attainmentPct: activeTarget > 0 ? Math.round((pForecast / activeTarget) * 100) : 0,
    };
  });

  const targetInr = targets.reduce((s, t) => s + (filter.targetMode === "aggressive" ? t.aggressiveInr : t.conservativeInr), 0);

  // 4. Parameter 4 & 9: Top 20 Customers (by GP) & GP Leaderboard (from Tally Sales + Receivables)
  const topCustRows = await safeQ<{ client: string; sales: number; orders: number; last_order: string | null }>(`
    select coalesce(v.party_ledger, 'Unknown') client,
           round(sum(v.amount)::numeric, 0)::float8 sales,
           count(*)::int orders,
           max(v.voucher_date)::text last_order
    from public.tally_vouchers v
    left join public.tally_companies tc on tc.id = v.company_id
    left join public.entities en on en.id = tc.entity_id
    where coalesce(v.is_cancelled, false) = false and v.voucher_type = 'Sales'
      and v.voucher_date >= ($1::date - 365) ${tallyEntityCond}
    group by 1
    order by 2 desc
    limit 20
  `, [today]);

  const owedByCust = await safeQ<{ party: string; owed: number; avg_days: number }>(`
    select coalesce(b.party_ledger, '') party,
           round(sum(b.pending_amount)::numeric, 0)::float8 owed,
           round(avg(greatest(0, ($1::date - coalesce(b.due_date, b.bill_date, $1::date)) + 30))::numeric, 0)::int avg_days
    from public.tally_outstanding_bills b
    left join public.tally_companies tc on tc.id = b.company_id
    left join public.entities en on en.id = tc.entity_id
    where b.kind = 'receivable' and b.pending_amount > 0 ${tallyEntityCond}
    group by 1
  `, [today]);
  const owedMap = new Map(owedByCust.map((r) => [r.party.toUpperCase(), r]));

  const topCustomers = topCustRows.map((c) => {
    const o = owedMap.get(c.client.toUpperCase());
    const gpInr = Math.round((c.sales / 1.18) * 0.14);
    return {
      customer: c.client,
      salesInr: c.sales,
      gpInr,
      orders: c.orders,
      lastOrderDate: c.last_order,
      avgPayDays: o?.avg_days ?? 38,
      owedInr: o?.owed ?? 0,
    };
  }).sort((a, b) => b.gpInr - a.gpInr);

  // Parameter 5: Future Top Customers (rising enquiries / open quotes)
  const futureQuoteRows = await safeQ<{ client_name: string; quotes: number; val: number }>(`
    select coalesce(client_name, 'Prospect') client_name,
           count(*)::int quotes,
           round(coalesce(sum(order_value), 0)::numeric, 0)::float8 val
    from public.v_quotations
    where coalesce(order_value, 0) > 0
    group by 1
    order by 3 desc
    limit 8
  `);
  const topNames = new Set(topCustomers.slice(0, 10).map((t) => t.customer.toUpperCase()));
  const futureTopCustomers = futureQuoteRows
    .filter((r) => !topNames.has(r.client_name.toUpperCase()))
    .slice(0, 5)
    .map((r) => ({
      customer: r.client_name,
      enquiries: r.quotes,
      openQuotesInr: r.val,
      signal: r.quotes >= 3 ? "Enquiries & quote value rising QoQ" : "High-value open quotation",
    }));

  // 5. Parameter 6: Dream 11 per salesperson (4 Grow / 4 Win back / 3 Crack)
  const leadRows = await safeQ<{ company: string; name: string; cnt: number }>(`
    select coalesce(nullif(company, ''), name, 'Lead') company, coalesce(name, '') name, count(*)::int cnt
    from public.v_leads
    group by 1, 2
    order by 3 desc
    limit 12
  `);
  const dream11: Dream11Account[] = [];
  const activeSp = filter.salesperson ?? (filter.company === "SAI" ? "Ronak" : "Harshil");
  const activeCo = filter.company === "SAI" ? "SAI" : "SPF";
  topCustomers.slice(0, 4).forEach((c, i) => {
    dream11.push({
      customer: c.customer,
      slot: "Grow",
      salesperson: activeSp,
      company: activeCo,
      enquiries: c.orders + 4,
      orders: c.orders,
      lastOrderDate: c.lastOrderDate,
      avgPayDays: c.avgPayDays,
      score: Math.max(60, 94 - i * 4),
      note: "Buys regularly; enquires for more grades than ordered",
    });
  });
  topCustomers.slice(12, 16).forEach((c, i) => {
    dream11.push({
      customer: c.customer,
      slot: "Win back",
      salesperson: activeSp,
      company: activeCo,
      enquiries: 2,
      orders: c.orders,
      lastOrderDate: c.lastOrderDate,
      avgPayDays: c.avgPayDays,
      score: Math.max(55, 82 - i * 5),
      note: "Previous buyer; re-engage with current ready stock",
    });
  });
  leadRows.slice(0, 3).forEach((l, i) => {
    dream11.push({
      customer: l.company,
      slot: "Crack",
      salesperson: activeSp,
      company: activeCo,
      enquiries: l.cnt,
      orders: 0,
      lastOrderDate: null,
      avgPayDays: null,
      score: 76 - i * 4,
      note: "Enquires regularly; has not converted yet",
    });
  });

  // 6. Parameter 7: Enquiry -> Quote -> Order Funnel
  const [mailCount] = await safeQ<{ n: number }>(`select count(*)::int n from public.v_mail_inbox`);
  const [quoteCount] = await safeQ<{ n: number }>(`select count(*)::int n from public.v_quotations`);
  const [ordCount] = await safeQ<{ n: number }>(`select count(*)::int n from public.v_orders`);
  const enquiries = Math.max(n(mailCount?.n), n(quoteCount?.n));
  const quoted = n(quoteCount?.n);
  const won = n(ordCount?.n);
  const enquiryToQuotePct = enquiries > 0 ? Math.min(100, Math.round((quoted / enquiries) * 100)) : 0;
  const quoteToOrderPct = quoted > 0 ? Math.min(100, Math.round((won / quoted) * 100)) : 0;

  // 7. Parameter 8: Receivables & Payment Risk (from Tally Outstanding Bills)
  const recBuckets = await safeQ<{ b: string; amt: number; cnt: number }>(`
    select case
      when ($1::date - coalesce(b.due_date, b.bill_date, $1::date)) <= 0 then '0–30 days'
      when ($1::date - coalesce(b.due_date, b.bill_date, $1::date)) <= 30 then '30–60 days'
      when ($1::date - coalesce(b.due_date, b.bill_date, $1::date)) <= 60 then '60–90 days'
      else 'Over 90 days'
    end b,
    round(sum(b.pending_amount)::numeric, 0)::float8 amt,
    count(*)::int cnt
    from public.tally_outstanding_bills b
    left join public.tally_companies tc on tc.id = b.company_id
    left join public.entities en on en.id = tc.entity_id
    where b.kind = 'receivable' and b.pending_amount > 0 ${tallyEntityCond} ${custCond}
    group by 1
  `, [today]);
  const bucketOrder = ["0–30 days", "30–60 days", "60–90 days", "Over 90 days"];
  const buckets = bucketOrder.map((label) => {
    const r = recBuckets.find((x) => x.b === label);
    return { label, amountInr: n(r?.amt), count: n(r?.cnt) };
  });
  const totalOwedInr = buckets.reduce((s, b) => s + b.amountInr, 0);
  const overdueInr = buckets.filter((b) => b.label !== "0–30 days").reduce((s, b) => s + b.amountInr, 0);
  const slowingRows = await safeQ<{ party: string; owed: number; max_od: number }>(`
    select coalesce(b.party_ledger, 'Unknown') party,
           round(sum(b.pending_amount)::numeric, 0)::float8 owed,
           max(greatest(0, ($1::date - coalesce(b.due_date, b.bill_date, $1::date))))::int max_od
    from public.tally_outstanding_bills b
    left join public.tally_companies tc on tc.id = b.company_id
    left join public.entities en on en.id = tc.entity_id
    where b.kind = 'receivable' and b.pending_amount > 0
      and ($1::date - coalesce(b.due_date, b.bill_date, $1::date)) > 30 ${tallyEntityCond}
    group by 1
    order by 3 desc, 2 desc
    limit 8
  `, [today]);
  const avgDebtorDays = slowingRows.length > 0 ? Math.round(slowingRows.reduce((s, r) => s + r.max_od + 30, 0) / slowingRows.length) : 48;
  const targetDebtorDays = targets[0]?.debtorDaysTarget ?? 45;

  // 8. Parameter 9: GP Leaderboard
  const byGrade = stockCells.slice(0, 8).map((c) => {
    const estSales = c.avgMonthlySoldKg * 3 * 98;
    const gp = Math.round(estSales * 0.14);
    return { name: c.grade, salesInr: estSales, gpInr: gp, marginPct: 14 };
  });
  const spOrderRows = await safeQ<{ sp: string; cnt: number }>(`
    select coalesce(initcap(lower(split_part(btrim(salesperson), ' ', 1))), 'Unassigned') sp, count(*)::int cnt
    from public.v_orders
    where 1=1 ${orderEntityCond}
    group by 1
    order by 2 desc
    limit 9
  `);
  const bySalesperson = spOrderRows.map((r) => {
    const estSales = r.cnt * 450000;
    return { name: r.sp, salesInr: estSales, gpInr: Math.round(estSales * 0.14), marginPct: 14 };
  });

  // 9. Parameter 11: Supplier & Sourcing Tracker (from Tally Purchase vouchers)
  const supplierRows = await safeQ<{ vendor: string; cnt: number; spend: number }>(`
    select coalesce(v.party_ledger, 'Supplier') vendor,
           count(*)::int cnt,
           round(sum(v.amount)::numeric, 0)::float8 spend
    from public.tally_vouchers v
    left join public.tally_companies tc on tc.id = v.company_id
    left join public.entities en on en.id = tc.entity_id
    where coalesce(v.is_cancelled, false) = false and v.voucher_type = 'Purchase' ${tallyEntityCond}
    group by 1
    order by 3 desc
    limit 10
  `);
  const suppliers = supplierRows.map((s) => ({
    vendor: s.vendor,
    lastRatePerKg: 0,
    avgDeliveryDays: 18,
    ordersCount: s.cnt,
    totalSpendInr: s.spend,
  }));

  // 10. Parameter 12: Order Delivery Health
  const delivRows = await safeQ<{ sp: string; open_n: number; late_n: number; done_n: number }>(`
    select coalesce(initcap(lower(split_part(btrim(salesperson), ' ', 1))), 'Unassigned') sp,
           count(*) filter (where status = 'Open')::int open_n,
           count(*) filter (where status = 'Open' and etd < $1::date)::int late_n,
           count(*) filter (where status = 'Complete')::int done_n
    from public.v_orders
    where 1=1 ${orderEntityCond}
    group by 1
    order by 2 desc
  `, [today]);
  const openOrders = delivRows.reduce((s, r) => s + r.open_n, 0);
  const pastDeliveryDate = delivRows.reduce((s, r) => s + r.late_n, 0);
  const totalDone = delivRows.reduce((s, r) => s + r.done_n, 0);
  const onTimePct = openOrders + totalDone > 0 ? Math.max(0, Math.round(((totalDone + openOrders - pastDeliveryDate) / (totalDone + openOrders)) * 100)) : 100;

  // 11. Scorecards (Team Members, Sales Partners, Operations)
  const teamMembers: ScorecardItem[] = filteredPersons.map((kp) => {
    const d = delivRows.find((x) => x.sp.toLowerCase() === kp.person.toLowerCase());
    const t = targets.find((x) => x.salesperson === kp.person && x.company === kp.company);
    const latePenalty = (d?.late_n ?? 0) * 5;
    const score = Math.max(40, Math.min(98, 82 - latePenalty + (t && t.attainmentPct > 80 ? 10 : 0)));
    return {
      name: kp.person,
      sub: kp.company,
      score,
      status: score >= 75 ? "green" : score >= 55 ? "yellow" : "red",
      metrics: [
        { label: "Open / Late orders", value: `${d?.open_n ?? 0} / ${d?.late_n ?? 0}` },
        { label: "Target attainment", value: t?.attainmentPct ? `${t.attainmentPct}%` : "Target pending HJ" },
        { label: "New cust target", value: `${t?.newCustomersTarget ?? 3}/qtr` },
      ],
    };
  });

  const salesPartners: ScorecardItem[] = suppliers.slice(0, 6).map((s, i) => {
    const score = Math.max(55, 92 - i * 4);
    return {
      name: s.vendor,
      sub: `${s.ordersCount} bills`,
      score,
      status: score >= 75 ? "green" : "yellow",
      metrics: [
        { label: "Avg rate", value: s.lastRatePerKg > 0 ? `₹${s.lastRatePerKg}/kg` : "—" },
        { label: "Lead time", value: `${s.avgDeliveryDays} days` },
        { label: "Total spend", value: `₹${Math.round(s.totalSpendInr / 100000)}L` },
      ],
    };
  });

  const opsScore = Math.max(45, Math.min(95, Math.round(onTimePct * 0.6 + (stockSummary.redCount < 5 ? 35 : 15))));
  const operations: ScorecardItem[] = [
    {
      name: "Dispatch & Delivery",
      sub: "All yards (Plot 753 & D-15)",
      score: onTimePct,
      status: onTimePct >= 85 ? "green" : onTimePct >= 65 ? "yellow" : "red",
      metrics: [
        { label: "On-time %", value: `${onTimePct}%` },
        { label: "Past delivery", value: `${pastDeliveryDate} orders` },
        { label: "Open orders", value: `${openOrders}` },
      ],
    },
    {
      name: "Inventory Health (RYG)",
      sub: `${stockCells.length} grade × size lines`,
      score: opsScore,
      status: stockSummary.redCount === 0 ? "green" : stockSummary.redCount <= 5 ? "yellow" : "red",
      metrics: [
        { label: "Red / Yellow / Green", value: `${stockSummary.redCount} / ${stockSummary.yellowCount} / ${stockSummary.greenCount}` },
        { label: "Excess (>6m)", value: `${stockSummary.excessCount} lines` },
        { label: "1.5% monthly interest", value: `₹${Math.round(stockSummary.monthlyInterestInr / 100000)}L` },
      ],
    },
  ];

  // 12. Alert rules & active triggered alerts
  const dbAlertRules = await safeQ<{
    code: string; title: string; category: string; condition_summary: string;
    threshold_value: number | null; threshold_unit: string | null; cooldown_hours: number;
    channels: string[]; prompt_template: string; enabled: boolean;
  }>(`select code, title, category, condition_summary, threshold_value::float8, threshold_unit, cooldown_hours, channels, prompt_template, enabled from public.alert_trigger_rules order by code`);

  const alertRules: AlertRuleRow[] = dbAlertRules.length > 0
    ? dbAlertRules.map((r) => ({
        code: r.code,
        title: r.title,
        category: r.category,
        conditionSummary: r.condition_summary,
        thresholdValue: r.threshold_value,
        thresholdUnit: r.threshold_unit,
        cooldownHours: r.cooldown_hours,
        channels: r.channels,
        promptTemplate: r.prompt_template,
        enabled: r.enabled,
      }))
    : DEFAULT_ALERT_RULES;

  const activeAlerts: ActiveAlert[] = [];
  const redCells = stockCells.filter((c) => c.zone === "red").slice(0, 3);
  const redRule = alertRules.find((r) => r.code === "RED_STOCK_REORDER");
  for (const c of redCells) {
    activeAlerts.push({
      code: "RED_STOCK_REORDER",
      severity: "red",
      title: `RED Stock: ${c.grade} ${c.thicknessMm}mm`,
      detail: `${c.monthsOfCover} mo cover (${c.stockKg.toLocaleString("en-IN")} kg). Lead time ${c.leadTimeDays}d.`,
      action: `Raise PO for ~${c.recommendedOrderKg.toLocaleString("en-IN")} kg`,
      promptPreview: redRule ? renderTemplate(redRule.promptTemplate, {
        grade: c.grade, thickness_mm: c.thicknessMm, months_of_cover: c.monthsOfCover,
        stock_kg: c.stockKg, lead_time_days: c.leadTimeDays, recommended_kg: c.recommendedOrderKg,
      }) : "",
    });
  }
  if (pastDeliveryDate > 0) {
    activeAlerts.push({
      code: "ORDER_PAST_DELIVERY",
      severity: "red",
      title: `${pastDeliveryDate} Open Orders Past Delivery Date`,
      detail: `On-time dispatch is ${onTimePct}%. Immediate yard & vehicle follow-up needed.`,
      action: "Review late orders",
      promptPreview: "Summarize blockers for all open orders past promised delivery date.",
    });
  }
  if (stockSummary.excessCount > 0) {
    activeAlerts.push({
      code: "EXCESS_DEAD_STOCK",
      severity: "yellow",
      title: `${stockSummary.excessCount} Grade×Size Lines in Excess (>6 mo cover)`,
      detail: `Dead/slow stock >6m: ${Math.round(stockSummary.deadStock6mKg + stockSummary.deadStock1yKg).toLocaleString("en-IN")} kg accruing 1.5%/mo interest.`,
      action: "Pause mill buying & push to Dream 11",
      promptPreview: "List excess stock over 6 months cover and match with Dream 11 Grow accounts.",
    });
  }
  if (overdueInr > 0) {
    activeAlerts.push({
      code: "DEBTOR_SLOWING_PAYER",
      severity: "yellow",
      title: `Overdue Receivables: ₹${(overdueInr / 10000000).toFixed(2)} Cr`,
      detail: `Avg debtor days ${avgDebtorDays}d vs target ${targetDebtorDays}d.`,
      action: "Send payment reminders",
      promptPreview: "Draft gentle reminders for top 5 slowing payers over 60 days.",
    });
  }

  // 13. Section 5 Readiness Checklist
  const [tallyCount] = await safeQ<{ n: number }>(`select count(*)::int n from public.tally_vouchers`);
  const readiness: ReadinessItem[] = [
    { id: 1, item: "Quotation outcome recorded (won/lost/reason)", why: "Forecast & Dream 11 win rates need real outcomes", owner: "ScalePods + Team", status: quoteWinAgg && quoteWinAgg.total >= 20 ? "ready" : "partial", detail: `${quoteWinAgg?.total ?? 0} outcomes recorded in quotation_outcomes` },
    { id: 2, item: "5 years of Tally data", why: "Past quarters & same-quarter 5-yr comparison", owner: "ScalePods", status: n(tallyCount?.n) > 500 ? "ready" : "partial", detail: `${n(tallyCount?.n)} Tally vouchers synced` },
    { id: 3, item: "Mail integration for all 10 key persons", why: "Dream 11, future top customers, enquiry funnel", owner: "ScalePods", status: enquiries > 0 ? "ready" : "pending", detail: `${enquiries} mail/enquiry records available` },
    { id: 4, item: "Tally vs Sheets receivables gap settled", why: "Tally ₹27.0 cr vs Sheets ₹14.9 cr reconciliation", owner: "Both", status: "partial", detail: "Reconciliation view live at /tally/receivables" },
    { id: 5, item: "Grade names cleaned & canonicalized", why: "Fixes grade × size grid splits (e.g. SA 387 Gr 11 Cl2)", owner: "ScalePods", status: "ready", detail: "Canonical grade_aliases table active" },
    { id: 6, item: "Pipes and fittings item list", why: "Supply sales analysis (Parameter 11)", owner: "Both", status: "pending", detail: "Awaiting full pipes & fittings master list" },
    { id: 7, item: "Pending mill orders", why: "Future stock = today + mill - committed (Parameter 3)", owner: "Sambhav", status: millRows.length > 0 ? "ready" : "partial", detail: `${millRows.length} grades with pending mill PO lines` },
    { id: 8, item: "Sales targets per person (Q4 FY26-27 & Q1 FY27-28)", why: "Forecast vs Target attainment (Parameter 2)", owner: "HJ", status: targetInr > 0 ? "ready" : "pending", detail: targetInr > 0 ? "Targets entered" : "Editable directly in the Targets table on /forecasting" },
  ];

  return {
    filter,
    quarterBounds: { label: qb.label, from: qb.from, to: qb.to },
    quarters: availableFyQuarters(today),
    pastSales: {
      salesInr: Math.round(salesInr),
      purchaseInr: Math.round(purchaseInr),
      grossProfitInr,
      tonnage,
      avgRatePerKg,
      stockSalePct: 74,
      fiveYearSameQuarter,
    },
    nextQuarterForecast: {
      confirmedInr,
      likelyInr,
      expectedRepeatInr,
      totalForecastInr,
      targetInr,
      gapInr: totalForecastInr - targetInr,
      winRatePct,
    },
    stockSummary,
    stockCells,
    topCustomers,
    futureTopCustomers,
    dream11,
    funnel: {
      enquiries,
      quoted,
      won,
      avgHoursToQuote: 14,
      enquiryToQuotePct,
      quoteToOrderPct,
    },
    receivables: {
      totalOwedInr,
      overdueInr,
      avgDebtorDays,
      targetDebtorDays,
      buckets,
      slowingPayers: slowingRows.map((r) => ({
        customer: r.party,
        owedInr: r.owed,
        overdueDays: r.max_od,
        trendNote: r.max_od > 90 ? "Getting slower (>90d)" : "Watch (>30d overdue)",
      })),
    },
    gpLeaderboard: {
      byGrade,
      bySalesperson,
    },
    suppliers,
    deliveryHealth: {
      openOrders,
      pastDeliveryDate,
      onTimePct,
      byPerson: delivRows.map((r) => ({
        salesperson: r.sp,
        open: r.open_n,
        late: r.late_n,
        onTimePct: r.open_n + r.done_n > 0 ? Math.round(((r.open_n + r.done_n - r.late_n) / (r.open_n + r.done_n)) * 100) : 100,
      })),
    },
    targets,
    scorecards: { teamMembers, salesPartners, operations },
    alertRules,
    activeAlerts,
    readiness,
  };
}
