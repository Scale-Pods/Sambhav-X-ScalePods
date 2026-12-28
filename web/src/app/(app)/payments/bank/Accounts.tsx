"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Check, Copy, PencilLine, Plus, Trash2 } from "lucide-react";
import type { SavedAccount } from "@/lib/bank/model";
import type { Waiting } from "@/lib/bank/data";
import { offerUndo } from "@/lib/undo";
import { BankForm } from "./BankForm";
import { closeBank } from "./actions";

const small = "inline-flex items-center gap-1.5 rounded-md border border-line px-2.5 py-1 text-[0.82rem] font-medium hover:bg-surface disabled:opacity-50";
const inr = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 0 });
const text = (a: SavedAccount) => [`Account holder: ${a.holder}`, `Bank: ${a.bank}`, a.branch && `Branch: ${a.branch}`, `Account no.: ${a.account}`, `IFSC: ${a.ifsc}`, `Type: ${a.type}`].filter(Boolean).join("\n");

function CopyIt({ a }: { a: SavedAccount }) {
  const [done, setDone] = useState(false);
  return <button type="button" className={small} onClick={() => { navigator.clipboard.writeText(text(a)).then(() => { setDone(true); window.setTimeout(() => setDone(false), 1600); }, () => {}); }}>{done ? <Check className="h-3.5 w-3.5 text-ok" /> : <Copy className="h-3.5 w-3.5" />}{done ? "Copied" : "Copy"}</button>;
}
function Details({ a }: { a: SavedAccount }) {
  return (
    <dl className="grid grid-cols-[7.5rem_minmax(0,1fr)] gap-x-3 gap-y-1 text-[0.9rem]">
      <dt className="text-muted">Account holder</dt><dd className="break-words font-medium">{a.holder}</dd><dt className="text-muted">Account no.</dt><dd className="font-mono">{a.account}</dd>
      <dt className="text-muted">IFSC</dt><dd className="font-mono">{a.ifsc}</dd><dt className="text-muted">Bank</dt><dd className="break-words">{a.bank}{a.branch && `, ${a.branch}`}</dd><dt className="text-muted">Type</dt><dd>{a.type}</dd>
    </dl>
  );
}
const saved = (a: SavedAccount) => `Saved ${a.on}${a.by ? ` by ${a.by}` : ""}${a.source === "bill" ? `, read from bill ${a.invoice ?? ""}`.trimEnd() : ""}`;

/** Our own account for one company. */
export function OurAccount({ entity, name, account, edit }: { entity: "SPF" | "SAI"; name: string; account: SavedAccount | null; edit: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <section className="rounded-lg border border-line bg-card p-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2"><h3 className="font-display text-[1rem] font-bold">{name}</h3>{account && !open && <span className="flex gap-2"><CopyIt a={account} />{edit && <button type="button" className={small} onClick={() => setOpen(true)}><PencilLine className="h-3.5 w-3.5" />Change</button>}</span>}</div>
      {open ? <BankForm whose={{ side: "ours", entity }} start={account} onDone={() => setOpen(false)} onCancel={() => setOpen(false)} />
        : account ? <><Details a={account} /><p className="mt-3 text-[0.8rem] text-muted">{saved(account)}. Printed in payment reminders.</p></>
        : <div className="space-y-3 text-[0.9rem] text-muted"><p>Not entered yet. Until it is, payment reminders go out without bank details.</p>{edit && <button type="button" className={small + " text-ink"} onClick={() => setOpen(true)}><Plus className="h-3.5 w-3.5" />Enter the account</button>}</div>}
    </section>
  );
}

/** The suppliers' accounts, and the suppliers we owe who have none saved. */
export function Suppliers({ accounts, waiting, edit }: { accounts: SavedAccount[]; waiting: Waiting[]; edit: boolean }) {
  const router = useRouter();
  const [find, setFind] = useState(""), [open, setOpen] = useState<string | null>(null), [all, setAll] = useState(false), [err, setErr] = useState<string | null>(null);
  const hit = (s: string) => s.toLowerCase().includes(find.trim().toLowerCase());
  const mine = useMemo(() => accounts.filter((a) => [a.party, a.holder, a.account, a.bank, a.ifsc].some((x) => (x ?? "").toLowerCase().includes(find.trim().toLowerCase()))), [accounts, find]);
  const without = waiting.filter((w) => hit(w.party)), shown = all || find ? without : without.slice(0, 8);
  async function close(a: SavedAccount) {
    setErr(null);
    const r = await closeBank(a.id, true).catch(() => ({ ok: false as const, error: "The connection failed." }));
    if (!r.ok) { setErr(r.error); return; }
    offerUndo({ label: `${a.party}'s bank account removed`, undo: async () => { const u = await closeBank(a.id, false); router.refresh(); return u; } });
    router.refresh();
  }
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-2">
        <input value={find} onChange={(e) => setFind(e.target.value)} placeholder="Supplier, bank or account number" aria-label="Search suppliers" className="w-full rounded-full border border-line bg-field px-3.5 py-1.5 text-[0.9rem] sm:w-80" />
        {edit && <button type="button" className={small + " ml-auto"} onClick={() => setOpen(open === "new" ? null : "new")}><Plus className="h-3.5 w-3.5" />Add a supplier&apos;s account</button>}
      </div>
      {err && <p className="text-[0.86rem] text-bad">{err}</p>}
      {open === "new" && <section className="rounded-lg border border-line bg-card p-4"><BankForm whose={{ side: "supplier", party: "" }} askName start={null} onDone={() => setOpen(null)} onCancel={() => setOpen(null)} /></section>}
      <section className="rounded-lg border border-line bg-card">
        <h3 className="border-b border-line px-4 py-3 font-display text-[1rem] font-bold">Saved suppliers ({accounts.length})</h3>
        {mine.length === 0 ? <p className="px-4 py-8 text-center text-[0.9rem] text-muted">{find ? "No saved supplier matches." : "No supplier's account is saved yet. It is saved by itself the first time an RTGS form is made, or enter it here."}</p>
          : <ul className="divide-y divide-line">{mine.map((a) => (
            <li key={a.id} className="px-4 py-3">
              {open === a.id ? <><p className="mb-3 font-semibold">{a.party}</p><BankForm whose={{ side: "supplier", party: a.party! }} start={a} onDone={() => setOpen(null)} onCancel={() => setOpen(null)} /></> : (
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 flex-1 basis-80"><p className="mb-1.5 font-semibold">{a.party}</p><Details a={a} /><p className="mt-1.5 text-[0.78rem] text-muted">{saved(a)}</p></div>
                  <span className="flex flex-wrap gap-2"><CopyIt a={a} />{edit && <><button type="button" className={small} onClick={() => setOpen(a.id)}><PencilLine className="h-3.5 w-3.5" />Change</button><button type="button" className={small + " text-muted hover:text-bad"} onClick={() => void close(a)} title="Take it out of use; it can be put back"><Trash2 className="h-3.5 w-3.5" />Remove</button></>}</span>
                </div>)}
            </li>))}</ul>}
      </section>
      {without.length > 0 && (
        <section className="rounded-lg border border-line bg-card">
          <h3 className="border-b border-line px-4 py-3 font-display text-[1rem] font-bold">We owe them, and no account is saved ({without.length})</h3>
          <ul className="divide-y divide-line">{shown.map((w) => { const k = `w-${w.party}`; return (
            <li key={k} className="px-4 py-2.5">
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1"><span className="min-w-0 flex-1 basis-60 font-medium">{w.party}</span><span className="text-[0.86rem] text-muted">₹{inr.format(w.pending)} on {w.invoices} invoice{w.invoices === 1 ? "" : "s"}</span>
                {edit && open !== k && <button type="button" className={small} onClick={() => setOpen(k)}><Plus className="h-3.5 w-3.5" />{w.link ? "Read from the bill" : "Enter"}</button>}</div>
              {open === k && <div className="mt-3"><BankForm whose={{ side: "supplier", party: w.party }} start={null} bill={w.link} invoice={w.invoice} onDone={() => setOpen(null)} onCancel={() => setOpen(null)} /></div>}
            </li>); })}</ul>
          {shown.length < without.length && <button type="button" onClick={() => setAll(true)} className="w-full border-t border-line px-4 py-2.5 text-[0.86rem] font-medium text-brand hover:underline">Show all {without.length}</button>}
        </section>
      )}
    </div>
  );
}
