import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";
import { ExternalLink, Lock } from "lucide-react";
import { canExport, currentStaff } from "@/lib/auth";
import { sheetSource, sheetTab, tabCounts } from "@/lib/sheets";
import { ParamSearch } from "@/components/FilterBar";
import { Card, Skeleton } from "@/components/ui";

export const metadata = { title: "Dispatch FMS · Sambhav Stock" };

const KEY = "dispatch_fms";
type SP = Promise<Record<string, string | undefined>>;

/** A, B, ... Z, AA, AB ... like the sheet's column letters */
const letter = (i: number) => {
  let s = "";
  for (let n = i + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
};
const when = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Kolkata" }) : "-";

export default function FmsPage({ searchParams }: { searchParams: SP }) {
  return <Suspense fallback={<Card><Skeleton rows={14} /></Card>}><Body searchParams={searchParams} /></Suspense>;
}

/** The Dispatch FMS sheet as it is: every column, the same tabs, the same order of rows. A copy, so it cannot be typed into here. */
async function Body({ searchParams }: { searchParams: SP }) {
  await connection();
  const sp = await searchParams;
  const me = await currentStaff();
  if (!canExport(me?.role)) {
    return <Card><p className="flex items-center gap-2 px-5 py-10 text-muted"><Lock className="h-4 w-4" /> The sheet view is open to the owner and administrators for now.</p></Card>;
  }
  const src = await sheetSource(KEY);
  const tabs = (src?.tabs ?? []).filter((t) => !t.hidden);
  if (!src || tabs.length === 0) return <Card><p className="px-5 py-10 text-muted">The Dispatch FMS sheet has not been copied yet.</p></Card>;
  // opens on the Dispatch tab, showing the orders that are in All orders
  const tab = (tabs.find((t) => t.title === sp.tab) ?? tabs.find((t) => t.title === "Dispatch") ?? tabs[0]).title;
  const dispatch = tab === "Dispatch";
  const every = sp.rows === "all";
  const keep = dispatch ? (every ? "filled" : "current") : undefined;
  const search = (sp.q ?? "").trim().slice(0, 100);
  // with no page asked for, open where the sheet is being worked on: its last rows (the current orders are one short list, read from the top)
  const [data, counts] = await Promise.all([sheetTab(KEY, tab, sp.page ? Number(sp.page) || 1 : keep === "current" ? 1 : 100000, search, undefined, keep), tabCounts(KEY)]);
  const cols = Array.from({ length: Math.max(data.width, 1) }, (_, i) => i);
  const heads = data.frozen.length ? data.frozen : data.header ? [data.header] : [];
  const at = (changes: Record<string, string>) => "/orders/fms?" + new URLSearchParams({ tab, ...(search ? { q: search } : {}), ...(dispatch && every ? { rows: "all" } : {}), ...changes }).toString();

  const cell = (text: string, url: string | undefined) => {
    const href = url ?? (/^https?:\/\/\S+$/i.test(text) ? text : undefined);
    return href && /^https?:\/\//i.test(href) ? <a href={href} target="_blank" rel="noreferrer" className="text-brand underline">{text || "link"}</a> : text;
  };
  const gridCell = "border-b border-r border-line px-2 py-1 text-[0.8rem] whitespace-nowrap";
  const clip = "max-w-[22rem] truncate"; // a very long cell is cut off with …, as a narrow sheet column would show it

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-3">
        <ParamSearch placeholder={`Search ${tab}`} value={search} />
        <p className="text-[0.84rem] text-muted">Read-only copy (orders added in the app are under All orders) · last change in the sheet {when(src.last_modified_at)} · copied {when(src.last_synced_at)}</p>
        <a href={`https://docs.google.com/spreadsheets/d/${src.spreadsheet_id}`} target="_blank" rel="noreferrer" className="ml-auto inline-flex items-center gap-1.5 rounded-md border border-line bg-field px-3 py-1.5 text-[0.85rem] font-medium text-muted hover:text-ink">
          <ExternalLink className="h-4 w-4" /> Open in Google Sheets
        </a>
      </div>

      {dispatch && (
        <p className="text-[0.86rem] text-muted">
          {every ? `Every order row of the sheet: ${data.total.toLocaleString("en-IN")} rows. ` : `Only the orders in All orders: ${data.total.toLocaleString("en-IN")} rows. `}
          <Link href={"/orders/fms?" + new URLSearchParams({ tab, ...(search ? { q: search } : {}), ...(every ? {} : { rows: "all" }) }).toString()} className="font-semibold text-brand hover:underline">
            {every ? "Show only the current orders" : "Show every order in the sheet"}
          </Link>
        </p>
      )}

      <Card>
        <div className="max-h-[68vh] overflow-auto">
          <table data-keep-table className="sheet-grid no-grid w-max min-w-full border-separate border-spacing-0">
            <thead className="sticky top-0 z-10">
              <tr>
                <th className={gridCell + " sticky left-0 z-20 bg-surface"} aria-label="Row" />
                {cols.map((c) => <th key={c} className={gridCell + " bg-surface text-center font-medium text-muted"}>{letter(c)}</th>)}
              </tr>
              {heads.map((r) => (
                <tr key={r.row_no}>
                  <th className={gridCell + " num sticky left-0 z-20 bg-surface text-right font-normal text-muted"}>{r.row_no}</th>
                  {cols.map((c) => <th key={c} className={gridCell + " bg-card text-left font-semibold"}><div className={clip}>{r.cells[c] ?? ""}</div></th>)}
                </tr>
              ))}
            </thead>
            <tbody>
              {data.rows.length === 0 && <tr><td colSpan={cols.length + 1} className="px-5 py-8 text-muted">{search ? `Nothing in ${tab} matches “${search}”.` : "This tab has no rows."}</td></tr>}
              {data.rows.map((r) => (
                <tr key={r.row_no} className="hover:bg-surface/60">
                  <th className={gridCell + " num sticky left-0 bg-surface text-right font-normal text-muted"}>{r.row_no}</th>
                  {cols.map((c) => <td key={c} className={gridCell} title={(r.cells[c] ?? "").length > 40 ? r.cells[c] : undefined}><div className={clip}>{cell(r.cells[c] ?? "", r.links?.[String(c)])}</div></td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* the tabs at the bottom, as in the sheet */}
        <div className="flex flex-wrap items-center gap-x-1 gap-y-2 border-t border-line px-3 py-2">
          <nav className="flex flex-wrap gap-1" aria-label="Sheet tabs">
            {tabs.map((t) => (
              <Link key={t.title} href={"/orders/fms?" + new URLSearchParams({ tab: t.title }).toString()} aria-current={t.title === tab ? "page" : undefined}
                className={"rounded-md px-3 py-1.5 text-[0.85rem] font-medium " + (t.title === tab ? "bg-ink text-surface" : "text-muted hover:text-ink")}>
                {t.title} <span className="num text-[0.72rem] opacity-70">{t.title !== "Dispatch" ? (counts[t.title] ?? 0).toLocaleString("en-IN") : t.title === tab ? data.total.toLocaleString("en-IN") : ""}</span>
              </Link>
            ))}
          </nav>
          {data.pages > 1 && (
            <span className="ml-auto flex items-center gap-2 text-[0.84rem] text-muted">
              {data.page > 1 && <Link href={at({ page: "1" })} className="rounded-md border border-line px-2.5 py-1 hover:bg-surface">First</Link>}
              {data.page > 1 && <Link href={at({ page: String(data.page - 1) })} className="rounded-md border border-line px-2.5 py-1 hover:bg-surface">Previous</Link>}
              <span className="num">Page {data.page} of {data.pages}</span>
              {data.page < data.pages && <Link href={at({ page: String(data.page + 1) })} className="rounded-md border border-line px-2.5 py-1 hover:bg-surface">Next</Link>}
              {data.page < data.pages && <Link href={at({ page: String(data.pages) })} className="rounded-md border border-line px-2.5 py-1 hover:bg-surface">Latest</Link>}
            </span>
          )}
        </div>
      </Card>
    </div>
  );
}
