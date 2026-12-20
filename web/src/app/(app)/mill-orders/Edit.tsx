"use client";

import { useState, useTransition } from "react";
import { removePo, setReceived, setSoNo } from "./actions";

const box = "rounded-md border border-line bg-field px-2 py-1 text-[0.88rem] text-ink";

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

export function SoInput({ uploadId, so }: { uploadId: string; so: string }) {
  return <Typed initial={so} label="Mill SO number" width="w-24" save={(v) => setSoNo(uploadId, v)} />;
}

export function RemovePo({ uploadId, po }: { uploadId: string; po: string }) {
  const [pending, start] = useTransition();
  const [error, setError] = useState("");
  return (
    <>
      <button type="button" disabled={pending} className="text-[0.84rem] font-medium text-bad hover:underline disabled:opacity-60"
        onClick={() => { if (confirm(`Remove PO ${po}? Its lines and the uploaded file are deleted.`)) start(async () => { const r = await removePo(uploadId); if (!r.ok) setError(r.error); }); }}>
        {pending ? "Removing…" : "Remove"}
      </button>
      {error && <span role="status" className="text-[0.8rem] text-bad">{error}</span>}
    </>
  );
}
