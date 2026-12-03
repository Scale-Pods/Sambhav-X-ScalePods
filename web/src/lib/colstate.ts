// Column filters and sorting, the way Google Sheets has them, kept in the page address so paging, downloads and a shared link keep them.
// One parameter "cf" holds the filters as JSON, "sort" the column to sort by ("-" in front for largest / newest first).
// Plain code: used by the server (to filter) and by the browser (to build the address).

export type ColFilter = { v?: string[]; c?: string; a?: string; b?: string }; // values to keep, text it contains, from, to
export type ColState = { filters: Record<string, ColFilter>; sort: { col: string; desc: boolean } | null };
export type ColKind = "text" | "number" | "date";
export type ColValue = { v: string; n: number };

export const BLANK = "(blank)";
export const COL_RE = /^[a-z_][a-z0-9_]{0,60}$/;
export const EMPTY_STATE: ColState = { filters: {}, sort: null };

const one = (v: string | string[] | null | undefined) => (Array.isArray(v) ? v[0] : v ?? undefined);

export function readColState(sp: Record<string, string | string[] | undefined> | URLSearchParams): ColState {
  const get = (k: string) => (sp instanceof URLSearchParams ? sp.get(k) ?? undefined : one(sp[k]));
  const filters: Record<string, ColFilter> = {};
  const raw = get("cf");
  if (raw && raw.length <= 6000) {
    try {
      const j = JSON.parse(raw) as Record<string, ColFilter>;
      for (const [col, f] of Object.entries(j ?? {})) {
        if (!COL_RE.test(col) || !f || typeof f !== "object") continue;
        const clean: ColFilter = {};
        if (Array.isArray(f.v) && f.v.length) clean.v = f.v.filter((x) => typeof x === "string").map((x) => x.slice(0, 200)).slice(0, 300);
        if (typeof f.c === "string" && f.c.trim()) clean.c = f.c.trim().slice(0, 100);
        if (typeof f.a === "string" && f.a.trim()) clean.a = f.a.trim().slice(0, 30);
        if (typeof f.b === "string" && f.b.trim()) clean.b = f.b.trim().slice(0, 30);
        if (Object.keys(clean).length) filters[col] = clean;
      }
    } catch { /* a broken address just means no filters */ }
  }
  const s = get("sort");
  const sort = s && COL_RE.test(s.replace(/^-/, "")) ? { col: s.replace(/^-/, ""), desc: s.startsWith("-") } : null;
  return { filters, sort };
}

/** The address with this filter state written in (paging starts again at page 1). */
export function withColState(params: URLSearchParams, st: ColState): URLSearchParams {
  const p = new URLSearchParams(params);
  p.delete("page");
  if (Object.keys(st.filters).length) p.set("cf", JSON.stringify(st.filters)); else p.delete("cf");
  if (st.sort) p.set("sort", (st.sort.desc ? "-" : "") + st.sort.col); else p.delete("sort");
  return p;
}

export const isActive = (f: ColFilter | undefined) => !!f && (!!f.v?.length || !!f.c || !!f.a || !!f.b);

/** In-memory version for short lists that are not read page by page (the reminders list). */
export function filterRows<T>(rows: T[], st: ColState, get: Record<string, (r: T) => unknown>, kinds: Record<string, ColKind> = {}): T[] {
  const text = (v: unknown) => { const t = v == null ? "" : String(v).trim(); return t === "" ? BLANK : t; };
  let out = rows.filter((r) => Object.entries(st.filters).every(([col, f]) => {
    const g = get[col];
    if (!g) return true;
    const v = g(r);
    if (f.v?.length && !f.v.includes(text(v))) return false;
    if (f.c && !String(v ?? "").toLowerCase().includes(f.c.toLowerCase())) return false;
    const k = kinds[col] ?? "text";
    if (k !== "text" && (f.a || f.b)) {
      const x = k === "number" ? Number(v) : String(v ?? "").slice(0, 10);
      if (f.a && !(k === "number" ? Number(x) >= Number(f.a) : String(x) >= f.a)) return false;
      if (f.b && !(k === "number" ? Number(x) <= Number(f.b) : String(x) <= f.b)) return false;
    }
    return true;
  }));
  if (st.sort && get[st.sort.col]) {
    const g = get[st.sort.col], k = kinds[st.sort.col] ?? "text", dir = st.sort.desc ? -1 : 1;
    out = [...out].sort((x, y) => {
      const a = g(x), b = g(y);
      if (a == null || a === "") return 1;
      if (b == null || b === "") return -1;
      return (k === "number" ? Number(a) - Number(b) : String(a).localeCompare(String(b), "en-IN", { numeric: true })) * dir;
    });
  }
  return out;
}

/** The values of one column with how often each appears, for the filter menu (in-memory lists). Its own filter is left out, like Google Sheets. */
export function rowValues<T>(rows: T[], st: ColState, get: Record<string, (r: T) => unknown>, col: string, kinds: Record<string, ColKind> = {}): ColValue[] {
  const { [col]: _own, ...rest } = st.filters; void _own;
  const counts = new Map<string, number>();
  for (const r of filterRows(rows, { filters: rest, sort: null }, get, kinds)) {
    const t = get[col]?.(r);
    const key = t == null || String(t).trim() === "" ? BLANK : String(t).trim();
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return [...counts].map(([v, n]) => ({ v, n })).sort((a, b) => b.n - a.n || a.v.localeCompare(b.v)).slice(0, 300);
}
