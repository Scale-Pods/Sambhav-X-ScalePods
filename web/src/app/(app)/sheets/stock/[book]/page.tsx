import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ArrowLeft, Download, ExternalLink, Plus, Search } from "lucide-react";
import { canExport, canUploadDocs, currentStaff } from "@/lib/auth";
import { stockBookTabs, stockSheetTab } from "@/lib/stockSheet";
import { stockPicture } from "@/lib/stockPicture";
import { findRows, hiddenRows, pictureHtml, pictureWidth, type RowMark } from "@/lib/picture";
import { LOOK_SOURCE, lookOf, lookTabs } from "@/lib/sheetLook";
import { sheetSource } from "@/lib/sheets";
import { QUARTERS_OF } from "@/lib/summaryFormat";
import { Card, Skeleton } from "@/components/ui";
import { HighlightBar } from "./HighlightBar";
import { Paper } from "./Paper";
import { hasHl, parseHl, type Tone } from "@/lib/highlight";

type SP = Promise<Record<string, string | undefined>>;
type P = Promise<{ book: string }>;

const BOOKS = { WB1: "WB1 · SPF alloy plates", WB2: "WB2 · SPF and Ridhi Siddhi" } as const;
const n0 = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 0 });
const when = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Kolkata" }) : "-");
const todayIST = () => new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });

export default function StockSheetPage({ params, searchParams }: { params: P; searchParams: SP }) {
  return (
    <Suspense fallback={<Card><Skeleton rows={14} /></Card>}>
      <Body params={params} searchParams={searchParams} />
    </Suspense>
  );
}

/** A stock book as a sheet, in two views with the same look: the app's live stock, and the exact copy of the Google Sheet. */
async function Body({ params, searchParams }: { params: P; searchParams: SP }) {
  const [{ book: raw }, sp] = await Promise.all([params, searchParams]);
  const book = raw.toUpperCase() as "WB1" | "WB2";
  if (!BOOKS[book]) notFound();
  const [me, tabs, copies] = await Promise.all([currentStaff().catch(() => null), stockBookTabs(book), lookTabs(book)]);
  const copy = sp.view === "copy" && copies.length > 0;
  if (!copy && tabs.length === 0) notFound();
  const names = copy ? copies.map((t) => t.tab) : tabs.map((t) => t.tab);
  const tab = names.find((t) => t === sp.tab) ?? names[0];
  const search = (sp.q ?? "").trim().slice(0, 60);
  const showAll = sp.rows === "all";
  const href = (changes: Record<string, string | undefined>) => {
    const p = new URLSearchParams();
    Object.entries({ view: copy ? "copy" : undefined, tab, q: search || undefined, rows: showAll ? "all" : undefined, ...changes }).forEach(([k, v]) => v && p.set(k, v));
    return `/sheets/stock/${book}?${p}`;
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <Link href="/sheets" className="inline-flex items-center gap-1 rounded-md border border-line bg-card px-2 py-1 text-[0.8rem] font-medium text-muted hover:text-ink"><ArrowLeft className="h-3.5 w-3.5" /> All sheets</Link>
        <h1 className="font-display text-[1.35rem] font-extrabold leading-tight tracking-[-0.02em]">{BOOKS[book]}</h1>
        {copies.length > 0 && (
          <div className="flex overflow-hidden rounded-md border border-line bg-field text-[0.85rem] font-semibold" role="group" aria-label="Which stock">
            {([[undefined, "Live stock"], ["copy", "Exact Google Sheet"]] as const).map(([v, label]) => (
              <Link key={label} href={href({ view: v, rows: undefined, tab })} aria-current={copy === (v === "copy") ? "page" : undefined}
                className={"px-3 py-1.5 " + (copy === (v === "copy") ? "bg-ink text-surface" : "text-muted hover:text-ink")}>{label}</Link>
            ))}
          </div>
        )}
        <form action={`/sheets/stock/${book}`} className="relative ml-auto">
          {copy && <input type="hidden" name="view" value="copy" />}
          <input type="hidden" name="tab" value={tab} />
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
          <input name="q" defaultValue={search} placeholder={copy ? "Find in this tab" : "Heat or plate number"} aria-label="Search" className="w-56 rounded-lg border border-line bg-field py-1.5 pl-9 pr-3 text-[0.9rem]" />
        </form>
      </div>

      <nav className="flex flex-wrap gap-1.5" aria-label="Sheet tabs">
        {names.map((t) => {
          const t0 = copy ? null : tabs.find((x) => x.tab === t);
          return (
            <Link key={t} href={href({ tab: t, q: undefined, rows: undefined })} aria-current={t === tab ? "page" : undefined}
              className={"flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-3 py-1 text-[0.82rem] font-medium transition-colors " + (t === tab ? "border-brand bg-brand text-white shadow-sm" : "border-line bg-card text-muted hover:border-grid hover:text-ink")}>
              {t} {t0 && <span className={"num text-[0.72rem] " + (t === tab ? "text-white/80" : "text-muted")}>{n0.format(Math.round(t0.balance_kg / 1000))} t</span>}
            </Link>
          );
        })}
      </nav>

      {copy
        ? <Copy book={book} tab={tab} search={search} showAll={showAll} toggle={href({ rows: showAll ? undefined : "all" })} clear={href({ q: undefined })} at={copies.find((t) => t.tab === tab)?.checked_at} />
        : <Live book={book} tab={tab} search={search} hlText={sp.hl} hideDone={sp.rows === "open"} toggle={href({ rows: sp.rows === "open" ? undefined : "open" })} clear={href({})} canDownload={canExport(me?.role)} canAdd={canUploadDocs(me?.role)} />}
    </div>
  );
}

const line = "flex flex-wrap items-center gap-x-4 gap-y-1 text-[0.84rem] text-muted";
const link = "font-semibold text-brand hover:underline";

/** The app's own stock, laid out like the sheet: one line per plate, read straight across. */
async function Live({ book, tab, search, hlText, hideDone, toggle, clear, canDownload, canAdd }: { book: "WB1" | "WB2"; tab: string; search: string; hlText?: string; hideDone: boolean; toggle: string; clear: string; canDownload: boolean; canAdd: boolean }) {
  const data = await stockSheetTab(book, tab, search);
  const hl = parseHl(hlText);
  const { picture, marks, done } = stockPicture(tab, data.sections, { today: todayIST(), quarters: QUARTERS_OF(book), hl, hideDone });
  const count: Record<Tone, number> = { add: 0, del: 0, see: 0 };
  for (const m of marks.values()) if (m.tone) count[m.tone]++;
  const xl = (all: boolean) => `/api/export/stock-sheet-xlsx?${new URLSearchParams(all ? { book } : { book, tab })}`;
  const dl = "inline-flex items-center gap-1.5 rounded-md border border-line bg-field px-2.5 py-1 font-medium hover:text-ink";
  return (
    <>
      {hasHl(hl) && <HighlightBar add={count.add} del={count.del} see={count.see} clearHref={clear} />}
      <div className={line}>
        <span>In stock <b className="num text-ink">{n0.format(data.totals.bal)} kg</b> · bought <b className="num text-ink">{n0.format(data.totals.pur)}</b> · sold <b className="num text-ink">{n0.format(data.totals.sale)}</b></span>
        <span className="inline-flex items-center gap-1.5"><span className="inline-block h-3 w-3 rounded-sm" style={{ background: "#996633" }} /> Finished plates ({done}) <Link href={toggle} className={link}>{hideDone ? "Show" : "Hide"}</Link></span>
        {data.sections.length > 1 && <span className="flex flex-wrap gap-x-2">Go to {data.sections.map((s) => <a key={s.thk} href={`#t-${s.thk}`} className={link}>{s.thk} mm</a>)}</span>}
        {canAdd && <Link href={`/plates/add?${new URLSearchParams({ book, tab })}`} className="ml-auto inline-flex items-center gap-1.5 rounded-md bg-brand px-3 py-1 font-semibold text-white hover:bg-brand-dark"><Plus className="h-3.5 w-3.5" /> Add stock</Link>}
        {canDownload && <span className={"flex gap-2" + (canAdd ? "" : " ml-auto")}><a href={xl(false)} className={dl}><Download className="h-3.5 w-3.5" /> Excel, this tab</a><a href={xl(true)} className={dl}><Download className="h-3.5 w-3.5" /> Excel, whole book</a></span>}
      </div>
      {data.sections.length === 0
        ? <Card><p className="px-5 py-10 text-muted">{search ? `Nothing in ${tab} matches “${search}”.` : "Nothing in this tab."}</p></Card>
        : <Paper html={pictureHtml(picture, { marks })} width={pictureWidth(picture)} />}
    </>
  );
}

/** The Google Sheet as it looks: its colours, widths, titles, notes and links. A copy, so it cannot be typed into here. */
async function Copy({ book, tab, search, showAll, toggle, clear, at }: { book: "WB1" | "WB2"; tab: string; search: string; showAll: boolean; toggle: string; clear: string; at?: string }) {
  const [picture, src] = await Promise.all([lookOf(book, tab), sheetSource(LOOK_SOURCE[book])]);
  if (!picture) return <Card><p className="px-5 py-10 text-muted">This tab has not been copied yet.</p></Card>;
  const hits = findRows(picture, search);
  const marks = new Map<number, RowMark>([...hits].map((r) => [r, { tone: "see" as const }]));
  const hidden = hiddenRows(picture);
  return (
    <>
      {search && (hits.size > 0
        ? <HighlightBar add={0} del={0} see={hits.size} clearHref={clear} title={`“${search}” in ${tab}`} />
        : <p className="rounded-lg border border-line bg-card px-3.5 py-2 text-[0.86rem]">Nothing in {tab} matches “{search}”. <Link href={clear} className={link}>Clear</Link></p>)}
      <div className={line}>
        <span>Same as the Google Sheet · copied {when(at)}. Stock added in the app is under Live stock.</span>
        {hidden > 0 && <span>{hidden} rows are hidden in the sheet. <Link href={toggle} className={link}>{showAll ? "Hide them" : "Show them"}</Link></span>}
        {src && <a href={`https://docs.google.com/spreadsheets/d/${src.spreadsheet_id}`} target="_blank" rel="noreferrer" className="ml-auto inline-flex items-center gap-1.5 rounded-md border border-line bg-field px-2.5 py-1 font-medium hover:text-ink"><ExternalLink className="h-3.5 w-3.5" /> Open in Google Sheets</a>}
      </div>
      <Paper html={pictureHtml(picture, { marks, showHidden: showAll || hits.size > 0 })} width={pictureWidth(picture)} />
    </>
  );
}
