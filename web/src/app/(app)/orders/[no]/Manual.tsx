"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { markSent, setTransport } from "../actions";
import { offerUndo } from "@/lib/undo";

const box = "w-full rounded-md border border-line bg-field px-2 py-1.5 text-[0.88rem] text-ink";

/** "Mark sent" on one item of an order typed into the app, with ten seconds to take it back. */
export function SentButton({ lineId, sent, label }: { lineId: string; sent: boolean; label: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState("");
  return (
    <span className="inline-flex flex-col items-start">
      <button type="button" disabled={pending}
        className={"rounded-md px-2.5 py-1 text-[0.82rem] font-semibold disabled:opacity-60 " + (sent ? "text-muted hover:underline" : "bg-brand text-white hover:bg-brand-dark")}
        onClick={() => start(async () => {
          const r = await markSent(lineId, !sent);
          if (!r.ok) return setError(r.error);
          setError("");
          offerUndo({ label: sent ? `${label}: back to "to send"` : `${label}: marked sent`, undo: () => markSent(lineId, sent) });
          router.refresh();
        })}>
        {pending ? "Saving…" : sent ? "Not sent after all" : "Mark sent"}
      </button>
      {error && <span role="status" className="text-[0.78rem] text-bad">{error}</span>}
    </span>
  );
}

/** Transporter and vehicle are usually known only later. */
export function TransportForm({ orderId, transporter, vehicle }: { orderId: string; transporter: string; vehicle: string }) {
  const router = useRouter();
  const [t, setT] = useState(transporter);
  const [v, setV] = useState(vehicle);
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<{ good: boolean; text: string } | null>(null);
  return (
    <form className="flex flex-wrap items-end gap-3 px-5 py-4" onSubmit={(e) => {
      e.preventDefault();
      start(async () => {
        const r = await setTransport(orderId, t, v);
        setMsg(r.ok ? { good: true, text: "Saved." } : { good: false, text: r.error });
        if (r.ok) router.refresh();
      });
    }}>
      <label className="w-full text-[0.8rem] text-muted sm:w-64">Transporter<input className={box} value={t} onChange={(e) => setT(e.target.value)} /></label>
      <label className="w-full text-[0.8rem] text-muted sm:w-56">Vehicle number<input className={box} value={v} onChange={(e) => setV(e.target.value)} /></label>
      <button type="submit" disabled={pending} className="rounded-md border border-line px-4 py-1.5 text-[0.88rem] font-semibold text-ink hover:bg-surface disabled:opacity-60">{pending ? "Saving…" : "Save"}</button>
      {msg && <span role="status" className={"text-[0.86rem] font-medium " + (msg.good ? "text-ok" : "text-bad")}>{msg.text}</span>}
    </form>
  );
}
