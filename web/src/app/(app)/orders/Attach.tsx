"use client";

import { useId, useState } from "react";
import { useRouter } from "next/navigation";
import { Plus } from "lucide-react";
import { offerUndo } from "@/lib/undo";

const KINDS = [["po", "PO"], ["invoice", "Invoice"], ["dispatch", "Dispatch screenshot"], ["other", "Other file"]] as const;
const SHORT = { po: "PO", invoice: "Invoice", dispatch: "Dispatch", other: "Other" } as const;

/** Choose what the file is, then add it to the order. `compact` uses the short names, for the order list. */
export function AddFile({ orderKey, orderNo, compact = false }: { orderKey: string; orderNo: string; compact?: boolean }) {
  const router = useRouter();
  const id = useId();
  const [kind, setKind] = useState<keyof typeof SHORT>("po");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function send(file: File) {
    setBusy(true); setError("");
    try {
      const body = new FormData();
      body.set("file", file); body.set("key", orderKey); body.set("kind", kind);
      const r = (await (await fetch("/api/orders/attach", { method: "POST", body })).json()) as { ok: boolean; error?: string };
      if (!r.ok) return setError(r.error ?? "Not attached");
      offerUndo({ label: `${KINDS.find(([k]) => k === kind)![1]} attached to order ${orderNo}` });
      router.refresh();
    } catch {
      setError("The file did not reach the server.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <span className="inline-flex flex-col items-start">
      <span className="inline-flex items-center gap-1">
        <select aria-label={`Type of file for order ${orderNo}`} value={kind} disabled={busy} onChange={(e) => setKind(e.target.value as keyof typeof SHORT)}
          className={"rounded-md border border-line bg-field py-1 pl-1 text-[0.8rem] text-ink " + (compact ? "w-[5.6rem]" : "w-[11rem]")}>
          {KINDS.map(([k, name]) => <option key={k} value={k}>{compact ? SHORT[k] : name}</option>)}
        </select>
        <input id={id} type="file" className="sr-only" disabled={busy} accept=".docx,.xlsx,.pdf,image/jpeg,image/png,image/webp"
          onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) send(f); }} />
        <label htmlFor={id} className={"inline-flex cursor-pointer items-center gap-1 whitespace-nowrap rounded-md border border-line px-2 py-1 text-[0.8rem] font-semibold text-ink hover:bg-surface " + (busy ? "pointer-events-none opacity-60" : "")}>
          <Plus className="h-3.5 w-3.5" /> {busy ? "Adding…" : "Add"}
        </label>
      </span>
      {error && <span role="status" className="max-w-[14rem] text-[0.76rem] text-bad">{error}</span>}
    </span>
  );
}
