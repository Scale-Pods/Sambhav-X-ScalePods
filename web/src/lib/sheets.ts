import "server-only";
import { q, qTx } from "./db";
import { BLANK, type ColState, type ColValue } from "./colstate";

// The live, read-only copy of the client's Google Sheets (filled once a day and on request by tools/sync/sheets_sync.py).
// Row-level security lets administrators read it; everyone else gets nothing back.

export type SheetTabMeta = { title: string; hidden: boolean };
export type SheetSource = {
  key: string;
  name: string;
  spreadsheet_id: string;
  active: boolean;
  tabs: SheetTabMeta[] | null;
  last_synced_at: string | null;
  last_modified_at: string | null;
  last_error: string | null;
  rows: number;
};
export type SheetRow = { row_no: number; cells: string[]; links: Record<string, string> | null };

export async function sheetSources() {
  return q<SheetSource>(`
    select s.key, s.name, s.spreadsheet_id, s.active, s.tabs, s.last_synced_at, s.last_modified_at, s.last_error,
           coalesce(r.n, 0)::int rows
    from public.sheet_sources s
    left join (select source_key, sum(all_rows) n from public.v_sheet_tab_meta group by 1) r on r.source_key = s.key
    order by s.active desc, s.name`);
}

export async function sheetSource(key: string) {
  const rows = await q<SheetSource>(`
    select s.key, s.name, s.spreadsheet_id, s.active, s.tabs, s.last_synced_at, s.last_modified_at, s.last_error, 0 rows
    from public.sheet_sources s where s.key = $1`, [key]);
  return rows[0] ?? null;
}

/** Row counts per tab, for the tab bar (worked out at each sync, migration 23). */
export async function tabCounts(key: string) {
  const rows = await q<{ tab: string; n: number }>(`select tab, all_rows n from public.v_sheet_tab_meta where source_key = $1`, [key]);
  return Object.fromEntries(rows.map((r) => [r.tab, r.n])) as Record<string, number>;
}

const PAGE = 100;

export type TabData = { header: SheetRow | null; frozen: SheetRow[]; rows: SheetRow[]; total: number; page: number; pages: number; size: number; width: number };

/**
 * One tab, the way the sheet shows it. The header row and the frozen rows above it (group labels such as "Client Details") come from the
 * per-tab facts worked out at each sync; the rows follow in sheet order, a page at a time. `search` matches any cell.
 * Everything is read in one transaction, so a tab costs two quick queries (three when searching or filtering).
 */
export async function sheetTab(key: string, tab: string, page: number, search: string, st?: ColState, keep?: DispatchRows): Promise<TabData> {
  return sheetTabImpl(key, tab, page, search, st, keep);
}

/**
 * Which rows of the Dispatch FMS "Dispatch" tab to read: those of the orders in All orders (not archived), or every row that holds an order.
 * The tab's hundreds of empty rows with only an unticked box are left out either way.
 */
export type DispatchRows = "current" | "filled";
const DISPATCH_ROWS: Record<DispatchRows, string> = {
  current: "btrim(cells->>2) || '|' || app.party_key(cells->>7) in (select order_key from public.v_orders)",
  filled: "btrim(coalesce(cells->>2, '')) <> ''",
};

// Column filters on a sheet copy. A column is "c" + its position (c0 = column A). The cells are text, so a number filter reads a cell as a number
// only when it looks like one (commas allowed).
const NUM = (i: number) => `(case when btrim(cells->>${i}) ~ '^-?[0-9][0-9,]*(\\.[0-9]+)?$' then replace(btrim(cells->>${i}), ',', '')::numeric end)`;
const colIndex = (c: string) => (/^c\d{1,3}$/.test(c) ? Number(c.slice(1)) : null);

function sheetFilters(st: ColState | undefined, params: unknown[], except?: string): string {
  if (!st) return "true";
  const p = (v: unknown) => { params.push(v); return `$${params.length}`; };
  const parts: string[] = [];
  for (const [col, f] of Object.entries(st.filters)) {
    const i = colIndex(col);
    if (i == null || col === except) continue;
    if (f.v?.length) parts.push(`coalesce(nullif(btrim(cells->>${i}), ''), '${BLANK}') = any(${p(f.v)}::text[])`);
    if (f.c) parts.push(`cells->>${i} ilike ${p(`%${f.c.replace(/[\\%_]/g, (m) => "\\" + m)}%`)}`);
    if (f.a && Number.isFinite(Number(f.a))) parts.push(`${NUM(i)} >= ${p(Number(f.a))}::numeric`);
    if (f.b && Number.isFinite(Number(f.b))) parts.push(`${NUM(i)} <= ${p(Number(f.b))}::numeric`);
  }
  return parts.length ? parts.join(" and ") : "true";
}

/** The values of one column of a tab with how often each appears, under the tab's other filters and search (for the column's filter menu). */
export async function sheetValues(key: string, tab: string, col: string, search: string, st: ColState | undefined): Promise<ColValue[]> {
  const i = colIndex(col);
  if (i == null) return [];
  return qTx(async (q) => {
    const [m] = await q<{ header_row: number | null }>(`select header_row from public.v_sheet_tab_meta where source_key = $1 and tab = $2`, [key, tab]);
    if (!m) return [];
    const params: unknown[] = [key, tab, m.header_row ?? 0, search ? `%${search.replace(/[\\%_]/g, (c) => "\\" + c)}%` : null];
    const where = sheetFilters(st, params, col);
    return q<ColValue>(`select coalesce(nullif(btrim(cells->>${i}), ''), '${BLANK}') v, count(*)::int n from public.sheet_rows
      where source_key = $1 and tab = $2 and deleted_at is null and row_no > $3 and ($4::text is null or cells::text ilike $4) and ${where}
      group by 1 order by 2 desc, 1 limit 300`, params);
  });
}

async function sheetTabImpl(key: string, tab: string, page: number, search: string, st?: ColState, keep?: DispatchRows): Promise<TabData> {
  return qTx(async (q) => {
    const [m] = await q<{ header_row: number | null; frozen: SheetRow[]; total: number; width: number }>(
      `select header_row, frozen, total, width from public.v_sheet_tab_meta where source_key = $1 and tab = $2`, [key, tab]);
    if (!m) return { header: null, frozen: [], rows: [], total: 0, page: 1, pages: 1, size: PAGE, width: 1 };
    const after = m.header_row ?? 0;
    const like = search ? `%${search.replace(/[\\%_]/g, (c) => "\\" + c)}%` : null;
    let total = m.total;
    const params: unknown[] = [key, tab, after, like];
    const chosen = sheetFilters(st, params);
    const filtered = keep ? (chosen === "true" ? DISPATCH_ROWS[keep] : `${chosen} and ${DISPATCH_ROWS[keep]}`) : chosen;
    const si = st?.sort ? colIndex(st.sort.col) : null;
    const dir = st?.sort?.desc ? "desc" : "asc";
    const order = si == null ? "row_no" : `${NUM(si)} ${dir} nulls last, nullif(btrim(cells->>${si}), '') ${dir} nulls last, row_no`;
    if (like || filtered !== "true") {
      const [s] = await q<{ total: number }>(
        `select count(*)::int total from public.sheet_rows where source_key = $1 and tab = $2 and deleted_at is null and row_no > $3 and ($4::text is null or cells::text ilike $4) and ${filtered}`, params);
      total = s.total;
    }
    const pages = Math.max(1, Math.ceil(total / PAGE));
    const p = Math.max(1, Math.min(page, pages));
    const rows = await q<SheetRow>(
      `select row_no, cells, links from public.sheet_rows
       where source_key = $1 and tab = $2 and deleted_at is null and row_no > $3 and ($4::text is null or cells::text ilike $4) and ${filtered}
       order by ${order} limit ${PAGE} offset ${(p - 1) * PAGE}`,
      params);
    const header = m.header_row == null ? null : (m.frozen.find((r) => r.row_no === m.header_row) ?? null);
    return { header, frozen: m.frozen, rows, total, page: p, pages, size: PAGE, width: Math.max(m.width, 1) };
  });
}
