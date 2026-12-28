import "server-only";
import { q } from "./db";

// Stock typed in by hand (migration 20261231170000_stock_by_hand): what the form needs, and the list of what was added.

export type StockTab = { book: string; tab: string; grade: string };
export const stockTabs = () => q<StockTab>(`select book, tab, grade from public.stock_tabs()`);

export type PlateChoice = { id: string; lot_no: number; ident: string; heat: string | null; grade: string; book: string; size: string; pcs: number; kg: number; plot: string | null };
const CHOICE = `select l.id, l.lot_no::int lot_no, coalesce(l.plate_no, l.heat_no, 'plate ' || l.lot_no) ident, case when l.plate_no is not null then l.heat_no end heat, coalesce(g.code, l.grade_raw) grade, b.code book,
    concat_ws(' × ', l.thickness_mm::float8, l.width_mm::float8, l.length_mm::float8) size, l.balance_pieces pcs, l.balance_kg::float8 kg, y.code plot
  from public.v_lots_current l join public.stock_books b on b.id = l.stock_book_id left join public.grades g on g.id = l.grade_id left join public.yards y on y.id = l.yard_id`;
const LEFT = `(l.balance_kg > 0.5 or l.balance_pieces > 0)`;

/** Plates that still have something left, by heat or plate number (spaces and dashes do not matter). */
export async function findPlates(term: string): Promise<PlateChoice[]> {
  const t = term.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 40);
  if (t.length < 3) return [];
  return q<PlateChoice>(`${CHOICE} where ${LEFT} and (app.norm_text(l.plate_no) like '%' || $1 || '%' or app.norm_text(l.heat_no) like '%' || $1 || '%')
    order by (app.norm_text(coalesce(l.plate_no, l.heat_no)) = $1) desc, l.receipt_date desc, l.lot_no desc limit 12`, [t]);
}
export async function plateChoice(lotNo: number): Promise<PlateChoice | null> {
  return (await q<PlateChoice>(`${CHOICE} where l.lot_no = $1 and ${LEFT}`, [lotNo]))[0] ?? null;
}

export type StockEntry = {
  id: string; seq: string; kind: "receipt" | "sale"; on: string; lot_no: number; ident: string; grade: string; size: string; book: string; pcs: number; kg: number; note: string;
  by_name: string | null; mine: boolean; fresh: boolean; created_at: string; removed_by: string | null; removed_at: string | null;
};
const PAGE = 50;

/** Everything typed in by hand, newest first. An entry that was removed stays in the list, with who removed it. */
export async function stockEntries(page: number, who?: string) {
  const rows = await q<StockEntry & { total: string }>(
    `select m.id, m.seq::text seq, m.movement_type::text kind, m.movement_date::text "on", l.lot_no::int lot_no, coalesce(l.plate_no, l.heat_no, '') ident, coalesce(g.code, l.grade_raw) grade,
            concat_ws(' × ', l.thickness_mm::float8, l.width_mm::float8, l.length_mm::float8) size, b.code book, abs(m.pieces) pcs, abs(m.weight_kg)::float8 kg, coalesce(m.note, '') note,
            s.full_name by_name, coalesce(m.created_by = app.my_staff_id(), false) mine, m.created_at > now() - interval '10 minutes' fresh, m.created_at, rs.full_name removed_by, r.created_at removed_at, count(*) over () total
       from public.stock_movements m join public.lots l on l.id = m.lot_id join public.stock_books b on b.id = l.stock_book_id left join public.grades g on g.id = l.grade_id
       left join public.staff s on s.id = m.created_by left join public.stock_movements r on r.reverses_movement_id = m.id left join public.staff rs on rs.id = r.created_by
      where m.by_hand and ($1::text is null or s.full_name = $1)
        -- a removal that was undone wrote the entry again: show that one, not the pair before it
        and not (r.id is not null and exists (select 1 from public.stock_movements a where a.lot_id = m.lot_id and a.by_hand and a.movement_type = m.movement_type and a.created_at = m.created_at and a.seq > m.seq))
      order by m.created_at desc, m.seq desc limit ${PAGE} offset $2`, [who || null, (Math.max(1, page) - 1) * PAGE]);
  const total = Number(rows[0]?.total ?? 0);
  return { rows, total, pages: Math.max(1, Math.ceil(total / PAGE)) };
}
/** "Added by hand: sale, invoice 9, V.NO T9; remark: x" -> "invoice 9, V.NO T9; remark: x" */
export const entryDetails = (note: string) => note.replace(/^Added by hand: (purchase|sale),?\s*/, "").replace(/^;\s*/, "").replace(/V\.NO /, "challan ");
