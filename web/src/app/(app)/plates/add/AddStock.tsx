"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Plus, Trash2 } from "lucide-react";
import type { PlateChoice, StockTab } from "@/lib/stockEntry";
import { remove } from "@/lib/removeActions";
import { offerUndo } from "@/lib/undo";
import { saveStock, searchStock } from "../actions";

const box = "w-full rounded-md border border-line bg-field px-2 py-1.5 text-[0.9rem] text-ink";
const lab = "block text-[0.8rem] text-muted";
const n0 = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 0 });

type Buy = { thk: string; wid: string; len: string; nos: string; wt: string; typed: boolean; heat: string; plate: string; hsn: string; rate: string; link: string; plot: string; remark: string };
type Sell = { plate: PlateChoice | null; pieces: string; kg: string; typed: boolean; plot: string; remark: string };
const newBuy = (from?: Buy): Buy => ({ thk: from?.thk ?? "", wid: from?.wid ?? "", len: from?.len ?? "", nos: "", wt: "", typed: false, heat: "", plate: "", hsn: from?.hsn ?? "", rate: from?.rate ?? "", link: "", plot: from?.plot ?? "", remark: "" });
const newSell = (plate: PlateChoice | null = null): Sell => ({ plate, pieces: "", kg: "", typed: false, plot: plate?.plot ?? "", remark: "" });

/** The weight from the size, the way the stock sheet works it out. */
const sizeWeight = (l: Buy) => { const w = [l.thk, l.wid, l.len, l.nos].map((x) => Number(x.replace(/,/g, ""))).reduce((a, b) => a * b, 0.000008); return w > 0 && Number.isFinite(w) ? String(Math.round(w)) : ""; };
/** The weight of some of a plate's pieces, from what is left of it. */
const partWeight = (p: PlateChoice | null, pieces: string) => { const n = Number(pieces); return p && n > 0 && p.pcs > 0 && p.kg > 0 ? String(Math.round((p.kg * Math.min(n, p.pcs)) / p.pcs)) : ""; };

const PLOTS = ["D15", "753", "739"];
const Plot = ({ value, onChange }: { value: string; onChange: (v: string) => void }) => (
  <label className={lab}>Plot<select className={box} value={value} onChange={(e) => onChange(e.target.value)}><option value="">Choose</option>{PLOTS.map((p) => <option key={p}>{p}</option>)}</select></label>
);

export function AddStock({ tabs, today, me, plate, start, startTab, startBook }: { tabs: StockTab[]; today: string; me: string; plate: PlateChoice | null; start: "add" | "sell"; startTab?: string; startBook?: string }) {
  const router = useRouter();
  const [kind, setKind] = useState(start);
  const first = tabs.find((t) => t.tab === startTab && (!startBook || t.book === startBook));
  const [grade, setGrade] = useState(first ? `${first.book}|${first.tab}` : "");
  const [head, setHead] = useState<Record<string, string>>({ date: today });
  const [buys, setBuys] = useState<Buy[]>([newBuy()]);
  const [sells, setSells] = useState<Sell[]>([newSell(plate)]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [ask, setAsk] = useState(false), [anyway, setAnyway] = useState(false);
  const wb2 = grade.startsWith("WB2|");

  const clear = () => { setError(""); setAsk(false); setAnyway(false); };
  const set = (k: string, v: string) => { setHead({ ...head, [k]: v }); clear(); };
  const buy = (i: number, change: Partial<Buy>) => { setBuys(buys.map((l, j) => { if (j !== i) return l; const x = { ...l, ...change }; return x.typed ? x : { ...x, wt: sizeWeight(x) }; })); clear(); };
  const sell = (i: number, change: Partial<Sell>) => { setSells(sells.map((l, j) => { if (j !== i) return l; const x = { ...l, ...change }; return x.typed ? x : { ...x, kg: partWeight(x.plate, x.pieces) }; })); clear(); };

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (kind === "sell" && sells.some((s) => !s.plate)) { setError("Type the heat or plate number and pick the plate from the list."); return; }
    setBusy(true); setError("");
    const [book, tab] = grade.split("|");
    const data = kind === "add"
      ? { book, tab, date: head.date, invoice: head.invoice, supplier: head.supplier, lines: buys }
      : { date: head.date, challan: head.challan, invoice: head.invoice, buyer: head.buyer, lines: sells.map((s) => ({ lot: s.plate!.id, pieces: s.pieces, kg: s.kg, plot: s.plot, remark: s.remark })) };
    const r = await saveStock(kind, data, anyway).catch(() => ({ ok: false as const, error: "It did not reach the server. Please try again.", ask: false }));
    setBusy(false);
    if (!r.ok) { setError(r.error); setAsk(!!r.ask); setAnyway(false); return; }
    const entries = r.entries;
    offerUndo({
      label: `${entries.length} ${kind === "add" ? (entries.length === 1 ? "plate entry added" : "plate entries added") : entries.length === 1 ? "sale added" : "sales added"} by ${me}`,
      undo: async () => { for (const x of [...entries].reverse()) { const u = await remove("stock_entry", x.id); if (!u.ok) return u; } return { ok: true }; },
    });
    router.push("/plates/entries");
    router.refresh();
  }

  const input = (value: string, onChange: (v: string) => void, extra: React.InputHTMLAttributes<HTMLInputElement> = {}) => <input className={box} value={value} onChange={(e) => onChange(e.target.value)} {...extra} />;
  const digits = { inputMode: "decimal" as const, autoComplete: "off" };
  const drop = (go: () => void, what: string) => <button type="button" onClick={() => { go(); clear(); }} className="inline-flex items-center gap-1 text-[0.84rem] font-medium text-bad hover:underline"><Trash2 className="h-4 w-4" /> Take out {what}</button>;
  const kg = (kind === "add" ? buys.map((b) => b.wt) : sells.map((s) => s.kg)).reduce((a, w) => a + (Number(w.replace(/,/g, "")) || 0), 0);

  return (
    <form onSubmit={save} className="space-y-5">
      <div className="flex w-fit overflow-hidden rounded-md border border-line bg-field text-[0.95rem] font-semibold" role="group" aria-label="What happened">
        {([["add", "Plates bought"], ["sell", "Plates sold"]] as const).map(([k, label]) => (
          <button key={k} type="button" aria-pressed={kind === k} onClick={() => { setKind(k); clear(); }} className={"px-5 py-2 " + (kind === k ? "bg-ink text-surface" : "text-muted hover:text-ink")}>{label}</button>
        ))}
      </div>

      <section className="rounded-lg border border-line bg-card px-4 py-4 sm:px-5">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {kind === "add" && (
            <label className={lab}>Grade tab *
              <select className={box} required value={grade} onChange={(e) => { setGrade(e.target.value); clear(); }}>
                <option value="">Choose</option>
                {[["WB1", "WB1 · SPF alloy plates"], ["WB2", "WB2 · SPF and Ridhi Siddhi"]].map(([b, name]) => (
                  <optgroup key={b} label={name}>{tabs.filter((t) => t.book === b).map((t) => <option key={t.tab} value={`${b}|${t.tab}`}>{t.tab}</option>)}</optgroup>
                ))}
              </select>
            </label>
          )}
          <label className={lab}>{kind === "add" ? "Date received" : "Date sold"} *{input(head.date ?? "", (v) => set("date", v), { type: "date", required: true, max: today })}</label>
          {kind === "sell" && <label className={lab}>Challan no. (V. NO){input(head.challan ?? "", (v) => set("challan", v), { placeholder: "T900" })}</label>}
          <label className={lab}>Invoice no.{input(head.invoice ?? "", (v) => set("invoice", v))}</label>
          {kind === "add"
            ? <label className={lab}>Bought from{input(head.supplier ?? "", (v) => set("supplier", v))}</label>
            : <label className={lab}>Buyer{input(head.buyer ?? "", (v) => set("buyer", v))}</label>}
        </div>
      </section>

      {kind === "add" ? buys.map((l, i) => (
        <fieldset key={i} className="rounded-lg border border-line bg-card px-4 pb-4 pt-2 sm:px-5">
          <legend className="px-1 text-[0.86rem] font-semibold text-ink">Plate {i + 1}</legend>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
            <label className={lab}>Heat no. {!wb2 && !l.plate ? "*" : ""}{input(l.heat, (v) => buy(i, { heat: v.toUpperCase() }), { required: !wb2 && !l.plate })}</label>
            <label className={lab}>Plate no. {wb2 ? "*" : ""}{input(l.plate, (v) => buy(i, { plate: v.toUpperCase() }), { required: wb2 })}</label>
            <label className={lab}>Thickness (mm) *{input(l.thk, (v) => buy(i, { thk: v }), { ...digits, required: true })}</label>
            <label className={lab}>Width (mm) *{input(l.wid, (v) => buy(i, { wid: v }), { ...digits, required: true })}</label>
            <label className={lab}>Length (mm) *{input(l.len, (v) => buy(i, { len: v }), { ...digits, required: true })}</label>
            <label className={lab}>Pieces *{input(l.nos, (v) => buy(i, { nos: v }), { ...digits, required: true })}</label>
            <label className={lab}>Weight (kg) *{input(l.wt, (v) => buy(i, { wt: v, typed: v.trim() !== "" }), { ...digits, required: true })}<span className="text-[0.74rem]">{l.typed ? "as typed" : l.wt ? "from the size" : ""}</span></label>
            <label className={lab}>Rate (₹ per kg){input(l.rate, (v) => buy(i, { rate: v }), digits)}</label>
            <label className={lab}>HSN{input(l.hsn, (v) => buy(i, { hsn: v }), { placeholder: "72083730" })}</label>
            <Plot value={l.plot} onChange={(v) => buy(i, { plot: v })} />
            <label className={lab + " col-span-2"}>Certificate link{input(l.link, (v) => buy(i, { link: v }), { type: "url", placeholder: "https://drive.google.com/…" })}</label>
            <label className={lab + " col-span-2 sm:col-span-3 lg:col-span-6"}>Remark{input(l.remark, (v) => buy(i, { remark: v }), { maxLength: 200, placeholder: "Anything the others should know" })}</label>
          </div>
          {buys.length > 1 && <div className="mt-3 text-right">{drop(() => setBuys(buys.filter((_, j) => j !== i)), `plate ${i + 1}`)}</div>}
        </fieldset>
      )) : sells.map((l, i) => (
        <fieldset key={i} className="rounded-lg border border-line bg-card px-4 pb-4 pt-2 sm:px-5">
          <legend className="px-1 text-[0.86rem] font-semibold text-ink">Plate {i + 1}</legend>
          <PlatePicker value={l.plate} onPick={(p) => sell(i, { plate: p, pieces: "", kg: "", typed: false, plot: p?.plot ?? l.plot })} />
          {l.plate && (
            <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
              <label className={lab}>Pieces sold *{input(l.pieces, (v) => sell(i, { pieces: v }), { ...digits, required: true, autoFocus: true })}</label>
              <label className={lab}>Weight (kg) *{input(l.kg, (v) => sell(i, { kg: v, typed: v.trim() !== "" }), { ...digits, required: true })}<span className="text-[0.74rem]">{l.typed ? "as typed" : l.kg ? "share of what is left" : ""}</span></label>
              <Plot value={l.plot} onChange={(v) => sell(i, { plot: v })} />
              <label className={lab + " col-span-2 sm:col-span-3"}>Remark{input(l.remark, (v) => sell(i, { remark: v }), { maxLength: 200 })}</label>
            </div>
          )}
          {sells.length > 1 && <div className="mt-3 text-right">{drop(() => setSells(sells.filter((_, j) => j !== i)), `plate ${i + 1}`)}</div>}
        </fieldset>
      ))}

      <button type="button" disabled={(kind === "add" ? buys : sells).length >= 40} onClick={() => (kind === "add" ? setBuys([...buys, newBuy(buys[buys.length - 1])]) : setSells([...sells, newSell()]))}
        className="inline-flex items-center gap-2 rounded-md border border-line px-4 py-2 text-[0.9rem] font-semibold text-ink hover:bg-surface disabled:opacity-60"><Plus className="h-4 w-4" /> Add another plate</button>

      <div className="rounded-lg border border-line bg-card px-4 py-3 sm:px-5">
        {error && <p role="alert" className={"mb-2 text-[0.9rem] font-medium " + (ask ? "text-warn" : "text-bad")}>{error}</p>}
        {ask && <label className="mb-2 flex items-center gap-2 text-[0.9rem] text-ink"><input type="checkbox" checked={anyway} onChange={(e) => setAnyway(e.target.checked)} /> I have checked it. Save it like this.</label>}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-[0.86rem] text-muted">{kg > 0 && <><b className="num text-ink">{n0.format(kg)} kg</b> {kind === "add" ? "coming in" : "going out"} · </>}Saved as added by <b className="text-ink">{me}</b>, with the date and time</p>
          <button type="submit" disabled={busy || (ask && !anyway)} className="rounded-md bg-brand px-6 py-2 text-[0.95rem] font-semibold text-white hover:bg-brand-dark disabled:opacity-60">{busy ? "Saving…" : "Save"}</button>
        </div>
      </div>
    </form>
  );
}

/** Type a heat or plate number, pick the plate: only plates with something left are offered. */
function PlatePicker({ value, onPick }: { value: PlateChoice | null; onPick: (p: PlateChoice | null) => void }) {
  const [term, setTerm] = useState("");
  const [found, setFound] = useState<PlateChoice[] | null>(null);
  const [looking, setLooking] = useState(false);
  const timer = useRef<number | undefined>(undefined), latest = useRef("");
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const type = (v: string) => {
    setTerm(v); latest.current = v;
    window.clearTimeout(timer.current);
    if (v.replace(/[^A-Za-z0-9]/g, "").length < 3) { setFound(null); setLooking(false); return; }
    setLooking(true);
    timer.current = window.setTimeout(async () => { const r = await searchStock(v).catch(() => []); if (latest.current === v) { setFound(r); setLooking(false); } }, 250);
  };
  const line = (p: PlateChoice) => <><b className="text-ink">{p.ident}</b>{p.heat && <span className="text-muted"> · heat {p.heat}</span>}<span className="block text-[0.82rem] text-muted">{p.grade} · {p.size} mm · {p.book} · <span className="num">{p.pcs > 0 ? `${p.pcs} pcs, ` : ""}{n0.format(p.kg)} kg left</span></span></>;
  if (value) return (
    <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-line bg-surface/60 px-3 py-2 text-[0.92rem]">
      <span>{line(value)}</span>
      <button type="button" onClick={() => { onPick(null); setTerm(""); setFound(null); }} className="text-[0.84rem] font-semibold text-brand hover:underline">Choose another</button>
    </div>
  );
  return (
    <div>
      <label className={lab}>Heat or plate number *<input className={box} value={term} onChange={(e) => type(e.target.value)} placeholder="Type at least 3 letters or figures" autoComplete="off" /></label>
      {looking && <p role="status" className="mt-2 text-[0.88rem] text-muted">Searching…</p>}
      {!looking && found && (found.length === 0
        ? <p className="mt-2 text-[0.88rem] text-muted">No plate with that number has stock left.</p>
        : <ul className="mt-2 max-h-72 divide-y divide-line overflow-y-auto rounded-md border border-line">{found.map((p) => <li key={p.id}><button type="button" onClick={() => onPick(p)} className="w-full px-3 py-2 text-left text-[0.92rem] hover:bg-surface">{line(p)}</button></li>)}</ul>)}
    </div>
  );
}
