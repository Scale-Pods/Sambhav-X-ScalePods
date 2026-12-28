import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";
import { ExternalLink, Search } from "lucide-react";
import { canDecide, canExport, canUploadDocs, currentStaff } from "@/lib/auth";
import { todayIST } from "@/lib/filters";
import { columnsOf, doneColumns, type Line } from "@/lib/pay/columns";
import { DONE_LIMIT, SIDE, TABS, announced, counts, doneLines, missingInvoices, otherLines, pendingLines, summaryLines, type Entity } from "@/lib/pay/register";
import { findRows, hiddenRows, pictureHtml, pictureWidth, type RowMark } from "@/lib/picture";
import { LOOK_SOURCE, lookOf, lookTabs } from "@/lib/sheetLook";
import { sheetSource } from "@/lib/sheets";
import { Card, Skeleton } from "@/components/ui";
import { PayAdd } from "@/components/pay/PayAdd";
import type { Kind } from "@/lib/pay/kinds";
import { Paper } from "../../sheets/stock/[book]/Paper";
import { Grid } from "./Grid";
import { FromForm, FromMail } from "./Offers";

export const metadata: Metadata = { title: "Payment sheet · Sambhav Stock" };
type SP = Promise<Record<string, string | undefined>>;
const NAMES: Record<Entity, string> = { SPF: "Sambhav (SPF)", SAI: "Sai Steel" };
const WHAT: Record<string, string> = { "M Sale": "who owes us", "M Pur": "who we owe", Exp: "expenses to pay" };
const ADDS: Record<string, Kind> = { "M Sale": "sales", "M Pur": "purchase", Exp: "expense", Brokerage: "brokerage", Gpay: "gpay" };
const when = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Kolkata" }) : "-");

export default function PaymentSheetPage({ searchParams }: { searchParams: SP }) {
  return <Suspense fallback={<Card><Skeleton rows={14} /></Card>}><Body searchParams={searchParams} /></Suspense>;
}

/** The Payment Better sheets as a sheet: the live one can be typed into, the other is the coloured copy of the Google Sheet. */
async function Body({ searchParams }: { searchParams: SP }) {
  await connection();
  const sp = await searchParams;
  const co: Entity = (sp.co ?? sp.entity) === "SAI" ? "SAI" : "SPF";
  const me = await currentStaff();
  const copies = canExport(me?.role) ? await lookTabs(co) : [];
  const copy = sp.view === "copy" && copies.length > 0;
  const names = copy ? copies.map((t) => t.tab) : TABS[co];
  const tab = names.find((t) => t === sp.tab) ?? (names.includes("M Sale") ? "M Sale" : names[0]);
  const text = (sp.q ?? "").trim().slice(0, 60), done = sp.list === "done" && !copy, side = SIDE[tab];
  const href = (changes: Record<string, string | undefined>) => {
    const p = new URLSearchParams();
    Object.entries({ co, tab, view: copy ? "copy" : undefined, list: done ? "done" : undefined, q: text || undefined, ...changes }).forEach(([k, v]) => v && p.set(k, v));
    return `/payments/sheet?${p}`;
  };
  const seg = (on: boolean) => "px-3 py-1.5 " + (on ? "bg-ink text-surface" : "text-muted hover:text-ink"), group = "flex overflow-hidden rounded-md border border-line bg-field text-[0.85rem] font-semibold";
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <div className={group} role="group" aria-label="Company">{(["SPF", "SAI"] as const).map((c) => <Link key={c} href={href({ co: c, tab: TABS[c].includes(tab) ? tab : undefined, q: undefined })} aria-current={c === co ? "page" : undefined} className={seg(c === co)}>{NAMES[c]}</Link>)}</div>
        {copies.length > 0 && <div className={group} role="group" aria-label="Which sheet"><Link href={href({ view: undefined })} aria-current={!copy ? "page" : undefined} className={seg(!copy)}>Live sheet</Link><Link href={href({ view: "copy", list: undefined })} aria-current={copy ? "page" : undefined} className={seg(copy)}>Exact Google Sheet</Link></div>}
        <form action="/payments/sheet" className="relative ml-auto max-sm:w-full">
          <input type="hidden" name="co" value={co} /><input type="hidden" name="tab" value={tab} />{copy && <input type="hidden" name="view" value="copy" />}{done && <input type="hidden" name="list" value="done" />}
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" /><input name="q" defaultValue={text} placeholder="Party, invoice, PO, person" aria-label="Search this sheet" className="w-full rounded-lg border border-line bg-field py-1.5 pl-9 pr-3 text-[0.9rem] sm:w-64" />
        </form>
      </div>
      <nav className="flex flex-wrap gap-1.5" aria-label="Sheet tabs">
        {names.map((t) => <Link key={t} href={href({ tab: t, q: undefined, list: undefined })} aria-current={t === tab ? "page" : undefined} title={WHAT[t]}
          className={"shrink-0 whitespace-nowrap rounded-full border px-3 py-1 text-[0.82rem] font-medium transition-colors " + (t === tab ? "border-brand bg-brand text-white shadow-sm" : "border-line bg-card text-muted hover:border-grid hover:text-ink")}>{t}{WHAT[t] && !copy && <span className={"ml-1.5 text-[0.74rem] " + (t === tab ? "text-white/80" : "")}>{WHAT[t]}</span>}</Link>)}
      </nav>
      {text && <p className="text-[0.86rem] text-muted">Showing “{text}”. <Link href={href({ q: undefined })} className="font-semibold text-brand hover:underline">Clear</Link></p>}
      <Suspense key={href({})} fallback={<Card><Skeleton rows={12} /></Card>}>
        {copy ? <Copy co={co} tab={tab} text={text} at={copies.find((t) => t.tab === tab)?.checked_at} />
          : tab === "Summary" ? <Summary co={co} />
          : side ? <Register co={co} tab={tab} text={text} done={done} pendingHref={href({ list: undefined })} doneHref={href({ list: "done" })} edit={canUploadDocs(me?.role)} remove={canDecide(me?.role)} />
          : <Other co={co} tab={tab} text={text} edit={canUploadDocs(me?.role)} />}
      </Suspense>
    </div>
  );
}

const values = (lines: Line[], k: string) => [...new Set(lines.map((l) => l.v[k]).filter(Boolean))].sort().slice(0, 200);

async function Register({ co, tab, text, done, pendingHref, doneHref, edit, remove }: { co: Entity; tab: string; text: string; done: boolean; pendingHref: string; doneHref: string; edit: boolean; remove: boolean }) {
  const side = SIDE[tab], remind = tab === "Reminders" || tab === "Market S";
  const offers = edit && !done && !remind && side !== "exp";
  const [n, pending, finished, mails, form] = await Promise.all([
    counts(co, side), done ? [] : pendingLines(co, tab, text, todayIST()), done ? doneLines(co, side, text) : null, offers ? announced(co, side as "in" | "out") : [], offers ? missingInvoices(co, side as "in" | "out") : [],
  ]);
  const pill = (on: boolean) => "rounded-md px-3.5 py-1.5 text-[0.88rem] font-semibold ring-1 ring-inset " + (on ? "bg-ink text-surface ring-ink" : "bg-field text-muted ring-line hover:text-ink");
  const words = Object.fromEntries((side === "in" ? ["kind", "person"] : side === "out" ? ["person", "broker", "purchased_for"] : ["category"]).map((k) => [k, k === "kind" ? [...new Set(["Blocked", "Market", "K Reminder", ...values(pending, k)])] : values(pending, k)]));
  return (
    <>
      {!remind && <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Pending or done"><Link href={pendingHref} aria-current={!done ? "page" : undefined} className={pill(!done)}>Pending {n.pending.toLocaleString("en-IN")}</Link><Link href={doneHref} aria-current={done ? "page" : undefined} className={pill(done)}>Done {n.done.toLocaleString("en-IN")}</Link></div>}
      {remind && <p className="text-[0.86rem] text-muted">Invoices of M Sale that are due and marked Market or K Reminder. A change made here is made there too.</p>}
      {!done && offers && <><FromMail list={mails} side={side as "in" | "out"} /><FromForm list={form} side={side as "in" | "out"} /></>}
      {!done && edit && !remind && <PayAdd kind={ADDS[tab]} />}
      {done && <p className="text-[0.86rem] text-muted">Paid here, or taken off the Google Sheet by your team since 21 October 2026. “Put back” returns one to Pending.{finished!.total > DONE_LIMIT && ` The newest ${DONE_LIMIT} of ${finished!.total.toLocaleString("en-IN")} are shown: search to find older ones.`}</p>}
      <Grid key={`${co}${tab}${done}`} lines={done ? finished!.lines : pending} columns={done ? doneColumns(tab) : columnsOf(tab)} canEdit={edit} canRemove={remove} done={done} words={words} />
    </>
  );
}

const cell = (al: string, more = {}) => ({ textAlign: al === "L" ? "left" : al === "R" ? "right" : "center", ...more }) as const;
const HEAD = { background: "#442f65", color: "#fff", fontWeight: 700, textAlign: "center" } as const;

async function Other({ co, tab, text, edit }: { co: Entity; tab: string; text: string; edit: boolean }) {
  const { columns, rows } = await otherLines(co, tab, text);
  const width = columns.reduce((a, c) => a + c.w, 0);
  return (
    <>
      {edit && ADDS[tab] && <PayAdd kind={ADDS[tab]} />}
      <Paper width={width}><table data-keep-table className="sp sheet-grid no-grid" style={{ width }}><colgroup>{columns.map((c) => <col key={c.k} style={{ width: c.w }} />)}</colgroup>
        <thead><tr>{columns.map((c) => <td key={c.k} style={HEAD}>{c.h}</td>)}</tr></thead>
        <tbody>{rows.map((r, i) => <tr key={i}>{columns.map((c) => <td key={c.k} style={cell(c.al)} title={r[c.k]}>{c.k === "file" && r.fileUrl ? <a href={r.fileUrl} target="_blank" rel="noreferrer">Open</a> : r[c.k]}</td>)}</tr>)}</tbody></table></Paper>
    </>
  );
}

async function Summary({ co }: { co: Entity }) {
  const rows = await summaryLines(co), amt = new Intl.NumberFormat("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const head = { ...HEAD, background: "#fff", color: "#351c75", textAlign: "left" } as const;
  return (
    <>
      <p className="text-[0.86rem] text-muted">Worked out from the live sheet, so it changes with every entry. The Google Sheet writes some amounts wrongly in words and adds up the TDS column for the expenses; here both are right, so these lines can differ from it.</p>
      <Paper width={960}><table data-keep-table className="sp sheet-grid no-grid" style={{ width: 960 }}><colgroup><col style={{ width: 230 }} /><col style={{ width: 160 }} /><col style={{ width: 570 }} /></colgroup>
        <thead><tr><td style={head}>PARTICULARS</td><td style={{ ...head, textAlign: "right" }}>AMT</td><td style={head}>IN WORDS RUPEES</td></tr></thead>
        <tbody>{rows.map((r) => <tr key={r.label} style={{ fontWeight: 700 }}><td>{r.label}</td><td style={{ textAlign: "right", color: "#f00" }}>₹{amt.format(r.amount)}</td><td style={{ color: "#f00" }}>{r.words}</td></tr>)}</tbody></table></Paper>
    </>
  );
}

async function Copy({ co, tab, text, at }: { co: Entity; tab: string; text: string; at?: string }) {
  const [picture, src] = await Promise.all([lookOf(co, tab), sheetSource(LOOK_SOURCE[co])]);
  if (!picture) return <Card><p className="px-5 py-10 text-muted">This tab has not been copied yet.</p></Card>;
  const hits = findRows(picture, text), marks = new Map<number, RowMark>([...hits].map((r) => [r, { tone: "see" as const }])), hidden = hiddenRows(picture);
  return (
    <>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[0.84rem] text-muted"><span>Same as the Google Sheet · copied {when(at)}. What is entered in the app is on the live sheet.</span>{text && <span>{hits.size} line{hits.size === 1 ? "" : "s"} found</span>}{hidden > 0 && <span>{hidden} rows are hidden in the sheet</span>}
        {src && <a href={`https://docs.google.com/spreadsheets/d/${src.spreadsheet_id}`} target="_blank" rel="noreferrer" className="ml-auto inline-flex items-center gap-1.5 rounded-md border border-line bg-field px-2.5 py-1 font-medium hover:text-ink"><ExternalLink className="h-3.5 w-3.5" /> Open in Google Sheets</a>}</div>
      <Paper html={pictureHtml({ ...picture, frozen: Math.max(1, picture.frozen) }, { marks, showHidden: hits.size > 0 })} width={pictureWidth(picture)} />
    </>
  );
}
