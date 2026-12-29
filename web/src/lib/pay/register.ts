import "server-only";
import { q } from "../db";
import { isoDay } from "../money";
import { rupeesInWords } from "../rupeesWords";
import { colourOf, type Change, type Column, type Line, type Paid, type Side } from "./columns";
import { alreadyIn, matchPayment, type DoneInvoice, type MailLine, type OpenRow, type Pick } from "./match";

// The payment sheets ("Payment Better") from the app's own data: the copied rows with what was changed, received and added here (migration 20261231220000).

export type Entity = "SPF" | "SAI";
export const TABS: Record<Entity, string[]> = { SPF: ["Summary", "Reminders", "M Pur", "M Sale", "Brokerage", "Exp", "Gpay"], SAI: ["Summary", "M Pur", "M Sale", "Market S", "Exp", "Brokerage"] };
export const SIDE: Record<string, Side> = { "M Sale": "in", "M Pur": "out", Exp: "exp", Reminders: "in", "Market S": "in" };
export const DONE_LIMIT = 500;

const money = new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** 26-Dec-26, as the sheets write a date. */
export const sheetDay = (v: unknown) => { const d = isoDay(v); return d ? `${d.slice(8, 10)}-${MON[Number(d.slice(5, 7)) - 1]}-${d.slice(2, 4)}` : ""; };
const rs = (v: unknown, sign = true) => (v == null || v === "" ? "" : (sign ? "₹" : "") + money.format(Number(v)));
const some = (v: unknown, sign = true) => (Number(v) ? rs(v, sign) : "");
const s = (v: unknown) => (v == null ? "" : String(v));
const like = (t: string) => `%${t.replace(/[\\%_]/g, (m) => "\\" + m)}%`;
const web = (u: unknown) => (/^(https?:\/\/|\/api\/payments\/file\/)/i.test(s(u)) ? s(u) : null);

type Raw = Record<string, string | number | boolean | Date | null>;
const dued = (due: unknown, today: string) => { const d = isoDay(due); return d ? (d <= today ? "DUE" : "NOT DUE") : ""; };

const LIST = {
  in: `select r.*, r.salesperson person, st.full_name added from public.v_receivables r left join public.staff st on st.id = r.added_by`,
  out: `select r.*, r.vendor party, r.buyer person, r.paid received, st.full_name added from public.v_payables r left join public.staff st on st.id = r.added_by`,
  exp: `select r.*, r.vendor party, r.paid received, st.full_name added from public.v_exp_due r left join public.staff st on st.id = r.added_by`,
};
const SEARCH = { in: ["party", "invoice_no", "po_no", "salesperson", "kind"], out: ["vendor", "invoice_no", "buyer", "purchased_for", "broker"], exp: ["vendor", "invoice_no", "category"] };

/** The rows of a pending list in the sheet's own order: rows added in the app come after the sheet's. */
export async function pendingLines(entity: Entity, tab: string, text: string, today: string): Promise<Line[]> {
  const side = SIDE[tab], remind = tab === "Reminders" || tab === "Market S";
  const where = ["r.entity = $1", "r.pending >= 0.5"], params: unknown[] = [entity];
  if (remind) where.push("r.overdue_days >= 0", "r.due_date <= app.today()", "r.kind in ('Market', 'K Reminder')");
  if (text) { params.push(like(text)); where.push("(" + SEARCH[side].map((c) => `r.${c} ilike $2`).join(" or ") + ")"); }
  const [rows, colours, changes, paid] = await Promise.all([
    q<Raw>(`${LIST[side]} where ${where.join(" and ")} order by r.row_no`, params),
    remind ? [] : q<{ k: string; colour: string }>(`select k, colour from public.pay_sheet_colours($1, $2)`, [entity, tab]),
    q<Change & { due_key: string }>(`select e.due_key, e.field, st.full_name as by, to_char(e.changed_at at time zone 'Asia/Kolkata', 'YYYY-MM-DD') as at from public.pay_edits e left join public.staff st on st.id = e.changed_by where e.side = $1`, [side]),
    q<Paid & { due_key: string }>(`select p.due_key, p.id, p.less, p.amount::float8 amount, p.paid_on::text as on, p.note, st.full_name as by from public.pay_payments p left join public.staff st on st.id = p.created_by where p.side = $1 and p.entity = $2 order by p.paid_on, p.created_at`, [side, entity]),
  ]);
  const paint = new Map(colours.map((c) => [c.k, c.colour])), part = (v: unknown) => s(v).trim().replace(/\s+/g, " ").toUpperCase();
  return rows.map((r, i) => lineOf(side, entity, r, i + 1, today, paint.get(`${part(r.invoice_no)}|${part(r.party)}`), changes.filter((c) => c.due_key === r.due_key), paid.filter((p) => p.due_key === r.due_key)));
}

function lineOf(side: Side, entity: Entity, r: Raw, n: number, today: string, paint: string | undefined, changes: Change[], paid: Paid[]): Line {
  const sign = side !== "out" && (side === "exp" || entity === "SAI"); // the sheets write some pending amounts with the rupee sign and some without
  return {
    key: s(r.due_key), side, entity, invoice: s(r.invoice_no), party: s(r.party), amount: Number(r.amount), received: Number(r.received ?? 0), pending: Number(r.pending), due: isoDay(r.due_date) || null, late: Number(r.overdue_days ?? 0),
    url: web(r.file_url), colour: colourOf(s(r.colour), paint), rowId: (r.row_id as string) ?? null, added: r.app_id || r.row_id ? s(r.added) || "the app" : null, changes, paid,
    v: {
      no: String(n), kind: s(r.kind), person: s(r.person), po_no: s(r.po_no), invoice_no: s(r.invoice_no), invoice_date: sheetDay(r.invoice_date), credit_days: s(r.credit_days ?? ""), due_date: sheetDay(r.due_date), dued: dued(r.due_date, today), party: s(r.party),
      amount: rs(r.amount), received: some(r.received), pending: rs(r.pending, sign), overdue: r.due_date ? String(Math.round((Date.parse(today) - Date.parse(isoDay(r.due_date))) / 86_400_000)) : "", remark: s(r.remark),
      checked: r.checked === true ? "true" : "", when: r.checked_at ? sheetDay(r.checked_at) : "", file: web(r.file_url) ? "Open" : "", purchased_for: s(r.purchased_for), broker: s(r.broker), tds: some(r.tds), category: s(r.category),
    },
  };
}

/** What is paid: marked here, or deleted from the sheet by the team. Newest first. */
export async function doneLines(entity: Entity, side: Side, text: string): Promise<{ lines: Line[]; total: number }> {
  const w = `entity = $1 and side = $2` + (text ? ` and (party ilike $3 or invoice_no ilike $3 or person ilike $3 or po_no ilike $3 or category ilike $3)` : ""), params = text ? [entity, side, like(text)] : [entity, side];
  const rows = await q<Raw>(`select *, count(*) over () total from public.v_pay_done where ${w} order by done_on desc nulls last, invoice_date desc nulls last limit ${DONE_LIMIT}`, params);
  return {
    total: Number(rows[0]?.total ?? 0),
    lines: rows.map((r, i) => {
      const l = lineOf(side, entity, { ...r, pending: r.last_pending, checked: null }, i + 1, "", undefined, [], []);
      return { ...l, v: { ...l.v, done_on: sheetDay(r.done_on), how: r.how === "app" ? s(r.done_by) || "Marked in the app" : r.how === "form" ? `${s(r.done_by)} (paid already)` : "Taken off the sheet", pending: Number(r.last_pending) >= 0.5 ? rs(r.last_pending, false) : "" } };
    }),
  };
}

export async function counts(entity: Entity, side: Side): Promise<{ pending: number; done: number }> {
  const view = { in: "v_receivables", out: "v_payables", exp: "v_exp_due" }[side];
  const [r] = await q<{ p: string; d: string }>(`select (select count(*) from public.${view} where entity = $1 and pending >= 0.5) p, (select count(*) from public.v_pay_done where entity = $1 and side = $2) d`, [entity, side]);
  return { pending: Number(r.p), done: Number(r.d) };
}

// ---------------------------------------------------------------- the tabs that are only read
export async function otherLines(entity: Entity, tab: string, text: string): Promise<{ columns: Column[]; rows: Record<string, string>[] }> {
  const find = text ? like(text) : "%";
  if (tab === "Brokerage") {
    const rows = await q<Raw>(`select * from public.v_brokerage where entity = $1 and coalesce(party, '') || ' ' || coalesce(broker, '') ilike $2 order by row_no`, [entity, find]);
    return { columns: [["date", "DATE", 100, "R"], ["party", "PARTY NAME", 300, "L"], ["broker", "BROKER", 120, "L"], ["weight", "WEIGHT", 100, "R"], ["rate", "RATE", 100, "R"], ["unit", "UNIT", 100, "L"], ["basic", "BASIC", 130, "R"]].map(([k, h, w, al]) => ({ k, h, w, al }) as Column),
      rows: rows.map((r) => ({ date: sheetDay(r.entry_date), party: s(r.party), broker: s(r.broker), weight: some(r.weight, false), rate: some(r.rate, false), unit: s(r.unit), basic: rs(r.basic_amount) })) };
  }
  const rows = await q<Raw>(`select * from public.v_gpay_payments where coalesce(description, '') || ' ' || coalesce(for_whom, '') || ' ' || coalesce(paid_by, '') ilike $1 order by entered_at nulls first, row_no`, [find]);
  return { columns: [["at", "TIMESTAMP", 110, "C"], ["what", "PAYMENT DESCRIPTION", 260, "L"], ["who", "FOR WHOM", 160, "L"], ["amt", "AMT", 110, "R"], ["by", "WHO DID IT", 130, "C"], ["file", "SCREEN SHOT", 100, "C"]].map(([k, h, w, al]) => ({ k, h, w, al }) as Column),
    rows: rows.map((r) => ({ at: sheetDay(r.entered_at), what: s(r.description), who: s(r.for_whom), amt: rs(r.amount), by: s(r.paid_by), file: web(r.file_url) ? "Open" : "", fileUrl: web(r.file_url) ?? "" })) };
}

/** The Summary tab, worked out from the live rows (the sheet's own words for the amounts are wrong above a few lakh, and its expense total adds the TDS column). */
export async function summaryLines(entity: Entity): Promise<{ label: string; amount: number; words: string }[]> {
  const [people, [t], exp] = await Promise.all([
    q<{ person: string; p: number }>(`select upper(btrim(coalesce(salesperson, 'no name'))) person, sum(pending)::float8 p from public.v_receivables where entity = $1 and pending >= 0.5 group by 1 order by 2 desc`, [entity]),
    q<Record<string, number>>(`select (select coalesce(sum(pending), 0)::float8 from public.v_receivables where entity = $1 and pending >= 0.5) debtors,
        (select coalesce(sum(pending), 0)::float8 from public.v_receivables where entity = $1 and pending >= 0.5 and due_date <= app.today()) due_d,
        (select coalesce(sum(pending), 0)::float8 from public.v_receivables where entity = $1 and pending >= 0.5 and kind ilike 'blocked') blocked,
        (select coalesce(sum(pending), 0)::float8 from public.v_receivables where entity = $1 and pending >= 0.5 and kind ilike 'market') market,
        (select coalesce(sum(pending), 0)::float8 from public.v_payables where entity = $1 and pending >= 0.5) creditors,
        (select coalesce(sum(pending), 0)::float8 from public.v_payables where entity = $1 and pending >= 0.5 and due_date <= app.today()) due_c`, [entity]),
    q<{ category: string; p: number }>(`select upper(btrim(coalesce(category, 'other'))) category, sum(pending)::float8 p from public.v_exp_due where entity = $1 and pending >= 0.5 group by 1 order by 2 desc`, [entity]),
  ]);
  const row = (label: string, amount: number) => ({ label, amount, words: rupeesInWords(amount).replace(/^Rupees /, "") });
  return [row("TOTAL DEBTORS", t.debtors), row("DUE DEBTORS", t.due_d), row("BLOCKED DEBTORS", t.blocked), row("TOTAL MARKET DEBTORS", t.market), ...people.map((p) => row(`DEBTORS - ${p.person}`, p.p)),
    row("TOTAL CREDITORS", t.creditors), row("DUE CREDITORS", t.due_c), row("TOTAL EXPENSE", exp.reduce((a, e) => a + e.p, 0)), ...exp.map((e) => row(`${e.category} EXPENSE`, e.p))];
}

// ---------------------------------------------------------------- what is offered above the sheet
export type Missing = { doc_key: string; invoice_no: string; day: string; party: string; amount: number; person: string; url: string | null };
export async function missingInvoices(entity: Entity, side: "in" | "out"): Promise<Missing[]> {
  const rows = await q<Raw>(`select * from public.v_pay_missing where entity = $1 and side = $2 order by invoice_date desc`, [entity, side]);
  return rows.map((r) => ({ doc_key: s(r.doc_key), invoice_no: s(r.invoice_no), day: sheetDay(r.invoice_date), party: s(r.party), amount: Number(r.amount), person: s(r.person), url: web(r.file_url) }));
}

export type Announced = { id: string; party: string; amount: number; day: string; reference: string | null; from: string; subject: string; mail: string | null; entity: string | null; said: MailLine[]; picks: Pick[]; /** why it seems to be entered already */ already: string | null };
/** Payments found in the mail that nobody has dealt with, each with the invoices it seems to pay. A payment that names no company of ours shows on both sheets. */
export async function announced(entity: Entity, side: "in" | "out"): Promise<Announced[]> {
  const mails = await q<Raw & { lines: MailLine[] }>(`select id, entity, party, amount::float8 amount, paid_on::text paid_on, reference, from_addr, subject, mailbox_id, gmail_thread_id, lines from public.pay_mails where status = 'new' and side = $1 order by received_at desc limit 120`, [side]);
  if (!mails.length) return [];
  const [done, open] = await Promise.all([q<DoneInvoice>(`select entity, invoice_no, party, amount::float8 amount, last_pending::float8 last_pending, done_on::text done_on from public.v_pay_done where side ${side === "in" ? "= 'in'" : "in ('out', 'exp')"}`), q<OpenRow>(side === "in"
    ? `select 'in' side, due_key as key, entity, invoice_no, party, pending::float8 pending, received::float8 received, invoice_date::text date from public.v_receivables where pending >= 0.5`
    : `select 'out' side, due_key as key, entity, invoice_no, vendor party, pending::float8 pending, paid::float8 received, invoice_date::text date from public.v_payables where pending >= 0.5
       union all select 'exp', due_key, entity, invoice_no, vendor, pending::float8, paid::float8, invoice_date::text from public.v_exp_due where pending >= 0.5`)]);
  return mails.flatMap((m) => {
    const picks = matchPayment({ party: m.party as string | null, amount: Number(m.amount), lines: m.lines ?? [] }, m.entity ? open.filter((o) => o.entity === m.entity) : open);
    const already = alreadyIn({ party: m.party as string | null, amount: Number(m.amount), paid_on: m.paid_on as string | null, lines: m.lines ?? [] }, m.entity ? done.filter((d) => d.entity === m.entity) : done, m.entity ? open.filter((o) => o.entity === m.entity) : open);
    if (side === "out" && !picks.length && !already) return []; // a transfer to someone who is on no pending list: a refund, a salary, a transporter paid at once
    // which sheet it belongs on: where its invoices are, else the company the mail named, else the first
    const home = picks.find((p) => p.on)?.entity ?? m.entity ?? picks[0]?.entity ?? "SPF";
    if (home !== entity) return [];
    return [{ id: s(m.id), party: s(m.party), amount: Number(m.amount), day: sheetDay(m.paid_on), reference: (m.reference as string) ?? null, from: s(m.from_addr), subject: s(m.subject), entity: (m.entity as string) ?? null,
      mail: m.mailbox_id && m.gmail_thread_id ? `/mail/mailbox?${new URLSearchParams({ mb: s(m.mailbox_id), t: s(m.gmail_thread_id) })}` : null, said: m.lines ?? [], picks, already }];
  });
}
