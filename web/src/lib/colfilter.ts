import "server-only";
import { q } from "./db";
import { BLANK, type ColFilter, type ColState, type ColValue } from "./colstate";

// Column filters applied in the database, so they cover every row and not only the page on screen. A column is used only if it really is a column of
// the view being read (checked against the database's own list), so nothing typed into the address can reach the query as code.

type Kind = "number" | "date" | "text" | "bool";
const known = new Map<string, Map<string, Kind>>();

export async function viewColumns(view: string): Promise<Map<string, Kind>> {
  const hit = known.get(view);
  if (hit) return hit;
  const rows = await q<{ c: string; t: string }>(`select column_name c, data_type t from information_schema.columns where table_schema = 'public' and table_name = $1`, [view]);
  const map = new Map<string, Kind>(rows.map((r) => [r.c, /int|numeric|double|real/.test(r.t) ? "number" : /date|timestamp/.test(r.t) ? "date" : r.t === "boolean" ? "bool" : "text"]));
  if (map.size) known.set(view, map);
  return map;
}

type Where = { p: (v: unknown) => string; and: (c: string) => void };
const ident = (c: string) => `"${c}"`;
const shown = (c: string) => `coalesce(nullif(btrim(${ident(c)}::text), ''), '${BLANK}')`;

export async function applyColFilters(w: Where, view: string, filters: Record<string, ColFilter>, except?: string) {
  const cols = await viewColumns(view);
  for (const [col, f] of Object.entries(filters)) {
    const kind = cols.get(col);
    if (!kind || col === except) continue;
    if (f.v?.length) w.and(`${shown(col)} = any(${w.p(f.v)}::text[])`);
    if (f.c) w.and(`${ident(col)}::text ilike ${w.p(`%${f.c.replace(/[\\%_]/g, (m) => "\\" + m)}%`)}`);
    if (kind === "number") {
      if (f.a && Number.isFinite(Number(f.a))) w.and(`${ident(col)} >= ${w.p(Number(f.a))}::numeric`);
      if (f.b && Number.isFinite(Number(f.b))) w.and(`${ident(col)} <= ${w.p(Number(f.b))}::numeric`);
    } else if (kind === "date") {
      if (f.a && /^\d{4}-\d{2}-\d{2}$/.test(f.a)) w.and(`${ident(col)}::date >= ${w.p(f.a)}::date`);
      if (f.b && /^\d{4}-\d{2}-\d{2}$/.test(f.b)) w.and(`${ident(col)}::date <= ${w.p(f.b)}::date`);
    }
  }
}

export async function sortOrder(view: string, sort: ColState["sort"], fallback: string): Promise<string> {
  if (!sort || !(await viewColumns(view)).has(sort.col)) return fallback;
  return `${ident(sort.col)} ${sort.desc ? "desc" : "asc"} nulls last, ${fallback}`;
}

/** The values of one column under the other filters, with how often each appears (for the filter menu). */
export async function columnValues(view: string, w: Where & { sql: string; params: unknown[] }, st: ColState | undefined, col: string): Promise<ColValue[]> {
  const kind = (await viewColumns(view)).get(col);
  if (!kind) return [];
  if (st) await applyColFilters(w, view, st.filters, col);
  // dates are listed by day, so a timestamp column does not give one entry per second
  const val = kind === "date" ? `coalesce(${ident(col)}::date::text, '${BLANK}')` : shown(col);
  const rows = await q<{ v: string; n: number }>(`select ${val} v, count(*)::int n from public.${view} where ${w.sql} group by 1 order by 2 desc, 1 limit 300`, w.params);
  return rows;
}
