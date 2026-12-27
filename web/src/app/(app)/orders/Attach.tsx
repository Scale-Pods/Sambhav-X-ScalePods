"use client";

import { useId, useState } from "react";
import { useRouter } from "next/navigation";
import { Plus } from "lucide-react";
import { offerUndo } from "@/lib/undo";

const NAMES = { po: "PO", invoice: "Invoice" } as const;

/** "+ PO" / "+ Invoice": pick a file and it is attached to the order. */
export function AttachButton({ orderKey, orderNo, kind }: { orderKey: string; orderNo: string; kind: "po" | "invoice" }) {
  const router = useRouter();
  const id = useId();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function send(file: File) {
    setBusy(true); setError("");
    try {
      const body = new FormData();
      body.set("file", file); body.set("key", orderKey); body.set("kind", kind);
      const r = (await (await fetch("/api/orders/attach", { method: "POST", body })).json()) as { ok: boolean; error?: string };
      if (!r.ok) return setError(r.error ?? "Not attached");
      offerUndo({ label: `${NAMES[kind]} attached to order ${orderNo}` });
      router.refresh();
    } catch {
      setError("The file did not reach the server.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <span className="inline-flex flex-col items-start">
      <input id={id} type="file" className="sr-only" disabled={busy} accept=".docx,.xlsx,.pdf,image/jpeg,image/png,image/webp"
        onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) send(f); }} />
      <label htmlFor={id} className={"inline-flex cursor-pointer items-center gap-1 whitespace-nowrap rounded-md border border-line px-2 py-1 text-[0.8rem] font-semibold text-ink hover:bg-surface " + (busy ? "pointer-events-none opacity-60" : "")}>
        <Plus className="h-3.5 w-3.5" /> {busy ? "Adding…" : NAMES[kind]}
      </label>
      {error && <span role="status" className="max-w-[14rem] text-[0.76rem] text-bad">{error}</span>}
    </span>
  );
}
