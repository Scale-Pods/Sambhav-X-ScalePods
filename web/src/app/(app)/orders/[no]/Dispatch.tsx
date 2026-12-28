"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { offerUndo } from "@/lib/undo";

const box = "w-full rounded-md border border-line bg-field px-2 py-1.5 text-[0.88rem] text-ink";
const label = "block text-[0.8rem] text-muted";

/** What went out: date, vehicle, transporter, LR number, a note and the screenshot. Any one of them besides the date is enough. */
export function DispatchForm({ orderKey, orderNo, today }: { orderKey: string; orderNo: string; today: string }) {
  const router = useRouter();
  const form = useRef<HTMLFormElement>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ good: boolean; text: string } | null>(null);
  async function send() {
    setBusy(true); setMsg(null);
    try {
      const body = new FormData(form.current!);
      body.set("key", orderKey);
      const r = (await (await fetch("/api/orders/dispatch", { method: "POST", body })).json()) as { ok: boolean; error?: string };
      if (!r.ok) return setMsg({ good: false, text: r.error ?? "Not saved" });
      form.current!.reset();
      setMsg({ good: true, text: "Saved. If this finishes the order, set its status at the top." });
      offerUndo({ label: `Dispatch details saved for order ${orderNo}` });
      router.refresh();
    } catch {
      setMsg({ good: false, text: "It did not reach the server." });
    } finally {
      setBusy(false);
    }
  }
  return (
    <form ref={form} className="grid gap-3 border-t border-line px-5 py-4 sm:grid-cols-2 xl:grid-cols-4" onSubmit={(e) => { e.preventDefault(); send(); }}>
      <label className={label}>Dispatch date<input name="dispatch_date" type="date" required defaultValue={today} className={box} /></label>
      <label className={label}>Vehicle number<input name="vehicle_no" maxLength={80} autoComplete="off" className={box} /></label>
      <label className={label}>Transporter<input name="transporter" maxLength={120} autoComplete="off" className={box} /></label>
      <label className={label}>LR or challan number<input name="lr_no" maxLength={60} autoComplete="off" className={box} /></label>
      <label className={label + " sm:col-span-2"}>Note<input name="note" maxLength={500} autoComplete="off" placeholder="For example: 12 of 20 plates sent" className={box} /></label>
      <label className={label + " sm:col-span-2"}>Screenshot or photo<input name="file" type="file" accept=".pdf,image/jpeg,image/png,image/webp,.docx,.xlsx" className={box} /></label>
      <span className="flex flex-wrap items-center gap-3 sm:col-span-2 xl:col-span-4">
        <button type="submit" disabled={busy} className="rounded-md bg-brand px-4 py-1.5 text-[0.88rem] font-semibold text-white hover:bg-brand-dark disabled:opacity-60">{busy ? "Saving…" : "Save dispatch"}</button>
        {msg && <span role="status" className={"text-[0.86rem] font-medium " + (msg.good ? "text-ok" : "text-bad")}>{msg.text}</span>}
      </span>
    </form>
  );
}
