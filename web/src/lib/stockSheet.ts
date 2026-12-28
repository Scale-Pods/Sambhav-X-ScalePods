import "server-only";
import { q } from "./db";

// The stock books laid out the way the sheets are: one tab per grade, one section per thickness, and in each section
// PURCHASE | SALES | BALANCE side by side. Everything is built from the checked ledger, so the balance is calculated from the rows
// and cannot drift from them (the sheets' balance blocks are typed by hand).

export type BookTab = { tab: string; lots: number; balance_kg: number };

/** The sheet tab a plate is shown in: the tab it came from, or for a plate made in the app (a mill mail) the tab where most plates of its grade in the same book sit. Needs the aliases l (lots) and r (its legacy_refs row, left-joined). */
export const TAB_SQL = `replace(coalesce(r.source_tab, (select r2.source_tab from public.lots l2 join public.legacy_refs r2 on r2.record_id = l2.id and r2.table_name = 'lots'
     where l2.stock_book_id = l.stock_book_id and l2.grade_id is not distinct from l.grade_id group by r2.source_tab order by count(*) desc limit 1)), ' AJ', ' A/J')`; // the first load wrote "GR 11 AJ" for the sheet's "GR 11 A/J": one tab, not two

export async function stockBookTabs(book: string): Promise<BookTab[]> {
  const rows = await q<{ tab: string; lots: string; kg: string }>(
    `select t.tab, count(distinct t.id) lots, coalesce(sum(bal.kg), 0) kg
     from (select l.id, l.lot_no, l.stock_book_id, ${TAB_SQL} tab from public.lots l left join public.legacy_refs r on r.record_id = l.id and r.table_name = 'lots') t
       join public.stock_books b on b.id = t.stock_book_id
       join (select lot_id, sum(weight_kg) kg from public.v_movements group by 1) bal on bal.lot_id = t.id
     where b.code = $1 and t.tab is not null group by t.tab order by min(t.lot_no)`, [book]);
  return rows.map((r) => ({ tab: r.tab, lots: Number(r.lots), balance_kg: Number(r.kg) }));
}

export type HlPlace = { book: string; tab: string; thk: number; rows: number };

/** Where the marked movements / plates sit in the books: the book and tab holding most of them, and the thickness of the first. Null when none is shown in a sheet. */
export async function locateHl(movements: number[], lotNos: number[]): Promise<HlPlace | null> {
  if (movements.length === 0 && lotNos.length === 0) return null;
  const rows = await q<{ book: string; tab: string; thk: string; n: string }>(
    `select b.code book, t.tab, t.thk, count(*) n
     from (select l.id, l.lot_no, l.stock_book_id, l.thickness_mm thk, ${TAB_SQL} tab from public.lots l left join public.legacy_refs r on r.record_id = l.id and r.table_name = 'lots') t
       join public.stock_books b on b.id = t.stock_book_id
     where t.tab is not null and (t.lot_no = any($1::bigint[]) or t.id in (select lot_id from public.stock_movements where seq = any($2::bigint[])))
     group by b.code, t.tab, t.thk order by count(*) desc, t.thk limit 1`, [lotNos, movements]);
  const r = rows[0];
  return r ? { book: r.book, tab: r.tab, thk: Number(r.thk), rows: Number(r.n) } : null;
}

export type PurchaseRow = {
  seq: number; lot_no: number; date: string | null; thk: number; wid: number | null; len: number | null; nos: number; wt: number;
  heat: string | null; plate: string | null; hsn: string | null; rate: number | null; links: { label: string; url: string }[];
  remark: string | null;
  by: string | null; on: string | null; // who added it in the app, and when (nothing for a row that came from the sheet)
};
export type SaleRow = {
  seq: number; lot_no: number; date: string; inv: string | null; vno: string | null; thk: number; wid: number | null; len: number | null; nos: number; wt: number;
  plot: string | null; ident: string | null; note: string | null; adjustment: boolean; by: string | null; on: string | null;
};
export type BalanceRow = { lot_no: number; plot: string | null; thk: number; wid: number | null; len: number | null; nos: number; wt: number; ident: string | null };
export type Section = { thk: number; purchases: PurchaseRow[]; sales: SaleRow[]; balance: BalanceRow[]; totals: { pur: number; sale: number; bal: number } };

type Raw = {
  lot_id: string; lot_no: string; thk: string; wid: string | null; len: string | null; heat_no: string | null; plate_no: string | null; hsn: string | null;
  rd: string | null; yard: string | null; raw: Record<string, string | null> | null;
  mtype: string | null; md: string | null; wt: string | null; pcs: string | null; note: string | null; seq: string | null; by_name: string | null; made: string | null;
};

const http = (u: string | null | undefined) => (u && /^https?:\/\//i.test(u) ? u : null);
const pick = (note: string | null, re: RegExp) => note?.match(re)?.[1]?.trim() ?? null;
/** The challan number of a sale: "V.NO T776" from the sheet, "Challan T839 (SAI)" from the app. The importer's "(added <date>)" is not part of it. */
const challanNo = (note: string | null) => (pick(note, /V\.NO ([^,;]+)/) ?? pick(note, /^Challan ([^ ,;]+)/))?.replace(/\s*\(added [^)]*\)/, "").replace(/^None$/, "") || null;
const clean = (s: string | null) => (s ? s.replace(/\.0$/, "") : s);

export async function stockSheetTab(book: string, tab: string, search: string) {
  const like = search ? `%${search.replace(/[\\%_]/g, (m) => "\\" + m)}%` : null;
  const rows = await q<Raw>(
    `select l.id lot_id, l.lot_no, l.thickness_mm thk, l.width_mm wid, l.length_mm len, l.heat_no, l.plate_no, l.hsn_code hsn, l.receipt_date::text rd,
            y.code yard, l.raw, m.movement_type::text mtype, m.movement_date::text md, m.weight_kg wt, m.pieces pcs, m.note, m.seq::text seq,
            s.full_name by_name, to_char(m.created_at at time zone 'Asia/Kolkata', 'DD-MM-YY HH24:MI') made
     from (select l.*, r.raw, ${TAB_SQL} tab from public.lots l left join public.legacy_refs r on r.record_id = l.id and r.table_name = 'lots') l
       join public.stock_books b on b.id = l.stock_book_id
       left join public.yards y on y.id = l.yard_id
       left join public.v_movements m on m.lot_id = l.id
       left join public.staff s on s.id = m.created_by
     where b.code = $1 and l.tab = $2 and ($3::text is null or l.heat_no ilike $3 or l.plate_no ilike $3)
     order by l.thickness_mm, l.lot_no, m.seq`, [book, tab, like]);

  const sections = new Map<number, Section>();
  const sec = (thk: number) => {
    let s = sections.get(thk);
    if (!s) { s = { thk, purchases: [], sales: [], balance: [], totals: { pur: 0, sale: 0, bal: 0 } }; sections.set(thk, s); }
    return s;
  };
  const lots = new Map<string, { thk: number; row: Raw; wt: number; pcs: number; bought: number }>();
  for (const r of rows) {
    if (r.mtype == null) continue; // a plate that was added by hand and removed again
    const thk = Number(r.thk);
    const s = sec(thk);
    const ident = r.plate_no ?? r.heat_no;
    let lot = lots.get(r.lot_id);
    if (!lot) { lot = { thk, row: r, wt: 0, pcs: 0, bought: 0 }; lots.set(r.lot_id, lot); }
    const wt = Number(r.wt), pcs = Number(r.pcs ?? 0);
    lot.wt += wt; lot.pcs += pcs;
    const dims = { thk, wid: r.wid == null ? null : Number(r.wid), len: r.len == null ? null : Number(r.len) };
    if (r.mtype === "receipt" || r.mtype === "opening_count") {
      const raw = r.raw ?? {};
      const links = [
        { label: "MTC", url: http(raw.link) }, { label: "TC", url: http(raw.tc_link) }, { label: "CON", url: http(raw.con_link) },
      ].filter((l): l is { label: string; url: string } => l.url != null);
      const rate = raw.rate_per_kg == null || raw.rate_per_kg === "" ? null : Number(raw.rate_per_kg);
      s.purchases.push({ seq: Number(r.seq), lot_no: Number(r.lot_no), date: r.md, ...dims, nos: pcs, wt, heat: r.heat_no, plate: r.plate_no, hsn: clean(r.hsn), rate: Number.isFinite(rate) ? rate : null, links, remark: pick(r.note, /remark: (.+)$/), by: r.by_name, on: r.made });
      s.totals.pur += wt; lot.bought += wt;
    } else {
      const buyer = pick(r.note, /buyer ([^,;]+)/);
      const sheetNote = pick(r.note, /(?:sheet note|remark): (.+)$/);
      s.sales.push({
        seq: Number(r.seq), lot_no: Number(r.lot_no), date: r.md ?? "", inv: clean(pick(r.note, /invoice ([^,;]+)/)), vno: challanNo(r.note), ...dims,
        nos: -pcs, wt: -wt, plot: pick(r.note, /plot ([^,;]+)/), ident, adjustment: r.mtype === "adjustment", by: r.by_name, on: r.made,
        note: r.mtype === "adjustment" ? (r.note ?? "Count adjustment") : [buyer, sheetNote].filter(Boolean).join(" · ") || null,
      });
      s.totals.sale += -wt;
    }
  }
  for (const { thk, row, wt, pcs, bought } of lots.values()) {
    sec(thk).totals.bal += wt; // bought less sold, so the total always agrees with the two beside it
    // every piece sold and only a weighing difference left (up to 5%): the plate is finished
    if (pcs > 0 || wt > Math.max(0.5, bought * 0.05)) {
      sec(thk).balance.push({ lot_no: Number(row.lot_no), plot: row.yard, thk, wid: row.wid == null ? null : Number(row.wid), len: row.len == null ? null : Number(row.len), nos: pcs, wt, ident: row.plate_no ?? row.heat_no });
    }
  }
  const out = [...sections.values()].sort((a, b) => a.thk - b.thk);
  for (const s of out) s.sales.sort((a, b) => a.date.localeCompare(b.date) || a.lot_no - b.lot_no);
  return {
    sections: out,
    totals: out.reduce((t, s) => ({ pur: t.pur + s.totals.pur, sale: t.sale + s.totals.sale, bal: t.bal + s.totals.bal }), { pur: 0, sale: 0, bal: 0 }),
  };
}
