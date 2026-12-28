"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import { Copy, Download, Plus, X } from "lucide-react";
import { MAX_LINES, offeredQty, offeredSizes, offerCsv, offerText, remark, type OfferLine, type Wanted } from "@/lib/offer";

const box = "w-full rounded-md border border-line bg-field px-2 py-1.5 text-[0.88rem] text-ink";
const label = "block text-[0.72rem] font-semibold uppercase tracking-wider text-muted";
const main = "rounded-md bg-brand px-4 py-2 text-[0.9rem] font-semibold text-white hover:bg-brand-dark disabled:opacity-60";
const plain = "inline-flex items-center gap-1.5 rounded-md border border-line px-3 py-1.5 text-[0.86rem] font-semibold text-ink hover:bg-surface disabled:opacity-50";
const card = "rounded-lg border border-line bg-card";
const blank: Wanted = { grade: "", thk: "", width: "", length: "", qty: "", unit: "nos" };
const TONE = { full: "bg-ok-soft text-ok ring-ok/25", part: "bg-warn-soft text-warn ring-warn/25", none: "bg-bad-soft text-bad ring-bad/25", check: "bg-surface text-muted ring-line" } as const;
const WORD = { full: "In stock", part: "Part only", none: "Not in stock", check: "Check the line" } as const;
const kg = (n: number) => Math.round(n).toLocaleString("en-IN");

type Answer = { ok: boolean; error?: string; lines?: Wanted[]; offers?: OfferLine[] };

export function OfferForm() {
  const [lines, setLines] = useState<Wanted[]>([]);
  const [offers, setOffers] = useState<OfferLine[] | null>(null);
  const [stale, setStale] = useState(false); // a line was changed after the stock was checked
  const [busy, setBusy] = useState<"" | "read" | "check">("");
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);
  const form = useRef<HTMLFormElement>(null);

  async function send(kind: "read" | "check", init: RequestInit) {
    setBusy(kind); setError(""); setCopied(false);
    try {
      const r = (await (await fetch("/api/stock-check/offer", { method: "POST", ...init })).json()) as Answer;
      if (!r.ok || !r.lines || !r.offers) return setError(r.error ?? "It could not be checked.");
      setLines(r.lines); setOffers(r.offers); setStale(false);
    } catch {
      setError("It did not reach the server.");
    } finally {
      setBusy("");
    }
  }
  const check = () => send("check", { headers: { "Content-Type": "application/json" }, body: JSON.stringify({ lines }) });
  function change(next: Wanted[]) { setLines(next); setStale(true); setCopied(false); }
  const set = (i: number, key: keyof Wanted, value: string) => change(lines.map((l, n) => (n === i ? { ...l, [key]: value } : l)));
  function download() {
    const url = URL.createObjectURL(new Blob([offerCsv(lines, offers!)], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url; a.download = "stock-offer.csv"; a.click();
    URL.revokeObjectURL(url);
  }
  const ready = !!offers && !stale && offers.length === lines.length;
  const count = (s: OfferLine["status"]) => (offers ?? []).filter((o) => o.status === s).length;

  return (
    <div className="space-y-5">
      <form ref={form} className={card + " space-y-3 p-4 sm:p-5"} onSubmit={(e) => { e.preventDefault(); send("read", { body: new FormData(form.current!) }); }}>
        <label className={label}>Paste the customer&apos;s enquiry
          <textarea name="text" rows={4} maxLength={8000} placeholder={"SA 516 GR 70  10 x 1500 x 6000  4 nos\nSA 387 GR 11  20 x 2000 x 6000  2 nos"} className={box + " mt-1 font-normal normal-case tracking-normal"} />
        </label>
        <label className={label}>or upload it (photo, PDF, Word or Excel)
          <input name="file" type="file" accept=".pdf,image/jpeg,image/png,image/webp,.docx,.xlsx" className={box + " mt-1 font-normal normal-case tracking-normal"} />
        </label>
        <div className="flex flex-wrap items-center gap-3">
          <button type="submit" disabled={!!busy} className={main}>{busy === "read" ? "Reading…" : "Read and check stock"}</button>
          <button type="button" className={plain} disabled={!!busy || lines.length >= MAX_LINES} onClick={() => change([...lines, blank])}><Plus className="h-4 w-4" /> Add a line by hand</button>
          {error && <span role="status" className="text-[0.88rem] font-medium text-bad">{error}</span>}
        </div>
      </form>

      {lines.length > 0 && (
        <div className={card}>
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-4 py-3 sm:px-5">
            <p className="text-[0.92rem] font-semibold">
              {ready ? `${lines.length} line${lines.length === 1 ? "" : "s"}: ${count("full")} in stock, ${count("part")} part only, ${count("none")} not in stock${count("check") ? `, ${count("check")} to check` : ""}` : "Check the lines, then check stock"}
            </p>
            <span className="flex flex-wrap items-center gap-2">
              <button type="button" className={main} disabled={!!busy || ready} onClick={check}>{busy === "check" ? "Checking…" : "Check stock"}</button>
              <button type="button" className={plain} disabled={!ready} onClick={async () => { await navigator.clipboard.writeText(offerText(lines, offers!)); setCopied(true); }}><Copy className="h-4 w-4" /> {copied ? "Copied" : "Copy offer"}</button>
              <button type="button" className={plain} disabled={!ready} onClick={download}><Download className="h-4 w-4" /> Download for Excel</button>
            </span>
          </div>
          <ol className="divide-y divide-line">
            {lines.map((l, i) => {
              const o = ready ? offers![i] : null;
              return (
                <li key={i} className="space-y-2 px-4 py-3 sm:px-5">
                  <div className="grid grid-cols-2 items-end gap-2 sm:grid-cols-4 xl:grid-cols-[2.2fr_1fr_1fr_1fr_1fr_0.9fr_auto]">
                    <label className={label + " col-span-2 sm:col-span-1"}>Line {i + 1} grade<input value={l.grade} onChange={(e) => set(i, "grade", e.target.value)} className={box + " mt-0.5 font-normal normal-case"} /></label>
                    {([["thk", "Thickness"], ["width", "Width"], ["length", "Length"], ["qty", "Quantity"]] as const).map(([key, name]) => (
                      <label key={key} className={label}>{name}<input value={l[key]} onChange={(e) => set(i, key, e.target.value)} inputMode="decimal" className={box + " mt-0.5 font-normal"} /></label>
                    ))}
                    <label className={label}>Unit
                      <select value={l.unit} onChange={(e) => set(i, "unit", e.target.value)} className={box + " mt-0.5 font-normal normal-case"}><option value="nos">nos</option><option value="kg">kg</option><option value="mt">MT</option></select>
                    </label>
                    <button type="button" aria-label={`Remove line ${i + 1}`} onClick={() => change(lines.filter((_, n) => n !== i))} className="justify-self-start rounded-md p-2 text-muted hover:bg-surface hover:text-bad"><X className="h-4 w-4" /></button>
                  </div>
                  {o && (
                    <div className="text-[0.9rem]">
                      <p className="flex flex-wrap items-center gap-2">
                        <span className={"rounded-md px-2 py-0.5 text-[0.74rem] font-semibold ring-1 ring-inset " + TONE[o.status]}>{WORD[o.status]}</span>
                        <span className="font-semibold">{offeredQty(l, o) ? `We can offer ${offeredQty(l, o)}` : remark(l, o)}</span>
                        {offeredSizes(o) && <span className="text-muted">plate size {offeredSizes(o)} mm</span>}
                        {o.gradeRead && o.gradeRead.toLowerCase() !== l.grade.trim().toLowerCase() && <span className="text-[0.8rem] text-muted">grade read as {o.gradeRead}</span>}
                      </p>
                      {o.note && <p className="mt-0.5 text-[0.84rem] text-muted">{o.note}</p>}
                      {o.plates.length > 0 && (
                        <details className="mt-1">
                          <summary className="cursor-pointer text-[0.84rem] font-medium text-brand">Plates behind this ({o.plates.length}), for your eyes only</summary>
                          <ul className="mt-1 space-y-0.5 text-[0.84rem]">
                            {o.plates.map((p) => (
                              <li key={p.lot} className="flex flex-wrap items-baseline gap-x-2">
                                <Link href={`/plates/${p.lot}`} className="font-medium text-brand hover:underline">Plate {p.lot}</Link>
                                <span className="num">{p.size} mm</span>
                                <span className="text-muted">{p.pieces} pc · {kg(p.kg)} kg{p.heat ? ` · heat ${p.heat}` : ""}{p.plateNo ? ` · plate no. ${p.plateNo}` : ""}{p.company ? ` · ${p.company}` : ""}{p.part ? " · part plate" : ""}</span>
                              </li>
                            ))}
                          </ul>
                        </details>
                      )}
                    </div>
                  )}
                </li>
              );
            })}
          </ol>
          <p className="border-t border-line px-4 py-3 text-[0.82rem] text-muted sm:px-5">Nothing is reserved or sent. One plate is counted as one piece, and is not offered to two lines. The copied offer and the download leave out plate and heat numbers; rates are left for you to fill.</p>
        </div>
      )}
    </div>
  );
}
