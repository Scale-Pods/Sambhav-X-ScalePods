"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { ArrowDownWideNarrow, ArrowUpNarrowWide, ChevronDown, Filter, Loader2, Search, X } from "lucide-react";
import { BLANK, isActive, readColState, withColState, type ColFilter, type ColKind, type ColState, type ColValue } from "@/lib/colstate";

const SORT_WORDS: Record<ColKind, [string, string]> = { text: ["A → Z", "Z → A"], number: ["Smallest first", "Largest first"], date: ["Oldest first", "Newest first"] };

/**
 * A column header with a menu like Google Sheets: sort, tick the values to keep (with a search box), "contains", and from / to for numbers and dates.
 * The filters live in the page address. `list` names the list for the server to read values from; `values` gives them directly for a short list.
 * A screen that keeps its own state (the sheet view) passes `state` and `onChange` instead, and `valuesUrl` to read the values from.
 */
export function ColumnMenu({ col, label, kind = "text", list, values: given, right, state: own, onChange, valuesUrl }: {
  col: string; label: string; kind?: ColKind; list?: string; values?: ColValue[]; right?: boolean;
  state?: ColState; onChange?: (st: ColState) => void; valuesUrl?: string;
}) {
  const router = useRouter(), path = usePathname(), params = useSearchParams();
  const fromUrl = useMemo(() => readColState(new URLSearchParams(params.toString())), [params]);
  const state = own ?? fromUrl;
  const mine = state.filters[col];
  const sorted = state.sort?.col === col ? (state.sort.desc ? "desc" : "asc") : null;
  const [open, setOpen] = useState(false);
  const [values, setValues] = useState<ColValue[] | null>(given ?? null);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const [find, setFind] = useState("");
  const [picked, setPicked] = useState<Set<string> | null>(null); // null: every value
  const [contains, setContains] = useState(""); const [from, setFrom] = useState(""); const [to, setTo] = useState("");
  const box = useRef<HTMLDivElement>(null);

  // close on a click elsewhere or Escape
  useEffect(() => {
    if (!open) return;
    const away = (e: Event) => { if (box.current && !box.current.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", away); document.addEventListener("touchstart", away, { passive: true }); document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("mousedown", away); document.removeEventListener("touchstart", away); document.removeEventListener("keydown", esc); };
  }, [open]);

  function openMenu() {
    setOpen(true); setFind(""); setFailed(false);
    setPicked(mine?.v?.length ? new Set(mine.v) : null);
    setContains(mine?.c ?? ""); setFrom(mine?.a ?? ""); setTo(mine?.b ?? "");
    if (given) { setValues(given); return; }
    if (!list && !valuesUrl) return;
    setLoading(true);
    const q = new URLSearchParams(params.toString()); if (list) q.set("list", list); q.set("col", col);
    fetch(valuesUrl ?? `/api/colvalues?${q}`).then((r) => (r.ok ? r.json() : Promise.reject())).then((j: { values: ColValue[] }) => setValues(j.values))
      .catch(() => setFailed(true)).finally(() => setLoading(false));
  }

  /** Change this column's filter and/or the sort; a key left out is kept as it is. */
  function go(change: { filter?: ColFilter | null; sort?: typeof state.sort }) {
    const filters = { ...state.filters };
    if ("filter" in change) { if (change.filter && isActive(change.filter)) filters[col] = change.filter; else delete filters[col]; }
    const st: ColState = { filters, sort: "sort" in change ? change.sort ?? null : state.sort };
    setOpen(false);
    if (onChange) { onChange(st); return; }
    router.push(`${path}?${withColState(new URLSearchParams(params.toString()), st)}`, { scroll: false });
  }
  const apply = () => go({ filter: { v: picked ? [...picked] : undefined, c: contains || undefined, a: from || undefined, b: to || undefined } });

  const shown = (values ?? []).filter((x) => !find || x.v.toLowerCase().includes(find.toLowerCase()));
  const all = values ?? [];
  const isOn = (v: string) => !picked || picked.has(v);
  const toggle = (v: string) => {
    const s = new Set(picked ?? all.map((x) => x.v));
    if (s.has(v)) s.delete(v); else s.add(v);
    setPicked(s.size === all.length ? null : s);
  };
  const label_ = (v: string) => (v === BLANK ? "(blank)" : kind === "date" && /^\d{4}-\d{2}-\d{2}/.test(v) ? new Date(v.slice(0, 10) + "T00:00:00Z").toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric", timeZone: "UTC" }) : v);
  const active = isActive(mine);
  const field = "w-full rounded border border-line bg-field px-2 py-1 text-[0.82rem] max-sm:py-2";

  return (
    <div ref={box} className={"relative inline-flex " + (right ? "justify-end" : "")}>
      <button type="button" onClick={() => (open ? setOpen(false) : openMenu())} aria-haspopup="dialog" aria-expanded={open}
        className={"inline-flex items-center gap-1 rounded px-1 -mx-1 text-left hover:bg-line/40 max-sm:min-h-9 " + (active || sorted ? "text-brand" : "")}>
        <span>{label}</span>
        {sorted === "asc" && <ArrowUpNarrowWide className="h-3.5 w-3.5 shrink-0" />}
        {sorted === "desc" && <ArrowDownWideNarrow className="h-3.5 w-3.5 shrink-0" />}
        {active ? <Filter className="h-3.5 w-3.5 shrink-0 fill-current" /> : <ChevronDown className="h-3.5 w-3.5 shrink-0 opacity-50" />}
      </button>
      {open && (
        <div role="dialog" aria-label={`Filter ${label}`} className={"absolute top-full z-40 mt-1 w-72 rounded-lg border border-line bg-card p-3 text-[0.84rem] font-normal normal-case tracking-normal text-ink shadow-lg max-sm:fixed max-sm:inset-x-3 max-sm:bottom-3 max-sm:top-auto max-sm:z-[70] max-sm:mt-0 max-sm:max-h-[85dvh] max-sm:w-auto max-sm:overflow-y-auto max-sm:shadow-[0_0_0_100vmax_rgba(0,0,0,0.45)] " + (right ? "right-0" : "left-0")}>
          <div className="grid grid-cols-2 gap-1.5">
            {(["asc", "desc"] as const).map((d, i) => (
              <button key={d} type="button" onClick={() => go({ sort: sorted === d ? null : { col, desc: d === "desc" } })}
                className={"inline-flex items-center justify-center gap-1 rounded border px-2 py-1 font-medium " + (sorted === d ? "border-brand bg-brand-soft text-brand" : "border-line hover:bg-surface")}>
                {d === "asc" ? <ArrowUpNarrowWide className="h-3.5 w-3.5" /> : <ArrowDownWideNarrow className="h-3.5 w-3.5" />}{SORT_WORDS[kind][i]}
              </button>
            ))}
          </div>

          {kind !== "text" && (
            <div className="mt-3 grid grid-cols-2 gap-1.5">
              <label className="text-[0.75rem] text-muted">From<input type={kind === "date" ? "date" : "number"} value={from} onChange={(e) => setFrom(e.target.value)} className={field + " mt-0.5"} /></label>
              <label className="text-[0.75rem] text-muted">To<input type={kind === "date" ? "date" : "number"} value={to} onChange={(e) => setTo(e.target.value)} className={field + " mt-0.5"} /></label>
            </div>
          )}
          {kind === "text" && (
            <label className="mt-3 block text-[0.75rem] text-muted">Contains<input value={contains} onChange={(e) => setContains(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") apply(); }} className={field + " mt-0.5"} /></label>
          )}

          <div className="mt-3">
            <div className="mb-1 flex items-center justify-between text-[0.75rem] text-muted">
              <span>Values</span>
              <span className="flex gap-2">
                <button type="button" onClick={() => setPicked(null)} className="hover:text-ink">Select all</button>
                <button type="button" onClick={() => setPicked(new Set())} className="hover:text-ink">Clear</button>
              </span>
            </div>
            <div className="relative mb-1">
              <Search className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted" />
              <input value={find} onChange={(e) => setFind(e.target.value)} placeholder="Find a value" className={field + " pl-7"} />
            </div>
            <div className="max-h-52 overflow-y-auto rounded border border-line">
              {loading && <p className="flex items-center gap-2 p-3 text-muted"><Loader2 className="h-3.5 w-3.5 animate-spin" />Loading…</p>}
              {failed && <p className="p-3 text-bad">The values could not be loaded.</p>}
              {!loading && !failed && shown.map((x) => (
                <label key={x.v} className="flex cursor-pointer items-center gap-2 px-2 py-1 hover:bg-surface">
                  <input type="checkbox" checked={isOn(x.v)} onChange={() => toggle(x.v)} />
                  <span className={"min-w-0 flex-1 truncate " + (x.v === BLANK ? "italic text-muted" : "")} title={x.v}>{label_(x.v)}</span>
                  <span className="text-[0.72rem] text-muted">{x.n.toLocaleString("en-IN")}</span>
                </label>
              ))}
              {!loading && !failed && values && shown.length === 0 && <p className="p-3 text-muted">No values.</p>}
            </div>
            {values && values.length >= 300 && <p className="mt-1 text-[0.72rem] text-muted">The 300 most common values are listed; use Contains for the rest.</p>}
          </div>

          <div className="mt-3 flex items-center justify-between gap-2">
            <button type="button" onClick={() => go({ filter: null })} disabled={!active} className="inline-flex items-center gap-1 text-[0.8rem] text-muted hover:text-ink disabled:opacity-40"><X className="h-3.5 w-3.5" />Remove filter</button>
            <button type="button" onClick={apply} disabled={picked !== null && picked.size === 0} className="rounded-md bg-brand px-3 py-1 text-[0.82rem] font-semibold text-white hover:bg-brand-dark disabled:opacity-50">OK</button>
          </div>
        </div>
      )}
    </div>
  );
}

/** "3 filters on · Clear all" above a list, when any column filter or sort is on. */
export function ActiveFilters({ labels }: { labels: Record<string, string> }) {
  const router = useRouter(), path = usePathname(), params = useSearchParams();
  const st = readColState(new URLSearchParams(params.toString()));
  const on = Object.keys(st.filters).filter((k) => isActive(st.filters[k]));
  if (!on.length && !st.sort) return null;
  const clear = () => router.push(`${path}?${withColState(new URLSearchParams(params.toString()), { filters: {}, sort: null })}`, { scroll: false });
  return (
    <div className="flex flex-wrap items-center gap-2 border-b border-line bg-brand-soft/40 px-4 py-2 text-[0.82rem]">
      <Filter className="h-3.5 w-3.5 text-brand" />
      {on.length > 0 && <span>Filtered by {on.map((k) => labels[k] ?? k).join(", ")}</span>}
      {st.sort && <span className="text-muted">· sorted by {labels[st.sort.col] ?? st.sort.col}{st.sort.desc ? " (descending)" : ""}</span>}
      <button type="button" onClick={clear} className="ml-auto inline-flex items-center gap-1 font-semibold text-brand hover:underline"><X className="h-3.5 w-3.5" />Clear all</button>
    </div>
  );
}
