"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { PencilLine, Upload } from "lucide-react";
import type { InvoiceDraft } from "@/lib/millpo/invoice";

export type InvoiceLine = { id: string; size: string; grade: string; t: number; w: number; l: number; ordered: number; pending: number };
export type InvoiceOrder = { po: string; lines: InvoiceLine[] };
type Form = { po: string; no: string; date: string; vehicle: string; kg: Record<string, string> };

const box = "w-full rounded-md border border-line bg-field px-2 py-1.5 text-[0.88rem] text-ink";
const outline = "inline-flex items-center gap-2 rounded-md border border-line px-4 py-2 text-[0.9rem] font-semibold text-ink hover:bg-surface disabled:opacity-60";
const num = (s: string) => { const n = Number(s.replace(/,/g, "").trim()); return s.trim() && Number.isFinite(n) ? n : 0; };
const plain = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, "");

/** Puts each size on the invoice against the same size on the order. What matches nothing is listed for the person to place. */
function place(order: InvoiceOrder | undefined, lines: InvoiceDraft["lines"]) {
  const kg: Record<string, string> = {}, left: string[] = [];
  for (const x of lines) {
    const fits = (order?.lines ?? []).filter((l) => l.t === x.thickness_mm && (!x.width_mm || !l.w || l.w === x.width_mm) && (!x.length_mm || !l.l || l.l === x.length_mm));
    const line = fits.find((l) => l.pending > 0 && !kg[l.id]) ?? fits[0];
    if (line) kg[line.id] = String(num(kg[line.id] ?? "") + x.kg);
    else left.push(`${[x.thickness_mm, x.width_mm, x.length_mm].filter(Boolean).join(" × ")} mm: ${x.kg.toLocaleString("en-IN")} kg`);
  }
  return { kg, left };
}

export function UploadInvoice({ orders }: { orders: InvoiceOrder[] }) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState<"" | "read" | "save">("");
  const [msg, setMsg] = useState<{ good: boolean; text: string } | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [form, setForm] = useState<Form | null>(null);
  const [read, setRead] = useState<InvoiceDraft | null>(null);
  const [notes, setNotes] = useState<string[]>([]);

  const close = () => { setForm(null); setFile(null); setRead(null); setNotes([]); if (input.current) input.current.value = ""; };
  const unplaced = (left: string[]) => (left.length ? [`Not on this order: ${left.join("; ")}`] : []);

  function start(draft: InvoiceDraft | null, warning?: string) {
    const po = orders.find((o) => draft?.po_no && plain(o.po) === plain(draft.po_no))?.po ?? (orders.length === 1 ? orders[0].po : "");
    const placed = place(orders.find((o) => o.po === po), draft?.lines ?? []);
    setRead(draft);
    setNotes([...(warning ? [warning] : []), ...(po ? unplaced(placed.left) : draft ? ["Choose the purchase order this invoice is for."] : [])]);
    setForm({ po, no: draft?.invoice_no ?? "", date: draft?.invoice_date ?? "", vehicle: draft?.vehicle_no ?? "", kg: placed.kg });
  }

  function choose(po: string) {
    const placed = place(orders.find((o) => o.po === po), read?.lines ?? []);
    setNotes(unplaced(po ? placed.left : []));
    setForm((f) => f && { ...f, po, kg: placed.kg });
  }

  async function pick(picked: File) {
    setBusy("read"); setMsg(null); setForm(null); setFile(picked);
    try {
      const body = new FormData();
      body.set("file", picked);
      const r = (await (await fetch("/api/mill-orders/invoice/read", { method: "POST", body })).json()) as { ok: boolean; error?: string; draft?: InvoiceDraft };
      // the file is still attached when it could not be read: the figures are typed in
      if (r.ok && r.draft) start(r.draft, "Read by AI, so compare every figure with the invoice.");
      else start(null, `${r.error ?? "The invoice could not be read."} Type the figures in; the file is kept with it.`);
    } catch {
      start(null, "The file could not be read just now. Type the figures in; the file is kept with it.");
    } finally {
      setBusy("");
    }
  }

  async function save() {
    if (!form) return;
    if (!form.po) return setMsg({ good: false, text: "Choose the purchase order." });
    setBusy("save"); setMsg(null);
    try {
      const body = new FormData();
      if (file) body.set("file", file);
      body.set("data", JSON.stringify({ po_no: form.po, invoice_no: form.no, invoice_date: form.date, vehicle_no: form.vehicle, items: Object.entries(form.kg).map(([line_id, v]) => ({ line_id, kg: num(v) })).filter((i) => i.kg > 0) }));
      const r = (await (await fetch("/api/mill-orders/invoice/save", { method: "POST", body })).json()) as { ok: boolean; error?: string };
      if (!r.ok) return setMsg({ good: false, text: r.error ?? "It could not be saved." });
      setMsg({ good: true, text: `Invoice ${form.no} saved against PO ${form.po}.` });
      close();
      router.refresh();
    } catch {
      setMsg({ good: false, text: "The save did not reach the server. Please try again." });
    } finally {
      setBusy("");
    }
  }

  const order = orders.find((o) => o.po === form?.po);
  const total = Object.values(form?.kg ?? {}).reduce((a, v) => a + num(v), 0);
  const set = (k: "no" | "date" | "vehicle", v: string) => setForm((f) => f && { ...f, [k]: v });

  return (
    <div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-4 sm:px-5">
        <input ref={input} id="invoice-file" type="file" className="sr-only" disabled={!!busy} accept=".docx,.xlsx,.pdf,image/jpeg,image/png,image/webp" onChange={(e) => e.target.files?.[0] && pick(e.target.files[0])} />
        <label htmlFor="invoice-file" className={"inline-flex cursor-pointer items-center gap-2 rounded-md bg-brand px-4 py-2 text-[0.9rem] font-semibold text-white hover:bg-brand-dark " + (busy ? "pointer-events-none opacity-60" : "")}>
          <Upload className="h-4 w-4" /> {busy === "read" ? "Reading the invoice…" : "Upload an invoice"}
        </label>
        <button type="button" disabled={!!busy} className={outline} onClick={() => { setMsg(null); setFile(null); start(null); }}><PencilLine className="h-4 w-4" /> Enter by hand</button>
        <p className="text-[0.85rem] text-muted">The mill&apos;s invoice. Its quantities are added to what has been received.</p>
        {msg && <p role="status" className={"w-full text-[0.9rem] font-medium " + (msg.good ? "text-ok" : "text-bad")}>{msg.text}</p>}
      </div>

      {form && (
        <div className="border-t border-line px-4 py-4 sm:px-5">
          <p className="mb-3 text-[0.92rem] font-semibold">{file ? `Invoice file: ${file.name}` : "Invoice entered by hand"}</p>
          {notes.length > 0 && <ul className="mb-3 list-disc rounded-md bg-warn-soft py-2 pl-8 pr-3 text-[0.86rem] text-warn">{notes.map((n) => <li key={n}>{n}</li>)}</ul>}
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <label className="text-[0.8rem] text-muted">Purchase order
              <select className={box} value={form.po} onChange={(e) => choose(e.target.value)}>
                <option value="">Choose</option>
                {orders.map((o) => <option key={o.po} value={o.po}>{o.po}</option>)}
              </select>
            </label>
            <label className="text-[0.8rem] text-muted">Invoice number<input className={box} value={form.no} onChange={(e) => set("no", e.target.value)} /></label>
            <label className="text-[0.8rem] text-muted">Invoice date<input type="date" className={box} value={form.date} onChange={(e) => set("date", e.target.value)} /></label>
            <label className="text-[0.8rem] text-muted">Vehicle number<input className={box} value={form.vehicle} onChange={(e) => set("vehicle", e.target.value)} /></label>
          </div>
          {order && (
            <div className="mt-3 overflow-x-auto">
              <table className="w-full">
                <thead><tr>{["Size", "Ordered (kg)", "Still to arrive (kg)", "On this invoice (kg)"].map((h, i) => <th key={h} className={"px-1 pb-1 text-[0.72rem] font-semibold uppercase tracking-wider text-muted " + (i ? "text-right" : "text-left")}>{h}</th>)}</tr></thead>
                <tbody>
                  {order.lines.map((l) => (
                    <tr key={l.id}>
                      <td className="px-1 py-1 text-[0.9rem]">{l.size}{l.grade && <span className="block text-[0.76rem] text-muted">{l.grade}</span>}</td>
                      <td className="num px-1 py-1 text-right text-[0.9rem]">{l.ordered.toLocaleString("en-IN")}</td>
                      <td className="num px-1 py-1 text-right text-[0.9rem]">{Math.max(l.pending, 0).toLocaleString("en-IN")}</td>
                      <td className="w-40 px-1 py-1"><input className={box + " num text-right"} inputMode="decimal" aria-label={`Kg of ${l.size} on this invoice`} value={form.kg[l.id] ?? ""} onChange={(e) => setForm((f) => f && { ...f, kg: { ...f.kg, [l.id]: e.target.value } })} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <div className="mt-3 flex flex-wrap items-center gap-3">
            <span className="text-[0.88rem] text-muted">On this invoice: <b className="text-ink">{total.toLocaleString("en-IN", { maximumFractionDigits: 2 })} kg</b></span>
            <span className="ml-auto flex gap-2">
              <button type="button" className="rounded-md border border-line px-4 py-2 text-[0.9rem] font-medium text-ink hover:bg-surface" onClick={close} disabled={!!busy}>Cancel</button>
              <button type="button" className="rounded-md bg-brand px-4 py-2 text-[0.9rem] font-semibold text-white hover:bg-brand-dark disabled:opacity-60" onClick={save} disabled={!!busy || !form.po}>{busy === "save" ? "Saving…" : "Save invoice"}</button>
            </span>
          </div>
        </div>
      )}
    </div>
  );
}
