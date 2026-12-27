"use client";

import { useState, useTransition } from "react";
import { Check, Plus } from "lucide-react";
import { offerUndo } from "@/lib/undo";
import { addLine, setReceived, setSoNo } from "./actions";

const box = "rounded-md border border-line bg-field px-2 py-1 text-[0.88rem] text-ink";
const toNumber = (s: string) => { const n = Number(s.replace(/,/g, "").trim()); return s.trim() && Number.isFinite(n) ? n : null; };

/** A value typed straight into the list and saved when the box is left or Enter is pressed. */
function Typed({ initial, label, width, numeric, save }: { initial: string; label: string; width: string; numeric?: boolean; save: (v: string) => Promise<{ ok: boolean; error?: string }> }) {
  const [value, setValue] = useState(initial);
  const [saved, setSaved] = useState(initial);
  const [error, setError] = useState("");
  const [pending, start] = useTransition();
  const commit = () => {
    if (value.trim() === saved.trim()) return;
    start(async () => {
      const r = await save(value.trim());
      if (r.ok) { setSaved(value); setError(""); } else setError(r.error ?? "Not saved");
    });
  };
  return (
    <span className="inline-block">
      <input className={`${box} ${width}` + (numeric ? " num text-right" : "") + (pending ? " opacity-60" : "")} aria-label={label} placeholder={numeric ? "-" : "add"} inputMode={numeric ? "decimal" : "text"}
        value={value} onChange={(e) => setValue(e.target.value)} onBlur={commit} onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }} />
      {error && <span role="status" className="block text-[0.76rem] text-bad">{error}</span>}
    </span>
  );
}

export function ReceivedInput({ lineId, kg, label }: { lineId: string; kg: string; label: string }) {
  return (
    <Typed initial={kg} label={label} width="w-28" numeric save={async (v) => {
      const n = v === "" ? null : Number(v.replace(/,/g, ""));
      return n !== null && !Number.isFinite(n) ? { ok: false, error: "Type a number" } : setReceived(lineId, n);
    }} />
  );
}

/** What is still to come, typed directly: received becomes ordered less this. */
export function PendingInput({ lineId, ordered, pending, label }: { lineId: string; ordered: number; pending: number; label: string }) {
  return (
    <Typed initial={String(pending)} label={label} width="w-28" numeric save={async (v) => {
      const n = v === "" ? null : Number(v.replace(/,/g, ""));
      if (n === null || !Number.isFinite(n)) return { ok: false, error: "Type a number" };
      if (n > ordered) return { ok: false, error: "More than was ordered" };
      return setReceived(lineId, Math.round((ordered - n) * 100) / 100);
    }} />
  );
}

/** One press: everything ordered for this size has come. */
export function MarkReceived({ lineId, ordered, before, size }: { lineId: string; ordered: number; before: number | null; size: string }) {
  const [pending, start] = useTransition();
  const [error, setError] = useState("");
  return (
    <>
      <button type="button" disabled={pending} className="inline-flex items-center gap-1 whitespace-nowrap rounded-md border border-line px-2 py-1 text-[0.8rem] font-medium text-ink hover:bg-surface disabled:opacity-60"
        onClick={() => start(async () => {
          const r = await setReceived(lineId, ordered);
          setError(r.ok ? "" : r.error);
          if (r.ok) offerUndo({ label: `${size} marked received`, undo: () => setReceived(lineId, before) });
        })}>
        <Check className="h-3.5 w-3.5" /> {pending ? "Saving…" : "Mark received"}
      </button>
      {error && <span role="status" className="block text-[0.76rem] text-bad">{error}</span>}
    </>
  );
}

export function SoInput({ uploadId, so }: { uploadId: string; so: string }) {
  return <Typed initial={so} label="Mill SO number" width="w-24" save={(v) => setSoNo(uploadId, v)} />;
}

const EMPTY = { grade: "", t: "", w: "", l: "", kg: "", rate: "" };
const FIELDS: [keyof typeof EMPTY, string, string][] = [["t", "Thickness (mm)", "w-24"], ["w", "Width (mm)", "w-24"], ["l", "Length (mm)", "w-24"], ["kg", "Ordered (kg)", "w-28"], ["rate", "Rate (₹ per MT)", "w-28"], ["grade", "Grade (if different)", "w-44"]];

/** Another size on an order that is already in the list. */
export function AddSize({ poNo }: { poNo: string }) {
  const [open, setOpen] = useState(false);
  const [v, setV] = useState(EMPTY);
  const [error, setError] = useState("");
  const [pending, start] = useTransition();
  if (!open) {
    return (
      <button type="button" className="mt-2 inline-flex items-center gap-1.5 text-[0.84rem] font-medium text-brand hover:underline" onClick={() => setOpen(true)}>
        <Plus className="h-4 w-4" /> Add a size
      </button>
    );
  }
  return (
    <form className="mt-3 flex flex-wrap items-end gap-2" onSubmit={(e) => {
      e.preventDefault();
      start(async () => {
        const r = await addLine(poNo, { grade: v.grade, thickness: toNumber(v.t), width: toNumber(v.w), length: toNumber(v.l), rate: toNumber(v.rate), kg: toNumber(v.kg) });
        if (!r.ok) return setError(r.error);
        setV(EMPTY); setError(""); setOpen(false);
      });
    }}>
      {FIELDS.map(([k, label, width]) => (
        <label key={k} className="text-[0.76rem] text-muted">{label}
          <input className={`${box} block ${width}`} inputMode={k === "grade" ? "text" : "decimal"} required={k === "t" || k === "kg"} value={v[k]} onChange={(e) => setV({ ...v, [k]: e.target.value })} />
        </label>
      ))}
      <button type="submit" disabled={pending} className="rounded-md bg-brand px-3.5 py-1.5 text-[0.86rem] font-semibold text-white hover:bg-brand-dark disabled:opacity-60">{pending ? "Saving…" : "Add"}</button>
      <button type="button" className="rounded-md border border-line px-3 py-1.5 text-[0.86rem] font-medium text-ink hover:bg-surface" onClick={() => { setOpen(false); setError(""); }}>Cancel</button>
      {error && <span role="status" className="w-full text-[0.82rem] text-bad">{error}</span>}
    </form>
  );
}
