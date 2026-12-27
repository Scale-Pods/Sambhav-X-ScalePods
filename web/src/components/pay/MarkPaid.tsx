"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Check } from "lucide-react";
import { markPaid, unmarkPaid } from "@/lib/pay/actions";
import { offerUndo } from "@/lib/undo";

const box = "rounded-md border border-line bg-field px-2 py-1 text-[0.82rem] text-ink";
const today = () => new Date(Date.now() + 5.5 * 3_600_000).toISOString().slice(0, 10); // India

/** Move money from pending to received (or paid) by hand: all of it, or part. */
export function MarkPaid({ side, dueKey, pending, label, who }: { side: "in" | "out" | "exp"; dueKey: string; pending: number; label: string; who: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [amount, setAmount] = useState(String(pending));
  const [on, setOn] = useState(today);
  const [error, setError] = useState("");
  const [busy, start] = useTransition();
  if (!open) {
    return (
      <button type="button" className="inline-flex items-center gap-1 whitespace-nowrap rounded-md border border-line bg-field px-2 py-1 text-[0.78rem] font-medium text-ink hover:border-brand"
        onClick={() => { setAmount(String(pending)); setOpen(true); }}>
        <Check className="h-3.5 w-3.5" /> {label}
      </button>
    );
  }
  return (
    <form className="inline-flex flex-col items-end gap-1 text-left" onSubmit={(e) => {
      e.preventDefault();
      const n = Number(amount.replace(/,/g, ""));
      start(async () => {
        const r = await markPaid(side, dueKey, n, on);
        if (!r.ok) return setError(r.error);
        setOpen(false); setError("");
        offerUndo({ label: `₹${n.toLocaleString("en-IN")} ${side === "in" ? "received from" : "paid to"} ${who}`, undo: () => unmarkPaid(r.id) });
        router.refresh();
      });
    }}>
      <input className={box + " num w-28 text-right"} inputMode="decimal" aria-label="Amount" value={amount} onChange={(e) => setAmount(e.target.value)} />
      <input type="date" className={box + " w-32"} aria-label="Date" value={on} onChange={(e) => setOn(e.target.value)} />
      <span className="flex gap-1">
        <button type="button" className="rounded-md border border-line px-2 py-1 text-[0.78rem] text-ink" onClick={() => { setOpen(false); setError(""); }}>Cancel</button>
        <button type="submit" disabled={busy} className="rounded-md bg-brand px-2.5 py-1 text-[0.78rem] font-semibold text-white disabled:opacity-60">{busy ? "…" : "Save"}</button>
      </span>
      {error && <span role="status" className="max-w-[14rem] text-[0.76rem] text-bad">{error}</span>}
    </form>
  );
}
