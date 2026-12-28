"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { FileUp, Loader2, Save, Sparkles, TriangleAlert } from "lucide-react";
import { EMPTY, TYPES, blocked, checkBank, type Account } from "@/lib/bank/model";
import { saveBank, type Whose } from "./actions";

const field = "mt-1 w-full rounded-md border border-line bg-field px-2.5 py-1.5 text-[0.9rem] focus:border-brand";
const lab = "block text-[0.8rem] font-medium";
type Read = { ok?: boolean; error?: string; holder: string; bank: string; account: string; branch: string; ifsc: string; warnings: string[] };

/** Entering or changing one bank account. A number read from a bill or typed in must be typed a second time: a wrong digit sends money to a stranger. */
export function BankForm({ whose, start, bill, invoice, askName, onDone, onCancel }: { whose: Whose; start: Account | null; bill?: string | null; invoice?: string | null; askName?: boolean; onDone: () => void; onCancel?: () => void }) {
  const router = useRouter();
  const [a, setA] = useState<Account>(start ?? EMPTY), [again, setAgain] = useState(""), [party, setParty] = useState(whose.side === "supplier" ? whose.party : "");
  const [busy, setBusy] = useState<"" | "read" | "save">(""), [err, setErr] = useState<string | null>(null), [warn, setWarn] = useState<string[]>([]), [ask, setAsk] = useState<string | null>(null);
  const [source, setSource] = useState<"typed" | "bill">("typed"), file = useRef<HTMLInputElement>(null);
  const set = (o: Partial<Account>) => { setA((x) => ({ ...x, ...o })); setAsk(null); };
  const changed = !start || a.account !== start.account, twice = !changed || again === a.account;

  async function read(f?: File) {
    setBusy("read"); setErr(null); setWarn([]);
    try {
      let r: Response;
      if (f) { const fd = new FormData(); fd.set("file", f); fd.set("supplier", party); r = await fetch("/api/payments/rtgs/read", { method: "POST", body: fd }); }
      else r = await fetch("/api/payments/rtgs/read", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ link: bill, supplier: party }) });
      const j = (await r.json().catch(() => ({}))) as Read;
      if (!r.ok || !j.ok) { setErr(j.error ?? "The bill could not be read."); return; }
      set({ holder: j.holder, bank: j.bank, branch: j.branch, account: j.account, ifsc: j.ifsc }); setAgain(""); setWarn(j.warnings ?? []); setSource("bill");
    } catch { setErr("The connection failed. Please try again."); } finally { setBusy(""); }
  }
  async function save(change: boolean) {
    const wrong = blocked(a) ?? (whose.side === "supplier" && !party.trim() ? "Write the supplier's name." : !twice ? "Type the account number again: it must match." : null);
    if (wrong) { setErr(wrong); return; }
    setBusy("save"); setErr(null);
    try {
      const r = await saveBank(whose.side === "supplier" ? { side: "supplier", party } : whose, a, { source, invoice: source === "bill" ? invoice : null }, change);
      if (r.ok) { router.refresh(); onDone(); } else if (r.ask) setAsk(r.error.replace(/^Please check:\s*/, "")); else setErr(r.error);
    } catch { setErr("The connection failed. Please try again."); } finally { setBusy(""); }
  }
  const hints = a.account && a.ifsc.length === 11 ? checkBank(a, whose.side === "supplier" ? party : undefined).filter((w) => !/not found/.test(w)) : [];

  return (
    <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); void save(false); }}>
      {whose.side === "supplier" && (
        <div className="flex flex-wrap items-center gap-2 text-[0.84rem]">
          {bill && <button type="button" disabled={busy !== ""} onClick={() => void read()} className="inline-flex items-center gap-1.5 rounded-md border border-line px-2.5 py-1.5 font-medium hover:bg-surface disabled:opacity-50"><Sparkles className="h-4 w-4 text-brand" />Read it from the latest bill{invoice ? ` (${invoice})` : ""}</button>}
          <button type="button" disabled={busy !== ""} onClick={() => file.current?.click()} className="inline-flex items-center gap-1.5 rounded-md border border-line px-2.5 py-1.5 font-medium hover:bg-surface disabled:opacity-50"><FileUp className="h-4 w-4" />Read it from a file</button>
          <input ref={file} type="file" accept="application/pdf,image/png,image/jpeg,image/webp" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) void read(f); e.target.value = ""; }} />
          {busy === "read" && <span className="inline-flex items-center gap-1.5 text-muted"><Loader2 className="h-4 w-4 animate-spin" />Reading the bill…</span>}
        </div>
      )}
      {(warn.length > 0 || hints.length > 0) && <ul className="space-y-1 rounded-md bg-warn-soft px-3 py-2 text-[0.84rem] text-warn">{[...new Set([...warn, ...hints])].map((w) => <li key={w} className="flex gap-2"><TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" />{w}</li>)}</ul>}
      <div className="grid gap-3 sm:grid-cols-2">
        {askName && <label className={lab + " sm:col-span-2"}>Supplier, as written in the payment sheet<input value={party} onChange={(e) => setParty(e.target.value)} className={field} autoComplete="off" /></label>}
        <label className={lab + " sm:col-span-2"}>Account holder<input value={a.holder} onChange={(e) => set({ holder: e.target.value })} className={field} autoComplete="off" /></label>
        <label className={lab}>Account number<input value={a.account} onChange={(e) => set({ account: e.target.value.replace(/\D/g, "") })} inputMode="numeric" className={field + " font-mono"} autoComplete="off" /></label>
        {changed ? <label className={lab}>Type the account number again<input value={again} onChange={(e) => setAgain(e.target.value.replace(/\D/g, ""))} onPaste={(e) => e.preventDefault()} inputMode="numeric" className={field + " font-mono" + (again && !twice ? " border-bad" : "")} autoComplete="off" /></label> : <span className="hidden sm:block" />}
        <label className={lab}>IFSC<input value={a.ifsc} onChange={(e) => set({ ifsc: e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, "") })} maxLength={11} className={field + " font-mono"} autoComplete="off" /></label>
        <label className={lab}>Bank<input value={a.bank} onChange={(e) => set({ bank: e.target.value })} className={field} autoComplete="off" /></label>
        <label className={lab}>Branch<input value={a.branch} onChange={(e) => set({ branch: e.target.value })} className={field} autoComplete="off" /></label>
        <label className={lab}>Type of account<select value={a.type} onChange={(e) => set({ type: e.target.value })} className={field}>{[...new Set([...TYPES, a.type])].map((t) => <option key={t}>{t}</option>)}</select></label>
      </div>
      {ask && (
        <div role="alert" className="space-y-2 rounded-md border border-bad/50 bg-bad-soft px-3 py-2.5 text-[0.88rem] text-bad">
          <p className="flex gap-2 font-medium"><TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" />{ask}</p>
          <button type="button" disabled={busy !== ""} onClick={() => void save(true)} className="rounded-md border border-bad px-3 py-1.5 font-semibold hover:bg-card">Yes, the change is confirmed: save it</button>
        </div>
      )}
      {err && <p className="text-[0.86rem] text-bad" role="alert">{err}</p>}
      <div className="flex gap-2">
        <button type="submit" disabled={busy !== "" || Boolean(ask)} className="inline-flex items-center gap-1.5 rounded-lg bg-brand px-4 py-2 text-sm font-medium text-white hover:bg-brand-dark disabled:opacity-50">{busy === "save" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}Save</button>
        {onCancel && <button type="button" onClick={onCancel} className="rounded-lg border border-line px-4 py-2 text-sm font-medium hover:bg-surface">Cancel</button>}
      </div>
    </form>
  );
}
