"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ChevronDown, FileInput, Mail } from "lucide-react";
import { tell } from "@/lib/ask";
import { setPayMail, takeFormInvoice, takePayMail, untakeFormInvoice } from "@/lib/pay/actions";
import type { Announced, Missing } from "@/lib/pay/register";
import { offerUndo } from "@/lib/undo";

const inr = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 2 });
const main = "rounded-md bg-brand px-3.5 py-1.5 text-[0.86rem] font-semibold text-white hover:bg-brand-dark disabled:opacity-50", plain = "rounded-md border border-line px-3 py-1.5 text-[0.86rem] font-medium hover:bg-surface disabled:opacity-50";

function Strip({ icon, title, children, open }: { icon: React.ReactNode; title: string; children: React.ReactNode; open: boolean }) {
  return <details open={open} className="group rounded-lg border border-line bg-card"><summary className="flex cursor-pointer list-none items-center gap-2 px-4 py-2.5 text-[0.92rem] font-semibold">{icon}<span className="flex-1">{title}</span><ChevronDown className="h-4 w-4 text-muted transition-transform group-open:rotate-180" /></summary><div className="border-t border-line">{children}</div></details>;
}

/** Payments the mail announced: tick the invoices they pay and add them. Nothing is booked before the button is pressed. */
export function FromMail({ list, side }: { list: Announced[]; side: "in" | "out" }) {
  if (!list.length) return null;
  return (
    <Strip open={list.length <= 3} icon={<Mail className="h-4 w-4 text-brand" />} title={`${list.length} payment${list.length === 1 ? "" : "s"} found in the mail`}>
      <ul className="divide-y divide-line">{list.map((a) => <One key={a.id} a={a} side={side} />)}</ul>
    </Strip>
  );
}

function One({ a, side }: { a: Announced; side: "in" | "out" }) {
  const router = useRouter();
  const [busy, start] = useTransition();
  const [picks, setPicks] = useState(() => a.picks.map((p) => ({ ...p, text: String(p.amount) })));
  const [all, setAll] = useState(false);
  const amt = (t: string) => Number(t.replace(/[₹,\s]/g, "")) || 0;
  const sum = Math.round(picks.filter((p) => p.on).reduce((x, p) => x + amt(p.text), 0) * 100) / 100, rest = Math.round((a.amount - sum) * 100) / 100;
  const set = (key: string, patch: Partial<(typeof picks)[number]>) => setPicks((ps) => ps.map((p) => (p.key === key ? { ...p, ...patch } : p)));
  const tick = (key: string, on: boolean) => { const p = picks.find((x) => x.key === key)!; set(key, on ? { on, text: String(Math.max(0, Math.min(p.pending, Math.round((a.amount - sum) * 100) / 100)) || p.pending) } : { on }); };
  const go = (f: () => Promise<{ ok: boolean; error?: string }>, label: string) => start(async () => { const r = await f(); if (!r.ok) { await tell("Not saved", r.error); return; } offerUndo({ label, undo: () => setPayMail(a.id, true) }); router.refresh(); });
  const seen = all ? picks : picks.filter((p, i) => p.on || i < 4);
  return (
    <li className="px-4 py-3">
      <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
        <b className="num text-[1.05rem]">₹{inr.format(a.amount)}</b><span className="font-semibold [overflow-wrap:anywhere]">{side === "in" ? "from" : "to"} {a.party || "(no name in the mail)"}</span>
        <span className="text-[0.86rem] text-muted">{a.day}{a.reference && ` · UTR ${a.reference}`}</span>{a.mail && <Link href={a.mail} className="text-[0.86rem] font-medium text-brand hover:underline">Open the mail</Link>}
      </div>
      {a.said.length > 0 && <p className="mt-0.5 text-[0.82rem] text-muted">The mail names {a.said.slice(0, 8).map((l) => `${l.invoice}${l.amount ? ` (₹${inr.format(l.amount)})` : ""}`).join(", ")}{a.said.length > 8 && " …"}</p>}
      {picks.length === 0 ? <p className="mt-2 text-[0.86rem] text-muted">No pending invoice of this name was found. It may be on the list under another name, or already done.</p> : (
        <div className="mt-2 space-y-1">{seen.map((p) => (
          <label key={p.key} className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[0.88rem]"><input type="checkbox" className="h-4 w-4" checked={p.on} onChange={(e) => tick(p.key, e.target.checked)} />
            <span className="w-28 font-medium">{p.invoice_no}</span><span className="min-w-0 flex-1 truncate text-muted">{p.party}{p.side === "exp" && " (expense)"}{p.entity === "SAI" && " · Sai"} · pending ₹{inr.format(p.pending)}</span>
            {p.on && <input inputMode="decimal" aria-label={`Amount for ${p.invoice_no}`} className="num w-32 rounded-md border border-line bg-field px-2 py-1 text-right" value={p.text} onChange={(e) => set(p.key, { text: e.target.value })} />}</label>
        ))}{seen.length < picks.length && <button type="button" className="text-[0.84rem] font-medium text-brand hover:underline" onClick={() => setAll(true)}>Show {picks.length - seen.length} more invoices of this party</button>}</div>
      )}
      <div className="mt-2.5 flex flex-wrap items-center gap-2">
        <button type="button" disabled={busy || !(sum > 0) || rest < -1} className={main} onClick={() => go(() => takePayMail(a.id, picks.filter((p) => p.on && amt(p.text) > 0).map((p) => ({ side: p.side, key: p.key, amount: amt(p.text) }))), `₹${inr.format(sum)} ${side === "in" ? "received from" : "paid to"} ${a.party}`)}>{busy ? "Saving…" : side === "in" ? "Add to RECEIVED" : "Mark as paid"}</button>
        <button type="button" disabled={busy} className={plain} onClick={() => go(() => setPayMail(a.id, false), "Payment mail set aside")}>Not needed</button>
        {sum > 0 && Math.abs(rest) >= 1 && <span className={"text-[0.84rem] " + (rest < 0 ? "font-medium text-bad" : "text-muted")}>{rest < 0 ? "The ticked invoices add up to more than the payment" : `₹${inr.format(rest)} of the payment is not on an invoice`}</span>}
      </div>
    </li>
  );
}

/** Invoices of the Google form that never came onto the pending list. */
export function FromForm({ list, side }: { list: Missing[]; side: "in" | "out" }) {
  const router = useRouter();
  const [busy, start] = useTransition();
  if (!list.length) return null;
  const take = (m: Missing, paid: boolean) => start(async () => {
    const r = await takeFormInvoice(side, m.doc_key, paid);
    if (!r.ok) { await tell("Not saved", r.error); return; }
    offerUndo({ label: `${m.invoice_no} ${paid ? "is under Done" : "added to pending"}`, undo: () => untakeFormInvoice(r.id!) });
    router.refresh();
  });
  return (
    <Strip open={false} icon={<FileInput className="h-4 w-4 text-brand" />} title={`${list.length} invoice${list.length === 1 ? "" : "s"} entered on the form, not on this list`}>
      <ul className="divide-y divide-line">{list.map((m) => (
        <li key={m.doc_key} className="flex flex-wrap items-center gap-x-4 gap-y-1.5 px-4 py-2 text-[0.88rem]"><span className="w-28 font-medium">{m.invoice_no}</span><span className="text-muted">{m.day}</span><span className="min-w-0 flex-1 basis-48 truncate">{m.party}</span><b className="num">₹{inr.format(m.amount)}</b>
          <span className="flex gap-2"><button type="button" disabled={busy} className={plain} onClick={() => take(m, false)}>Add to pending</button><button type="button" disabled={busy} className={plain} onClick={() => take(m, true)}>Already paid</button></span></li>
      ))}</ul>
    </Strip>
  );
}
