import { Th } from "@/components/ui";
import Link from "next/link";
import type { ReactNode } from "react";
import { ChevronLeft, ChevronRight, Download, FileText } from "lucide-react";
import { td } from "./ui";
import { isoDay } from "@/lib/money";
import { ActiveFilters, ColumnMenu } from "./ColumnMenu";
import { Tick } from "./archive/Selection";
import type { Item } from "@/lib/archive/types";
import type { ColKind, ColValue } from "@/lib/colstate";

/** One column. `key` is the field it shows (a column of the list's view): with it, the header gets the filter and sort menu. `kind` says how to sort and filter it. */
export type Col<T> = {
  label: string; right?: boolean; info?: ReactNode | false; cell: (r: T) => ReactNode; nowrap?: boolean; key?: string; kind?: ColKind;
  /** In the table this column has no column of its own: it is written below the one with this label, so a long register fits a laptop. `tag` names the value there. */
  under?: string; tag?: string;
  /** The heading of a column that has others below it, when they have no sort menus of their own to say what they are. */
  group?: string;
};

const day = (v: unknown) => {
  const iso = isoDay(v);
  return iso ? new Date(iso + "T00:00:00Z").toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "2-digit", timeZone: "UTC" }) : "";
};
export { day };

/**
 * A plain, dense register: one row per entry, numbers right-aligned. It fits the width of the screen (text wraps, nothing scrolls sideways);
 * on smaller screens each row becomes a card. With `list` (the list's name for the server) or `values` (for a short list filtered in memory),
 * every column that has a `key` gets a Google-Sheets-style menu to sort and filter it.
 */
export function PayTable<T>({ cols, rows, empty = "Nothing matches.", list, values, wholeWords, pick, late }: { cols: Col<T>[]; rows: T[]; empty?: string; list?: string; values?: Record<string, ColValue[]>; wholeWords?: boolean; pick?: (r: T) => Item; late?: boolean }) {
  const menus = Boolean(list || values);
  const wide = cols.length > 9;
  // `late`: keep the cards until 1280px, for a register that keeps its words whole and so needs more room
  const onlyCards = late ? "xl:hidden" : wide ? "lg:hidden" : "sm:hidden";
  const onlyTable = late ? "hidden xl:table" : wide ? "hidden lg:table" : "hidden sm:table";
  const cell = wide ? "px-2.5 py-2 text-[0.86rem]" : td;
  const head = (c: Col<T>) => (menus && c.key ? <ColumnMenu col={c.key} label={c.label} kind={c.kind} list={list} values={values?.[c.key]} right={c.right} /> : c.label);
  const labels = Object.fromEntries(cols.filter((c) => c.key).map((c) => [c.key!, c.label]));
  const first = cols[0];
  const below = (host: Col<T>) => cols.filter((c) => c.under === host.label);
  const shown = cols.filter((c) => !c.under); // the table's own columns; the cards on a phone list every one
  const stacked = (r: T, host: Col<T>) => below(host).map((u) => {
    const v = u.cell(r);
    return v === null || v === undefined || v === false || v === "" ? null : (
      <div key={u.label} className={"mt-0.5 text-[0.82rem] text-muted empty:hidden" + (u.right ? " whitespace-nowrap" : "")}>{u.tag && <span className="mr-1">{u.tag}</span>}{v}</div>
    );
  });
  return (
    <div>
      {menus && <ActiveFilters labels={labels} />}
      {menus && Object.keys(labels).length > 0 && (
        <details className={onlyCards + " border-b border-line px-4 py-2 text-[0.85rem]"}>
          <summary className="cursor-pointer select-none py-1 font-semibold text-brand">Filter and sort</summary>
          <div className="mt-2 flex flex-wrap gap-x-5 gap-y-2 pb-1 text-[0.8rem] font-semibold uppercase tracking-wider text-muted">
            {cols.filter((c) => c.key).map((c) => <span key={c.key}>{head(c)}</span>)}
          </div>
        </details>
      )}
      {/* cards below the width where a table of this many columns would have to scroll */}
      <div className={onlyCards + " divide-y divide-line"}>
        {rows.length === 0 && <p className="px-5 py-10 text-center text-muted">{empty}</p>}
        {rows.map((r, i) => (
          <div key={i} className="space-y-1.5 px-4 py-3">
            <div className="font-semibold [overflow-wrap:anywhere]">{pick && <Tick item={pick(r)} />}{first.cell(r)}</div>
            <dl className="grid grid-cols-[minmax(6.5rem,auto)_1fr] gap-x-3 gap-y-1 text-[0.86rem]">
              {cols.slice(1).filter((c) => c.label).map((c) => (
                <div key={c.label} className="contents"><dt className="text-muted">{c.label}</dt><dd className="min-w-0 [overflow-wrap:anywhere]">{c.cell(r)}</dd></div>
              ))}
            </dl>
          </div>
        ))}
      </div>
      <table className={onlyTable + " w-full" + (wholeWords ? " whole-words" : "")}>
        <thead className="border-b border-line bg-surface/60">
          <tr>{shown.map((c) => (
            <Th key={c.label} right={c.right} info={c.info} term={c.label} className={wide ? "px-2.5" : ""}
              below={below(c).filter((u) => u.key).map((u) => <span key={u.label} className="mt-1.5 block">{head(u)}</span>)}>{c.group ?? head(c)}</Th>
          ))}</tr>
        </thead>
        <tbody className="divide-y divide-line">
          {rows.length === 0 && <tr><td colSpan={shown.length} className="px-5 py-10 text-center text-muted">{empty}</td></tr>}
          {rows.map((r, i) => (
            <tr key={i} className="hover:bg-surface/60">
              {shown.map((c, j) => <td key={c.label} className={cell + (c.right ? " num whitespace-nowrap text-right" : "") + (c.nowrap === true || c.kind === "date" ? " whitespace-nowrap" : " [overflow-wrap:anywhere]")}>{j === 0 && pick && <Tick item={pick(r)} />}{c.cell(r)}{stacked(r, c)}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** "Open" link to the invoice file: in Drive for the sheet's rows, or the file attached to an entry made here. */
export function FileLink({ url }: { url: string | null | undefined }) {
  if (!url || !/^(https?:\/\/|\/api\/payments\/file\/)/i.test(url)) return null;
  return <a href={url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-medium text-brand hover:underline"><FileText className="h-3.5 w-3.5" /> Open</a>;
}

/** Row count, total, paging and the CSV link under a register. */
export function ListFooter({ total, sum, sumLabel, page, pages, size, hrefFor, exportHref, format }: {
  total: number; sum?: number; sumLabel?: string; page: number; pages: number; size: number; hrefFor: (page: number) => string; exportHref?: string; format: (n: number) => string;
}) {
  const first = total === 0 ? 0 : (page - 1) * size + 1;
  const last = Math.min(total, page * size);
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line px-4 py-3 text-[0.85rem] text-muted sm:px-5">
      <span>
        {total === 0 ? "No rows" : `${first.toLocaleString("en-IN")}–${last.toLocaleString("en-IN")} of ${total.toLocaleString("en-IN")}`}
        {sum != null && total > 0 && <> · <span className="font-semibold text-ink">{sumLabel ?? "Total"} {format(sum)}</span></>}
      </span>
      <span className="flex items-center gap-3">
        {exportHref && <a href={exportHref} className="flex items-center gap-1.5 rounded-md border border-line bg-field px-2.5 py-1 font-medium hover:text-ink"><Download className="h-3.5 w-3.5" /> CSV</a>}
        {pages > 1 && (
          <span className="flex items-center gap-1">
            {page > 1 ? <Link href={hrefFor(page - 1)} className="rounded p-1 hover:bg-surface hover:text-ink max-sm:p-2.5" aria-label="Previous"><ChevronLeft className="h-4 w-4" /></Link> : <span className="p-1 opacity-30 max-sm:p-2.5"><ChevronLeft className="h-4 w-4" /></span>}
            <span className="num">Page {page} of {pages}</span>
            {page < pages ? <Link href={hrefFor(page + 1)} className="rounded p-1 hover:bg-surface hover:text-ink max-sm:p-2.5" aria-label="Next"><ChevronRight className="h-4 w-4" /></Link> : <span className="p-1 opacity-30 max-sm:p-2.5"><ChevronRight className="h-4 w-4" /></span>}
          </span>
        )}
      </span>
    </div>
  );
}

/** Builds paging / export links that keep the current filters. */
export function linker(base: string, sp: Record<string, string | string[] | undefined>) {
  const flat = Object.fromEntries(Object.entries(sp).map(([k, v]) => [k, Array.isArray(v) ? v[0] : v]).filter(([, v]) => v)) as Record<string, string>;
  return (changes: Record<string, string | number | undefined> = {}, path = base) => {
    const u = new URLSearchParams(flat);
    Object.entries(changes).forEach(([k, v]) => (v === undefined || v === "" ? u.delete(k) : u.set(k, String(v))));
    return u.toString() ? `${path}?${u}` : path;
  };
}
