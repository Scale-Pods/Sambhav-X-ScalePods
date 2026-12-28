"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Ban, Eye, FilePen, Heading, Loader2, Mail, Plus, Save, Sparkles, Trash2, TriangleAlert, X } from "lucide-react";
import { buildInit, openCompose, type ComposeInit, type CtxMsg } from "@/lib/mail/compose";
import { isOurs } from "@/lib/mail/ours";
import type { Past, Stage } from "@/lib/quote/data";
import { CHOICES, COMPANY, PER, PLURAL, TERMS, UNITS, amountOf, coverHtml, dmy, fileName, head, item, money, num, placed, problems, refOf, subjectOf, totalIsWhole, totalOf, type Company, type Line, type Quote, type Unit } from "@/lib/quote/model";
import { ComposeHost } from "../../mailbox/Composer";
import { checkNumber, ratesFor, readMail, saveQuote } from "./actions";
import { askYes } from "@/lib/ask";

export type Start = {
  id: string | null; quote: Quote; stage: Stage; aside: boolean; by: string | null; revisionOf: string | null; revisedNo: string | null; reason: string | null;
  mailbox: string | null; address: string | null; thread: string | null; subject: string | null; last: CtxMsg | null; notes: string[]; enquiry: string;
  prefilled: boolean; read: boolean; // items came from the enquiry's own table; there is a mail the AI can read
};

const box = "w-full rounded-md border border-line bg-field px-2.5 py-1.5 text-[0.9rem] focus:border-brand disabled:opacity-60";
const small = "rounded-md border border-line bg-field px-1.5 py-1.5 text-[0.86rem] focus:border-brand disabled:opacity-60";
const btn = "inline-flex items-center gap-1.5 rounded-lg border border-line px-3 py-1.5 text-sm font-medium hover:bg-surface disabled:opacity-50";
const REASONS: [string, string][] = [["discount", "Discount asked"], ["specification", "Size or grade changed"], ["quantity", "Quantity changed"], ["other", "Other"]];
type L = Line & { k: number };
let next = 1;
const keyed = (l: Line): L => ({ ...l, k: next++ });

/** One quotation: the customer, the items with their rates, the terms. The PDF and the mail are made from what is here, so they always agree. */
export function QuoteForm({ start, boxes, writable, canSend }: { start: Start; boxes: { id: string; address: string }[]; writable: boolean; canSend: boolean }) {
  const router = useRouter();
  const [q, setQ] = useState<Omit<Quote, "lines">>(start.quote);
  const [lines, setLines] = useState<L[]>(() => (start.quote.lines.length ? start.quote.lines : [item()]).map(keyed));
  const [id, setId] = useState(start.id);
  const [reason, setReason] = useState(start.reason);
  const [dirty, setDirty] = useState(!start.id);
  const [busy, setBusy] = useState<null | "save" | "pdf" | "mail">(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pdf, setPdf] = useState<string | null>(null);
  const [reading, setReading] = useState(start.read);
  const [readMsg, setReadMsg] = useState<string | null>(null);
  const [prefill, setPrefill] = useState<"table" | "ai" | "none">(start.prefilled ? "table" : "none");
  const [seen, setSeen] = useState<{ used: { subject: string; day: string }[]; last: { no: string; day: string }[] }>({ used: [], last: [] });
  const [past, setPast] = useState<Record<string, Past | null>>({});
  const touched = useRef(false); // the person has changed the items: nothing read later may replace them
  const locked = start.stage === "sent" || start.aside;
  const quote: Quote = useMemo(() => ({ ...q, lines }), [q, lines]);

  const set = <K extends keyof typeof q>(k: K, v: (typeof q)[K]) => { setQ((o) => ({ ...o, [k]: v })); setDirty(true); };
  const edit = (k: number, o: Partial<Line>) => { touched.current = true; setLines((ls) => ls.map((l) => (l.k === k ? { ...l, ...o } : l))); setDirty(true); };
  const add = (l: Line, after?: number) => { touched.current = true; setLines((ls) => { const i = after === undefined ? ls.length : ls.findIndex((x) => x.k === after) + 1; return [...ls.slice(0, i), keyed(l), ...ls.slice(i)]; }); setDirty(true); };
  const drop = (k: number) => { touched.current = true; setLines((ls) => ls.filter((l) => l.k !== k)); setDirty(true); };
  const lastUnit = (): Partial<Line> => { const l = [...lines].reverse().find((x) => x.kind === "item"); return l ? { unit: l.unit, per: l.per } : {}; };

  // ---- the enquiry is read once when the page opens; it fills only what is still empty
  const read = useCallback(async (again: boolean) => {
    if (!start.mailbox || !start.thread) return;
    setReading(true); setReadMsg(null);
    try {
      const r = await readMail(start.mailbox, start.thread);
      if (!r.ok) { setReadMsg(r.error); return; }
      setQ((o) => { const n = { ...o, party: o.party || r.company, address: o.address || r.address.split("\n").map((s) => s.trim()).filter(Boolean).slice(0, 4).join("\n"), attn: !o.attn || (o.attn === start.quote.attn && r.person) ? r.person : o.attn, phone: o.phone || r.phone, clientRef: o.clientRef || r.reference }; return { ...n, attn: n.attn.toLowerCase() === n.party.toLowerCase() ? "" : n.attn }; });
      const fill = r.lines.length > 0 && !start.prefilled && !touched.current;
      if (fill) { setLines(r.lines.map(keyed)); setPrefill("ai"); }
      setReadMsg(fill ? `The AI read ${r.lines.filter((l) => l.kind === "item").length} item(s) from the enquiry. Check them against the mail.` : again && r.lines.length === 0 ? "No items were found in the enquiry. Add them by hand." : null);
    } catch { setReadMsg("The enquiry could not be read just now."); } finally { setReading(false); }
  }, [start.mailbox, start.thread, start.prefilled]);
  const began = useRef(false);
  useEffect(() => { if (start.read && !began.current) { began.current = true; void read(false); } }, [start.read, read]);

  // ---- is the number free, and which went out last
  useEffect(() => {
    let live = true;
    const t = window.setTimeout(() => { checkNumber(q.company, q.no, q.date, start.subject ?? "").then((r) => { if (live) setSeen(r); }).catch(() => {}); }, 500);
    return () => { live = false; window.clearTimeout(t); };
  }, [q.company, q.no, q.date, start.subject]);

  // ---- what we quoted for the same material before
  const place = useMemo(() => placed(lines), [lines]);
  const ask = JSON.stringify(lines.flatMap((l, i) => (l.kind === "item" && l.text.trim().length > 3 ? [{ heading: place[i].heading, text: l.text.trim() }] : [])));
  useEffect(() => {
    if (locked) return;
    let live = true;
    const t = window.setTimeout(() => { const list = JSON.parse(ask) as { heading: string; text: string }[]; if (list.length) ratesFor(list, id).then((r) => { if (live) setPast(Object.fromEntries(list.map((x, i) => [`${x.heading}|${x.text}`, r[i] ?? null]))); }).catch(() => {}); }, 900);
    return () => { live = false; window.clearTimeout(t); };
  }, [ask, id, locked]);

  useEffect(() => { if (!dirty || locked) return; const stop = (e: BeforeUnloadEvent) => e.preventDefault(); window.addEventListener("beforeunload", stop); return () => window.removeEventListener("beforeunload", stop); }, [dirty, locked]);
  useEffect(() => () => { if (pdf) URL.revokeObjectURL(pdf); }, [pdf]);

  async function company(c: Company) {
    if (c === q.company) return;
    const own = JSON.stringify(q.terms) === JSON.stringify(TERMS[q.company]);
    if (!own && !(await askYes(`Change to ${COMPANY[c].name}? The terms will be replaced by that company's own.`, "Change"))) return;
    setQ((o) => ({ ...o, company: c, terms: TERMS[c] })); setDirty(true);
  }

  async function save(): Promise<string | null> {
    const r = await saveQuote(id, quote, { mailbox: start.mailbox, thread: start.thread, subject: start.subject, prefill, revisionOf: start.revisionOf, reason });
    if (!r.ok) { setMsg({ ok: false, text: r.error }); return null; }
    setDirty(false);
    if (!id) { setId(r.id); window.history.replaceState(null, "", `/mail/quotations/make?id=${r.id}`); } // a refresh opens the saved one
    return r.id;
  }
  async function doSave() { setBusy("save"); setMsg(null); try { if (await save()) setMsg({ ok: true, text: "Saved." }); } catch { setMsg({ ok: false, text: "The connection failed. Please try again." }); } finally { setBusy(null); } }
  async function makePdf(): Promise<Blob | null> {
    const r = await fetch("/api/mail/quotation/pdf", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(quote) });
    if (r.ok) return r.blob();
    setMsg({ ok: false, text: ((await r.json().catch(() => ({}))) as { error?: string }).error ?? "The PDF could not be made." });
    return null;
  }
  async function showPdf() { setBusy("pdf"); setMsg(null); try { const b = await makePdf(); if (b) setPdf(URL.createObjectURL(b)); } catch { setMsg({ ok: false, text: "The connection failed. Please try again." }); } finally { setBusy(null); } }

  const missing = problems(quote);
  async function prepare() {
    if (missing.length) { setMsg({ ok: false, text: missing.slice(0, 3).join(". ") + "." }); return; }
    if (seen.used.length && !(await askYes(`Use number ${q.no} again? It is already in the mail “${seen.used[0].subject.slice(0, 90)}” (${seen.used[0].day}).`, "Use it"))) return;
    setBusy("mail"); setMsg(null);
    try {
      const saved = locked ? id : await save();
      if (!saved) return;
      const b = await makePdf();
      if (!b) return;
      const file = new File([b], fileName(quote), { type: "application/pdf" });
      const mb = start.mailbox ?? boxes.find((x) => (q.company === "SAI" ? /^saisteel/i : /^sambhavpipes@/i).test(x.address))?.id ?? boxes[0]?.id, address = start.address ?? boxes.find((x) => x.id === mb)?.address;
      if (!mb || !address) { setMsg({ ok: false, text: "No mailbox is connected, so the mail cannot be written here. The quotation is saved." }); return; }
      const base: ComposeInit = start.last && start.thread ? buildInit("replyall", mb, address, start.last, start.thread) : { mb, address, mode: "new", title: "", to: "", cc: "", bcc: "", subject: "", html: "" };
      // the last mail may be one of our own passed on inside the office: the customer's address then comes from the quotation
      if (q.email && !`${base.to},${base.cc}`.toLowerCase().includes(q.email.toLowerCase()) && !(base.to.match(/[^\s<>,;"]+@[^\s<>,;"]+/g) ?? []).some((a) => !isOurs(a))) base.to = q.email;
      openCompose({ ...base, title: `Quotation ${q.no}`, subject: subjectOf(q.no, start.subject ?? ""), html: coverHtml(q.company) + base.html, original: undefined, files: [file], quotation: saved });
    } catch { setMsg({ ok: false, text: "The connection failed. Please try again." }); } finally { setBusy(null); }
  }

  const total = totalOf(lines), whole = totalIsWhole(lines);
  const given = start.revisionOf || lines.some((l) => l.was) ? lines.reduce((a, l) => { const w = num(l.was), r = num(l.rate), n = num(l.qty); return l.kind === "item" && !l.regret && w !== null && r !== null && n !== null && l.unit === l.per ? a + (w - r) * n : a; }, 0) : 0;

  return (
    <div className="space-y-4 pb-24">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="font-display text-[1.35rem] font-bold tracking-[-0.01em]">{start.revisedNo ? `Revise quotation ${start.revisedNo}` : q.no ? `Quotation ${q.no}` : "New quotation"}</h2>
          <p className="truncate text-[0.86rem] text-muted">{start.subject ? <>For: {start.subject}</> : "Not tied to a mail"}{start.by && ` · made by ${start.by}`}</p>
        </div>
        {start.stage === "sent" && <Link href={`/mail/quotations/make?rev=${start.id}`} className={btn}><FilePen className="h-4 w-4 text-brand" />Revise it</Link>}
      </div>
      {start.stage === "sent" && <p className="rounded-md bg-ok-soft px-3 py-2 text-[0.88rem] text-ok">This quotation has been sent, so it stays as it is. To change a rate or a size, press “Revise it”: the number is kept and gets an R.</p>}
      {start.aside && <p className="rounded-md bg-warn-soft px-3 py-2 text-[0.88rem] text-warn">This quotation was set aside. Bring it back from the list to work on it.</p>}

      {start.revisionOf && !locked && (
        <div className="flex flex-wrap items-center gap-2 rounded-lg border border-line bg-card px-4 py-3 text-[0.9rem]"><span className="font-medium">Why is it revised?</span>
          {REASONS.map(([k, t]) => <button key={k} type="button" aria-pressed={reason === k} onClick={() => { setReason(k); setDirty(true); }} className={"rounded-full border px-3 py-1 text-[0.84rem] font-medium " + (reason === k ? "border-brand bg-brand-soft text-brand" : "border-line hover:border-brand")}>{t}</button>)}</div>
      )}

      <fieldset disabled={locked} className="space-y-4">
        <section className="grid gap-x-4 gap-y-3 rounded-lg border border-line bg-card p-4 sm:grid-cols-2 lg:grid-cols-4">
          <label className="text-[0.8rem] font-medium">Company<select value={q.company} onChange={(e) => company(e.target.value as Company)} disabled={locked || Boolean(start.revisionOf)} className={box + " mt-1"}><option value="SPF">{COMPANY.SPF.name}</option><option value="SAI">{COMPANY.SAI.name}</option></select></label>
          <label className="text-[0.8rem] font-medium">Quotation no.<input value={q.no} onChange={(e) => set("no", e.target.value.toUpperCase())} readOnly={Boolean(start.revisedNo)} placeholder="The number kept for this enquiry" className={box + " mt-1 font-semibold"} autoComplete="off" /></label>
          <label className="text-[0.8rem] font-medium">Date<input type="date" value={q.date} onChange={(e) => set("date", e.target.value)} className={box + " mt-1"} /></label>
          <label className="text-[0.8rem] font-medium">Date of the enquiry<input type="date" value={q.enquiryDate} onChange={(e) => set("enquiryDate", e.target.value)} className={box + " mt-1"} /></label>
          <div className="text-[0.8rem] text-muted sm:col-span-2 lg:col-span-4">
            {seen.used.length > 0 && !locked && <p className="flex items-start gap-1.5 font-medium text-warn"><TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" />Number {q.no} is already in: {seen.used.map((u) => `“${u.subject.slice(0, 80)}” (${u.day})`).join(", ")}</p>}
            {q.no && !seen.used.length && q.date && <span>On the PDF: {refOf(quote)}. </span>}
            {seen.last.length > 0 && !locked && <span>Last sent from {COMPANY[q.company].short}: {seen.last.map((l) => l.no).join(", ")}.</span>}
          </div>
          <label className="text-[0.8rem] font-medium sm:col-span-2">Customer<input value={q.party} onChange={(e) => set("party", e.target.value)} placeholder={reading ? "Reading the enquiry…" : "Company name"} className={box + " mt-1"} autoComplete="off" /></label>
          <label className="text-[0.8rem] font-medium">Kind attention<input value={q.attn} onChange={(e) => set("attn", e.target.value)} className={box + " mt-1"} autoComplete="off" /></label>
          <label className="text-[0.8rem] font-medium">Their reference<input value={q.clientRef} onChange={(e) => set("clientRef", e.target.value)} placeholder="RFQ or PR number" className={box + " mt-1"} autoComplete="off" /></label>
          <label className="text-[0.8rem] font-medium sm:col-span-2">Address<textarea value={q.address} onChange={(e) => set("address", e.target.value)} rows={2} className={box + " mt-1 resize-y"} /></label>
          <label className="text-[0.8rem] font-medium">Email<input value={q.email} onChange={(e) => set("email", e.target.value)} className={box + " mt-1"} autoComplete="off" /></label>
          <label className="text-[0.8rem] font-medium">Phone<input value={q.phone} onChange={(e) => set("phone", e.target.value)} className={box + " mt-1"} autoComplete="off" /></label>
        </section>

        {(start.enquiry || start.notes.length > 0) && (
          <section className="rounded-lg border border-line bg-card px-4 py-3 text-[0.88rem]">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
              {reading ? <p className="flex items-center gap-2 text-muted"><Loader2 className="h-4 w-4 animate-spin text-brand" />Reading the enquiry and its files…</p>
                : <p className="flex items-center gap-1.5 text-muted"><Sparkles className="h-4 w-4 text-brand" />{readMsg ?? (prefill === "table" ? "The items below were copied from the table in the enquiry. Check them against the mail." : "The enquiry has been read.")}</p>}
              {!reading && !locked && start.read && <button type="button" onClick={() => void read(true)} className="font-medium text-brand hover:underline">Read the enquiry again</button>}
            </div>
            {start.notes.length > 0 && <div className="mt-2"><p className="font-medium">They also wrote:</p><ul className="ml-5 list-disc">{start.notes.map((n) => <li key={n}>{n}</li>)}</ul></div>}
            {start.enquiry && <details className="mt-2"><summary className="cursor-pointer text-muted hover:text-ink">Show the enquiry</summary><p className="mt-2 max-h-72 overflow-y-auto whitespace-pre-wrap rounded-md bg-surface px-3 py-2 text-[0.84rem]">{start.enquiry}</p></details>}
          </section>
        )}

        <section className="rounded-lg border border-line bg-card">
          <div className="hidden grid-cols-[2rem_minmax(0,1fr)_5.5rem_4.6rem_7rem_4.6rem_7.5rem_4rem] items-center gap-2 border-b border-line px-3 py-2 text-[0.72rem] font-semibold uppercase tracking-wider text-muted lg:grid"><span>No.</span><span>Description and size</span><span className="text-right">Qty</span><span>Unit</span><span className="text-right">Rate ₹</span><span>Per</span><span className="text-right">Amount ₹</span><span /></div>
          <ul className="divide-y divide-line">
            {lines.map((l, i) => {
              const at = place[i];
              if (l.kind === "head") {
                return (
                  <li key={l.k} className="flex items-center gap-2 bg-surface/60 px-3 py-2"><span className="w-8 shrink-0 text-center text-[0.86rem] font-bold">{q.company === "SPF" ? at.no : ""}</span>
                    <input value={l.text} onChange={(e) => edit(l.k, { text: e.target.value })} aria-label="Material heading" placeholder="Material, e.g. ALLOY STEEL PLATE SA387 GR.11 CL.2" className={box + " font-semibold"} />
                    <button type="button" onClick={() => add(item("SIZE: ", lastUnit()), l.k)} title="Add a size under this material" aria-label="Add a size under this material" className="rounded p-1.5 text-muted hover:bg-surface hover:text-brand"><Plus className="h-4 w-4" /></button>
                    <button type="button" onClick={() => drop(l.k)} title="Remove this heading" aria-label="Remove this heading" className="rounded p-1.5 text-muted hover:bg-surface hover:text-bad"><Trash2 className="h-4 w-4" /></button></li>
                );
              }
              const a = amountOf(l), p = past[`${at.heading}|${l.text.trim()}`], was = num(l.was), now = num(l.rate);
              return (
                <li key={l.k} className="px-3 py-2">
                  <div className="grid grid-cols-[2rem_repeat(4,minmax(0,1fr))] items-center gap-2 lg:grid-cols-[2rem_minmax(0,1fr)_5.5rem_4.6rem_7rem_4.6rem_7.5rem_4rem]">
                    <span className="text-center text-[0.86rem] text-muted">{at.no}</span>
                    <textarea value={l.text} onChange={(e) => edit(l.k, { text: e.target.value.replace(/\n/g, " ") })} aria-label={`Item ${at.no}: description`} rows={Math.min(4, Math.max(1, Math.ceil(l.text.length / 52)))} placeholder="SIZE: 6 MM THK X 1250 X 6300" className={box + " col-span-4 resize-none lg:col-span-1"} />
                    <input value={l.qty} onChange={(e) => edit(l.k, { qty: e.target.value })} inputMode="decimal" aria-label={`Item ${at.no}: quantity`} placeholder="Qty" className={small + " col-start-2 text-right lg:col-start-auto"} />
                    <select value={l.unit} onChange={(e) => { const u = e.target.value as Unit; edit(l.k, l.per === l.unit ? { unit: u, per: u } : { unit: u }); }} aria-label={`Item ${at.no}: unit`} className={small}>{UNITS.map((u) => <option key={u} value={u}>{PLURAL[u]}</option>)}</select>
                    {l.regret ? <span className="text-center text-[0.88rem] font-semibold text-bad">REGRET</span> : <input value={l.rate} onChange={(e) => edit(l.k, { rate: e.target.value })} inputMode="decimal" aria-label={`Item ${at.no}: rate`} placeholder="Rate" className={small + " text-right font-semibold"} />}
                    <select value={l.per} disabled={locked || l.regret} onChange={(e) => edit(l.k, { per: e.target.value as Unit })} aria-label={`Item ${at.no}: the rate is per`} className={small}>{UNITS.map((u) => <option key={u} value={u}>{PER[u].slice(4)}</option>)}</select>
                    <span className="col-span-2 col-start-2 text-right text-[0.9rem] tabular-nums lg:col-span-1 lg:col-start-auto">{a === null ? <span className="text-muted">—</span> : money(a)}</span>
                    <span className="col-span-2 flex justify-end lg:col-span-1">
                      <button type="button" onClick={() => edit(l.k, { regret: !l.regret })} aria-pressed={l.regret} title={l.regret ? "We can supply it after all" : "Regret: we cannot supply this item"} aria-label="Regret this item" className={"rounded p-1.5 hover:bg-surface " + (l.regret ? "text-bad" : "text-muted hover:text-bad")}><Ban className="h-4 w-4" /></button>
                      <button type="button" onClick={() => drop(l.k)} title="Remove this item" aria-label="Remove this item" className="rounded p-1.5 text-muted hover:bg-surface hover:text-bad"><Trash2 className="h-4 w-4" /></button>
                    </span>
                  </div>
                  {(p || was !== null) && !l.regret && (
                    <p className="mt-1 pl-10 text-[0.78rem] text-muted">
                      {was !== null && <span className={"mr-3 font-medium " + (now !== null && now < was ? "text-warn" : "")}>Quoted before at ₹{money(was)}{now !== null && now !== was && `, now ${money(Math.abs(was - now))} ${now < was ? "less" : "more"} (${((Math.abs(was - now) / was) * 100).toFixed(1)}%)`}</span>}
                      {p && <span>Last {p.same ? "quoted" : `rate for this material (${p.text.slice(0, 40)})`}: ₹{money(p.rate)} {PER[p.per as Unit]?.toLowerCase()}, {p.party}, {p.day}{p.status === "won" ? ", won" : p.status === "lost" ? ", lost" : ""}</span>}
                    </p>
                  )}
                  {l.unit !== l.per && !l.regret && <p className="mt-1 pl-10 text-[0.78rem] text-muted">The quantity is in {PLURAL[l.unit]} and the rate {PER[l.per].toLowerCase()}, so no amount or total is shown.</p>}
                </li>
              );
            })}
          </ul>
          <div className="flex flex-wrap items-center gap-2 border-t border-line px-3 py-2.5">
            <button type="button" className={btn} onClick={() => add(item("", lastUnit()))}><Plus className="h-4 w-4" />Item</button>
            <button type="button" className={btn} onClick={() => add(head())}><Heading className="h-4 w-4" />Material heading</button>
            <label className="ml-1 inline-flex items-center gap-1.5 text-[0.86rem]"><input type="checkbox" checked={q.showTotal} onChange={(e) => set("showTotal", e.target.checked)} />Show amounts and total</label>
            <span className="ml-auto text-right text-[0.95rem]">{given !== 0 && <span className="mr-4 text-[0.84rem] text-muted">{given > 0 ? "Given" : "Added"} in this revision: ₹{money(Math.abs(given))}</span>}{whole ? <>Basic total <b className="tabular-nums">₹{money(total)}</b></> : <span className="text-[0.84rem] text-muted">The total shows when every item has a quantity and a rate</span>}</span>
          </div>
        </section>

        <section className="rounded-lg border border-line bg-card p-4">
          <h3 className="mb-2 font-display text-[1rem] font-bold">Terms and conditions</h3>
          <div className="grid gap-x-6 gap-y-1.5 lg:grid-cols-2">
            {q.terms.map((t, i) => {
              const choices = CHOICES.find(([re]) => re.test(t.label))?.[1], list = `terms-${i}`;
              const change = (o: Partial<typeof t>) => set("terms", q.terms.map((x, j) => (j === i ? { ...x, ...o } : x)));
              return (
                <div key={i} className="grid grid-cols-[minmax(0,10rem)_minmax(0,1fr)_1.75rem] items-center gap-2">
                  <input value={t.label} onChange={(e) => change({ label: e.target.value })} aria-label={`Term ${i + 1}: name`} className={small} />
                  <input value={t.value} onChange={(e) => change({ value: e.target.value })} list={choices ? list : undefined} aria-label={t.label || `Term ${i + 1}`} placeholder="Left empty: not printed" className={small} />
                  <button type="button" onClick={() => set("terms", q.terms.filter((_, j) => j !== i))} aria-label={`Remove ${t.label}`} title="Remove this term" className="rounded p-1 text-muted hover:text-bad"><X className="h-4 w-4" /></button>
                  {choices && <datalist id={list}>{choices.map((c) => <option key={c} value={c} />)}</datalist>}
                </div>
              );
            })}
          </div>
          {q.terms.length < 16 && <button type="button" className={btn + " mt-3"} onClick={() => set("terms", [...q.terms, { label: "", value: "" }])}><Plus className="h-4 w-4" />Term</button>}
        </section>
      </fieldset>

      <div className="fixed inset-x-0 bottom-0 z-[15] border-t border-line bg-card/95 px-3 py-2.5 backdrop-blur sm:px-8">
        <div className="mx-auto flex max-w-[110rem] flex-wrap items-center justify-end gap-2">
          <span className="mr-auto min-w-0 text-[0.86rem]" role="status">{msg ? <span className={msg.ok ? "text-ok" : "text-bad"}>{msg.text}</span> : !locked && missing.length > 0 ? <span className="text-muted">Still to do: {missing[0].toLowerCase()}{missing.length > 1 && ` and ${missing.length - 1} more`}</span> : dirty && !locked ? <span className="text-muted">Not saved yet</span> : null}</span>
          <button type="button" className={btn} disabled={busy !== null} onClick={() => void showPdf()}>{busy === "pdf" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Eye className="h-4 w-4" />}See the PDF</button>
          {!locked && <button type="button" className={btn} disabled={busy !== null || !dirty} onClick={() => void doSave()}>{busy === "save" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}Save</button>}
          {!start.aside && start.stage !== "sent" && <button type="button" disabled={busy !== null || (Boolean(start.mailbox) && !writable)} title={start.mailbox && !writable ? "This mailbox is connected read-only" : "Opens the mail with the PDF attached, for you to check"} onClick={() => void prepare()} className="inline-flex items-center gap-1.5 rounded-lg bg-brand px-4 py-1.5 text-sm font-medium text-white hover:bg-brand-dark disabled:opacity-50">{busy === "mail" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Mail className="h-4 w-4" />}Prepare the mail</button>}
        </div>
      </div>

      {pdf && (
        <div className="fixed inset-0 z-[70] flex flex-col bg-black/60 p-2 sm:p-6" role="dialog" aria-label="The PDF" onClick={(e) => { if (e.target === e.currentTarget) setPdf(null); }}>
          <div className="mx-auto flex w-full max-w-4xl flex-1 flex-col overflow-hidden rounded-xl bg-card">
            <div className="flex items-center gap-3 px-4 py-2 text-[0.9rem]"><span className="min-w-0 flex-1 truncate font-semibold">{fileName(quote)}</span><span className="hidden text-muted sm:inline">{dmy(q.date)}</span><a href={pdf} download={fileName(quote)} className="font-medium text-brand hover:underline">Download</a><button type="button" onClick={() => setPdf(null)} aria-label="Close" className="rounded p-1 hover:bg-surface"><X className="h-5 w-5" /></button></div>
            <iframe src={pdf} title="The quotation as a PDF" className="w-full flex-1 bg-white" />
          </div>
        </div>
      )}
      <ComposeHost canSend={canSend} onDone={(sent) => { if (sent) router.push(`/mail/quotations/made`); }} />
    </div>
  );
}
