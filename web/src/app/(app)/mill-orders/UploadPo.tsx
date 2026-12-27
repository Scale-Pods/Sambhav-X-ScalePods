"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { PencilLine, Plus, Trash2, Upload } from "lucide-react";
import type { PoDraft, PoLine } from "@/lib/millpo/parse";

type Read = { ok: boolean; error?: string; draft?: PoDraft; readBy?: "rules" | "ai"; exists?: boolean };
type Row = Record<keyof PoLine, string>;
type Form = { po_no: string; po_date: string; company: PoDraft["company"]; mill: string; so_no: string; rows: Row[] };

const EMPTY: Row = { grade: "", thickness_mm: "", width_mm: "", length_mm: "", tonnes: "", rate_per_t: "" };
const COLS: [keyof PoLine, string, string][] = [["grade", "Grade", "min-w-[13rem]"], ["thickness_mm", "Thickness (mm)", "w-24"], ["width_mm", "Width (mm)", "w-24"], ["length_mm", "Length (mm)", "w-24"], ["tonnes", "Quantity (MT)", "w-24"], ["rate_per_t", "Rate (₹ per MT)", "w-32"]];
const box = "w-full rounded-md border border-line bg-field px-2 py-1.5 text-[0.88rem] text-ink";
const num = (s: string) => { const n = Number(s.replace(/,/g, "").trim()); return s.trim() && Number.isFinite(n) ? n : null; };

/** A large phone photo is scaled down in the browser, so it fits the upload limit and is read faster. */
async function shrink(file: File): Promise<File> {
  if (!file.type.startsWith("image/") || file.size < 2_500_000) return file;
  const img = await createImageBitmap(file);
  const k = Math.min(1, 2200 / Math.max(img.width, img.height));
  const c = document.createElement("canvas");
  c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
  c.getContext("2d")!.drawImage(img, 0, 0, c.width, c.height);
  const blob = await new Promise<Blob | null>((r) => c.toBlob(r, "image/jpeg", 0.85));
  return blob ? new File([blob], file.name.replace(/\.\w+$/, "") + ".jpg", { type: "image/jpeg" }) : file;
}

export function UploadPo() {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState<"" | "read" | "save">("");
  const [msg, setMsg] = useState<{ good: boolean; text: string } | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [form, setForm] = useState<Form | null>(null);
  const [notes, setNotes] = useState<string[]>([]);
  const [readBy, setReadBy] = useState<"rules" | "ai" | "manual">("rules");

  const close = () => { setForm(null); setFile(null); setNotes([]); if (input.current) input.current.value = ""; };

  /** An order with no file: the same form, empty. */
  function typeIt() {
    setMsg(null); setFile(null); setNotes([]); setReadBy("manual");
    setForm({ po_no: "", po_date: "", company: "", mill: "", so_no: "", rows: [{ ...EMPTY }] });
  }

  async function read(picked: File) {
    setBusy("read"); setMsg(null); setForm(null);
    try {
      const f = await shrink(picked);
      const body = new FormData();
      body.set("file", f);
      const r = (await (await fetch("/api/mill-orders/read", { method: "POST", body })).json()) as Read;
      if (!r.ok || !r.draft) { setMsg({ good: false, text: r.error ?? "The file could not be read." }); if (input.current) input.current.value = ""; return; }
      const d = r.draft;
      setFile(f);
      setReadBy(r.readBy ?? "rules");
      setNotes([...d.warnings, ...(r.exists ? [`PO ${d.po_no} has been uploaded before. Saving replaces it; received quantities are kept for the same sizes.`] : [])]);
      setForm({ po_no: d.po_no, po_date: d.po_date, company: d.company, mill: d.mill, so_no: d.so_no, rows: (d.lines.length ? d.lines : [null]).map((l) => (l ? (Object.fromEntries(Object.entries(l).map(([k, v]) => [k, v == null ? "" : String(v)])) as Row) : { ...EMPTY })) });
    } catch {
      setMsg({ good: false, text: "The upload did not reach the server. Please try again." });
    } finally {
      setBusy("");
    }
  }

  async function save() {
    if (!form || (!file && readBy !== "manual")) return;
    setBusy("save"); setMsg(null);
    try {
      const draft: PoDraft = {
        po_no: form.po_no, po_date: form.po_date, company: form.company, mill: form.mill, so_no: form.so_no, warnings: [],
        lines: form.rows.filter((r) => Object.values(r).some((v) => v.trim())).map((r) => ({ grade: r.grade, thickness_mm: num(r.thickness_mm), width_mm: num(r.width_mm), length_mm: num(r.length_mm), tonnes: num(r.tonnes), rate_per_t: num(r.rate_per_t) })),
      };
      const body = new FormData();
      if (file) body.set("file", file);
      body.set("data", JSON.stringify({ draft, readBy }));
      const r = (await (await fetch("/api/mill-orders/save", { method: "POST", body })).json()) as Read;
      if (!r.ok) return setMsg({ good: false, text: r.error ?? "It could not be saved." });
      setMsg({ good: true, text: `PO ${form.po_no} saved. It is at the top of the list below.` });
      close();
      router.replace("/mill-orders", { scroll: false }); // without a date filter, which could hide the new order
      router.refresh();
    } catch {
      setMsg({ good: false, text: "The save did not reach the server. Please try again." });
    } finally {
      setBusy("");
    }
  }

  const set = (k: keyof Omit<Form, "rows">, v: string) => setForm((f) => f && { ...f, [k]: v });
  const setRow = (i: number, k: keyof PoLine, v: string) => setForm((f) => f && { ...f, rows: f.rows.map((r, j) => (j === i ? { ...r, [k]: v } : r)) });
  const total = form?.rows.reduce((a, r) => a + (num(r.tonnes) ?? 0), 0) ?? 0;

  return (
    <div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-4 sm:px-5">
        <input ref={input} id="po-file" type="file" className="sr-only" disabled={!!busy} accept=".docx,.xlsx,.pdf,image/jpeg,image/png,image/webp" onChange={(e) => e.target.files?.[0] && read(e.target.files[0])} />
        <label htmlFor="po-file" className={"inline-flex cursor-pointer items-center gap-2 rounded-md bg-brand px-4 py-2 text-[0.9rem] font-semibold text-white hover:bg-brand-dark " + (busy ? "pointer-events-none opacity-60" : "")}>
          <Upload className="h-4 w-4" /> {busy === "read" ? "Reading the file…" : "Upload a purchase order"}
        </label>
        <button type="button" disabled={!!busy} onClick={typeIt} className="inline-flex items-center gap-2 rounded-md border border-line px-4 py-2 text-[0.9rem] font-semibold text-ink hover:bg-surface disabled:opacity-60">
          <PencilLine className="h-4 w-4" /> Add by hand
        </button>
        <p className="text-[0.85rem] text-muted">Word, Excel, PDF or a photo. You check what was read before it is saved.</p>
        {msg && <p role="status" className={"w-full text-[0.9rem] font-medium " + (msg.good ? "text-ok" : "text-bad")}>{msg.text}</p>}
      </div>

      {form && (
        <div className="border-t border-line px-4 py-4 sm:px-5">
          <p className="mb-3 text-[0.92rem] font-semibold">{file ? <>Check what was read from {file.name}{readBy === "ai" ? " (read by AI, so compare it with the file)" : ""}</> : "New purchase order"}</p>
          {notes.length > 0 && <ul className="mb-3 list-disc rounded-md bg-warn-soft py-2 pl-8 pr-3 text-[0.86rem] text-warn">{notes.map((n) => <li key={n}>{n}</li>)}</ul>}
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
            <label className="text-[0.8rem] text-muted">PO number<input className={box} value={form.po_no} onChange={(e) => set("po_no", e.target.value)} /></label>
            <label className="text-[0.8rem] text-muted">PO date<input type="date" className={box} value={form.po_date} onChange={(e) => set("po_date", e.target.value)} /></label>
            <label className="text-[0.8rem] text-muted">Company
              <select className={box} value={form.company} onChange={(e) => set("company", e.target.value)}>
                <option value="">Choose</option><option value="SPF">Sambhav Pipes &amp; Fittings</option><option value="SAI">Sai Steel &amp; Engineering</option>
              </select>
            </label>
            <label className="text-[0.8rem] text-muted">Mill<input className={box} value={form.mill} onChange={(e) => set("mill", e.target.value)} /></label>
            <label className="text-[0.8rem] text-muted">Mill SO number (if known)<input className={box} value={form.so_no} onChange={(e) => set("so_no", e.target.value)} /></label>
          </div>
          <div className="mt-3 overflow-x-auto">
            <table className="w-full">
              <thead><tr>{COLS.map(([k, label]) => <th key={k} className="px-1 pb-1 text-left text-[0.72rem] font-semibold uppercase tracking-wider text-muted">{label}</th>)}<th /></tr></thead>
              <tbody>
                {form.rows.map((r, i) => (
                  <tr key={i}>
                    {COLS.map(([k, label, width]) => <td key={k} className={"px-1 py-1 " + width}><input className={box + (k === "grade" ? "" : " num text-right")} aria-label={`${label}, line ${i + 1}`} inputMode={k === "grade" ? "text" : "decimal"} value={r[k]} onChange={(e) => setRow(i, k, e.target.value)} /></td>)}
                    <td className="px-1 py-1"><button type="button" aria-label={`Remove line ${i + 1}`} className="rounded-md p-1.5 text-muted hover:text-bad" onClick={() => setForm((f) => f && { ...f, rows: f.rows.filter((_, j) => j !== i) })}><Trash2 className="h-4 w-4" /></button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-3">
            <button type="button" className="inline-flex items-center gap-1.5 rounded-md border border-line px-3 py-1.5 text-[0.85rem] font-medium text-ink hover:bg-surface" onClick={() => setForm((f) => f && { ...f, rows: [...f.rows, { ...EMPTY, grade: f.rows.at(-1)?.grade ?? "" }] })}><Plus className="h-4 w-4" /> Add a line</button>
            <span className="text-[0.88rem] text-muted">Total: <b className="text-ink">{total.toLocaleString("en-IN", { maximumFractionDigits: 3 })} MT</b></span>
            <span className="ml-auto flex gap-2">
              <button type="button" className="rounded-md border border-line px-4 py-2 text-[0.9rem] font-medium text-ink hover:bg-surface" onClick={close} disabled={!!busy}>Cancel</button>
              <button type="button" className="rounded-md bg-brand px-4 py-2 text-[0.9rem] font-semibold text-white hover:bg-brand-dark disabled:opacity-60" onClick={save} disabled={!!busy}>{busy === "save" ? "Saving…" : "Save purchase order"}</button>
            </span>
          </div>
        </div>
      )}
    </div>
  );
}
