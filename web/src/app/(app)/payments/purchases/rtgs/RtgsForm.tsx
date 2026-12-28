"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, Check, Download, Eye, ExternalLink, FileUp, Loader2, RefreshCw, Save } from "lucide-react";
import { sameAccount as sameBank, tail, type SavedAccount } from "@/lib/bank/model";
import { rupeesInWords } from "@/lib/rupeesWords";
import { saveBank } from "../../bank/actions";

type Read = { holder: string; bank: string; account: string; branch: string; ifsc: string; invoice_total: string; warnings: string[]; model: string };
type Remitter = { name: string; account: string; mobile: string; tel: string; email: string; address: string };
const field = "w-full rounded-md border border-line bg-field px-2.5 py-1.5 text-[0.9rem] focus:border-brand disabled:opacity-60";
const lab = "block text-[0.8rem] font-medium";
const inr = new Intl.NumberFormat("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const EMPTY: Remitter = { name: "", account: "", mobile: "", tel: "", email: "", address: "" };

/** Prepares HDFC's RTGS / NEFT form for one purchase invoice: the app reads the supplier's bank details off the bill, the person checks and changes
 *  anything on the screen, looks at the filled form, and downloads it as a PDF ready to print and sign. */
export function RtgsForm({ supplier, invoiceNo, entity, link, invoiceAmount, pending, drive, remitter: savedRemitter, canSaveRemitter, known }: {
  supplier: string; invoiceNo: string; entity: "SPF" | "SAI"; link: string | null; invoiceAmount: number; pending: number | null; today: string; drive: boolean;
  remitter: Partial<Remitter> | null; canSaveRemitter: boolean;
  known: SavedAccount | null; // the account saved for this supplier: it fills the form, and the bill is compared with it
}) {
  const start = pending != null && pending > 0 ? pending : invoiceAmount;
  const [state, setState] = useState<"idle" | "reading" | "done" | "error">(known ? "done" : link && drive ? "reading" : "idle");
  const [err, setErr] = useState<string | null>(!known && link && !drive ? "This server cannot open the bill in Drive yet, so upload the invoice file instead." : null);
  const [read, setRead] = useState<Read | null>(null);
  // the supplier (beneficiary)
  const [holder, setHolder] = useState(known?.holder ?? ""); const [account, setAccount] = useState(known?.account ?? ""); const [again, setAgain] = useState("");
  const [bank, setBank] = useState(known?.bank ?? ""); const [branch, setBranch] = useState(known?.branch ?? ""); const [ifsc, setIfsc] = useState(known?.ifsc ?? "");
  // the bill against the saved account: read quietly while the form is already filled
  const [compare, setCompare] = useState<"" | "reading" | "same" | "different" | "unread">(known && link && drive ? "reading" : "");
  const [kept, setKept] = useState<SavedAccount | null>(known), [bankMsg, setBankMsg] = useState<{ ok: boolean; text: string; ask?: boolean } | null>(null);
  const [benAddress, setBenAddress] = useState(""); const [benContact, setBenContact] = useState("");
  const [acType, setAcType] = useState<"Resident" | "Non Resident" | "FCRA">("Resident");
  // the payment
  const [amount, setAmount] = useState(String(start));
  const [mode, setMode] = useState<"RTGS" | "NEFT">(start >= 200000 ? "RTGS" : "NEFT");
  const [purpose, setPurpose] = useState("Payment against invoice");
  const [remarks, setRemarks] = useState(`Invoice ${invoiceNo}`);
  const [chequeNo, setChequeNo] = useState(""); const [time, setTime] = useState("");
  const [verify, setVerify] = useState<"" | "bank" | "self">("");
  // our side, the same for everyone
  const [me, setMe] = useState<Remitter>({ ...EMPTY, ...(savedRemitter ?? {}) });
  const [meSaved, setMeSaved] = useState<Remitter>({ ...EMPTY, ...(savedRemitter ?? {}) });
  const [meMsg, setMeMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [savingMe, setSavingMe] = useState(false);

  const [checked, setChecked] = useState(false);
  const [busy, setBusy] = useState<"" | "preview" | "pdf">("");
  const [preview, setPreview] = useState<string | null>(null);
  const [previewOf, setPreviewOf] = useState(""); // the details the preview was made from
  const file = useRef<HTMLInputElement>(null);
  const ran = useRef(false);

  const apply = useCallback((r: Read) => { setRead(r); setHolder(r.holder); setAccount(r.account); setAgain(""); setBank(r.bank); setBranch(r.branch); setIfsc(r.ifsc); setChecked(false); setState("done"); }, []);
  const fail = (m: string) => { setErr(m); setState("error"); };

  const readFromBill = useCallback(async () => {
    setState("reading"); setErr(null);
    try {
      const res = await fetch("/api/payments/rtgs/read", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ link, supplier }) });
      const j = (await res.json().catch(() => ({}))) as Read & { ok?: boolean; error?: string };
      if (!res.ok || !j.ok) { fail(j.error ?? "The bill could not be read."); return; }
      apply(j);
    } catch { fail("The connection failed. Please try again."); }
  }, [link, supplier, apply]);
  const compareWithBill = useCallback(async (saved: SavedAccount) => {
    try {
      const res = await fetch("/api/payments/rtgs/read", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ link, supplier }) });
      const j = (await res.json().catch(() => ({}))) as Read & { ok?: boolean };
      if (!res.ok || !j.ok || !j.account || !j.ifsc) { setCompare("unread"); return; }
      setRead({ ...j, warnings: [] }); setCompare(sameBank(j, saved) ? "same" : "different");
    } catch { setCompare("unread"); }
  }, [link, supplier]);
  useEffect(() => { if (link && drive && !ran.current) { ran.current = true; void Promise.resolve().then(() => (known ? compareWithBill(known) : readFromBill())); } }, [link, drive, known, compareWithBill, readFromBill]);

  async function upload(f: File | undefined) {
    if (!f) return;
    setState("reading"); setErr(null);
    const fd = new FormData(); fd.set("file", f); fd.set("supplier", supplier);
    try {
      const res = await fetch("/api/payments/rtgs/read", { method: "POST", body: fd });
      const j = (await res.json().catch(() => ({}))) as Read & { ok?: boolean; error?: string };
      if (!res.ok || !j.ok) { fail(j.error ?? "The file could not be read."); return; }
      apply(j);
    } catch { fail("The connection failed. Please try again."); }
  }

  async function saveMe() {
    setSavingMe(true); setMeMsg(null);
    try {
      const res = await fetch("/api/payments/rtgs/remitter", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ entity, details: me }) });
      const j = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (res.ok && j.ok) { setMeSaved(me); setMeMsg({ ok: true, text: `Saved for everyone (${entity})` }); }
      else setMeMsg({ ok: false, text: j.error ?? "Not saved." });
    } catch { setMeMsg({ ok: false, text: "The connection failed. Please try again." }); } finally { setSavingMe(false); }
  }

  const amt = Number(amount);
  const accountOk = /^\d{9,18}$/.test(account), ifscOk = /^[A-Z]{4}0[A-Z0-9]{6}$/.test(ifsc.toUpperCase());
  const fromSaved = kept !== null && sameBank({ account, ifsc }, kept); // checked and typed twice when it was saved
  const sameAccount = fromSaved || (again.length > 0 && again === account);
  const ourAccountOk = !me.account || /^\d{9,18}$/.test(me.account);
  const words = useMemo(() => (amt > 0 ? rupeesInWords(amt) : ""), [amt]);
  const ready = holder.trim() && accountOk && ifscOk && sameAccount && ourAccountOk && verify && checked && amt > 0;
  const mismatch = read && Number(read.invoice_total) > 0 && Math.abs(Number(read.invoice_total) - invoiceAmount) > 1;
  const meChanged = JSON.stringify(me) !== JSON.stringify(meSaved);
  const body = () => JSON.stringify({ mode, time, chequeNo, remitter: me, holder, benAddress, benContact, account, bank, branch, ifsc, acType, purpose, amount: amt, remarks, verify, invoiceNo });

  // a preview made before a change no longer matches: say so instead of showing an old form as if it were current
  const stale = preview != null && previewOf !== body();

  async function keep(change: boolean) {
    const a = { holder, bank, branch, account, ifsc: ifsc.toUpperCase(), type: "Current" };
    const r = await saveBank({ side: "supplier", party: supplier }, a, { source: read ? "bill" : "typed", invoice: read ? invoiceNo : null }, change).catch(() => ({ ok: false as const, error: "The connection failed.", ask: false }));
    if (r.ok) { setKept({ ...a, id: r.id ?? "", side: "supplier", entity: null, party: supplier, source: "typed", invoice: invoiceNo, by: null, on: "today" }); setBankMsg({ ok: true, text: `Saved for ${supplier}: the next form fills itself.` }); }
    else setBankMsg({ ok: false, text: r.error.replace(/^Please check:\s*/, ""), ask: r.ask });
  }

  async function make(kind: "preview" | "pdf") {
    setBusy(kind); setErr(null);
    const sent = body();
    try {
      const res = await fetch(`/api/payments/rtgs/pdf${kind === "preview" ? "?as=png" : ""}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: sent });
      if (!res.ok) { const j = (await res.json().catch(() => ({}))) as { error?: string }; setErr(j.error ?? "The form could not be made."); return; }
      const url = URL.createObjectURL(await res.blob());
      if (kind === "preview") {
        if (preview) URL.revokeObjectURL(preview);
        setPreview(url); setPreviewOf(sent);
        return;
      }
      const a = document.createElement("a"); a.href = url; a.download = `rtgs-${invoiceNo.replace(/[^\w.-]+/g, "-")}.pdf`; document.body.appendChild(a); a.click(); a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 2000);
      if (canSaveRemitter && !fromSaved && !kept) await keep(false); // the first form for a supplier saves the account that was checked
    } catch { setErr("The connection failed. Please try again."); } finally { setBusy(""); }
  }

  const why = !holder.trim() || !accountOk || !ifscOk ? "Fill the supplier's name, a valid account number and a valid IFSC."
    : !sameAccount ? "Type the supplier's account number again; it must match."
    : !ourAccountOk ? "Our account number should be 9 to 18 digits."
    : !verify ? "Choose option 1 or 2 for the account name check."
    : !checked ? "Tick the box once you have checked the details." : "Enter the amount.";

  return (
    <div className="space-y-5">
      <div className="grid gap-5 xl:grid-cols-[1fr_24rem]">
        <div className="space-y-5">
          <section className="rounded-lg border border-line bg-card p-4">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-display text-[1rem] font-bold">1. The supplier (beneficiary)</h3>
              <div className="flex flex-wrap items-center gap-2 text-[0.82rem]">
                {link && <a href={link} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 font-medium text-brand hover:underline">Open the bill<ExternalLink className="h-3.5 w-3.5" /></a>}
                {link && drive && <button type="button" onClick={() => void readFromBill()} disabled={state === "reading"} className="inline-flex items-center gap-1 rounded-md border border-line px-2 py-1 font-medium hover:bg-surface"><RefreshCw className="h-3.5 w-3.5" />Read again</button>}
                <button type="button" onClick={() => file.current?.click()} disabled={state === "reading"} className="inline-flex items-center gap-1 rounded-md border border-line px-2 py-1 font-medium hover:bg-surface"><FileUp className="h-3.5 w-3.5" />Upload an invoice file</button>
                <input ref={file} type="file" accept="application/pdf,image/png,image/jpeg,image/webp" className="hidden" onChange={(e) => { void upload(e.target.files?.[0]); e.target.value = ""; }} />
              </div>
            </div>
            {state === "reading" && <p className="flex items-center gap-2 py-6 text-[0.9rem] text-muted"><Loader2 className="h-4 w-4 animate-spin" />Reading the supplier&apos;s bank details from the bill…</p>}
            {state === "error" && err && <p className="mb-3 rounded-md bg-bad-soft px-3 py-2 text-[0.88rem] text-bad">{err}</p>}
            {state === "idle" && err && <p className="mb-3 rounded-md bg-warn-soft px-3 py-2 text-[0.88rem] text-warn">{err}</p>}
            {state === "idle" && !err && <p className="mb-3 text-[0.9rem] text-muted">This invoice has no bill file linked. Upload the supplier&apos;s invoice (PDF or picture) to read its bank details, or type them in.</p>}
            {read && read.warnings.length > 0 && (
              <ul className="mb-3 space-y-1 rounded-md bg-warn-soft px-3 py-2 text-[0.84rem] text-warn">
                {read.warnings.map((w, i) => <li key={i} className="flex gap-2"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />{w}</li>)}
              </ul>
            )}
            {mismatch && <p className="mb-3 rounded-md bg-warn-soft px-3 py-2 text-[0.84rem] text-warn">The bill&apos;s total (₹{inr.format(Number(read!.invoice_total))}) is not the invoice amount in the sheet (₹{inr.format(invoiceAmount)}). Check that this is the right bill.</p>}
            {kept && fromSaved && compare !== "different" && <p className="mb-3 flex flex-wrap items-center gap-2 rounded-md bg-ok-soft px-3 py-2 text-[0.86rem] text-ok"><Check className="h-4 w-4 shrink-0" />Filled from the saved account{kept.by ? `, entered by ${kept.by} on ${kept.on}` : ""}.
              {compare === "reading" && <span className="inline-flex items-center gap-1.5 text-muted"><Loader2 className="h-3.5 w-3.5 animate-spin" />Comparing it with the bill…</span>}{compare === "same" && " This bill shows the same account."}{compare === "unread" && <span className="text-muted">The bill could not be compared: check it yourself.</span>}</p>}
            {compare === "different" && kept && read && (
              <div role="alert" className="mb-3 space-y-2 rounded-md border border-bad/50 bg-bad-soft px-3 py-2.5 text-[0.88rem] text-bad">
                <p className="flex gap-2 font-semibold"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />This bill shows a different account: {read.bank} {tail(read.account)}, {read.ifsc}. The saved one is {kept.bank} {tail(kept.account)}, {kept.ifsc}.</p>
                <p>Before paying, call the supplier on a number you already had, not one from the bill or a mail. A changed account is a common way to steal a payment.</p>
                {fromSaved ? <button type="button" onClick={() => apply({ ...read, warnings: [] })} className="rounded-md border border-bad px-2.5 py-1 font-medium hover:bg-card">Use the account on the bill</button> : <button type="button" onClick={() => { setHolder(kept.holder); setAccount(kept.account); setBank(kept.bank); setBranch(kept.branch); setIfsc(kept.ifsc); setAgain(""); setChecked(false); }} className="rounded-md border border-bad px-2.5 py-1 font-medium hover:bg-card">Go back to the saved account</button>}
              </div>)}
            {state !== "reading" && (
              <div className="grid gap-3 sm:grid-cols-2">
                <label className={lab + " sm:col-span-2"}>Name (account holder)<input value={holder} onChange={(e) => setHolder(e.target.value)} className={field + " mt-1"} autoComplete="off" /></label>
                <label className={lab}>Account number<input value={account} onChange={(e) => setAccount(e.target.value.replace(/\D/g, ""))} inputMode="numeric" className={field + " mt-1 font-mono" + (account && !accountOk ? " border-bad" : "")} autoComplete="off" /></label>
                {!fromSaved && <label className={lab}>Type the account number again<input value={again} onChange={(e) => setAgain(e.target.value.replace(/\D/g, ""))} inputMode="numeric" className={field + " mt-1 font-mono" + (again && !sameAccount ? " border-bad" : "")} autoComplete="off" onPaste={(e) => e.preventDefault()} /></label>}
                <label className={lab}>Bank<input value={bank} onChange={(e) => setBank(e.target.value)} className={field + " mt-1"} autoComplete="off" /></label>
                <label className={lab}>IFSC code<input value={ifsc} onChange={(e) => setIfsc(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ""))} maxLength={11} className={field + " mt-1 font-mono" + (ifsc && !ifscOk ? " border-bad" : "")} autoComplete="off" /></label>
                <label className={lab}>Branch<input value={branch} onChange={(e) => setBranch(e.target.value)} className={field + " mt-1"} autoComplete="off" /></label>
                <label className={lab}>Account type<select value={acType} onChange={(e) => setAcType(e.target.value as typeof acType)} className={field + " mt-1"}><option>Resident</option><option>Non Resident</option><option>FCRA</option></select></label>
                <label className={lab + " sm:col-span-2"}>Address <span className="font-normal text-muted">(optional)</span><input value={benAddress} onChange={(e) => setBenAddress(e.target.value)} className={field + " mt-1"} autoComplete="off" /></label>
                <label className={lab}>Contact number <span className="font-normal text-muted">(optional)</span><input value={benContact} onChange={(e) => setBenContact(e.target.value)} className={field + " mt-1"} autoComplete="off" /></label>
              </div>
            )}
          </section>

          <section className="rounded-lg border border-line bg-card p-4">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-display text-[1rem] font-bold">2. Our side ({entity}) <span className="text-[0.8rem] font-normal text-muted">saved for everyone</span></h3>
              {meMsg && <span className={"inline-flex items-center gap-1 text-[0.82rem] font-semibold " + (meMsg.ok ? "text-ok" : "text-bad")}>{meMsg.ok && <Check className="h-3.5 w-3.5" />}{meMsg.text}</span>}
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className={lab + " sm:col-span-2"}>Customer&apos;s name (as on our HDFC account)<input value={me.name} disabled={!canSaveRemitter} onChange={(e) => setMe({ ...me, name: e.target.value })} className={field + " mt-1"} autoComplete="off" /></label>
              <label className={lab}>Our HDFC account number<input value={me.account} disabled={!canSaveRemitter} onChange={(e) => setMe({ ...me, account: e.target.value.replace(/\D/g, "") })} inputMode="numeric" className={field + " mt-1 font-mono" + (!ourAccountOk ? " border-bad" : "")} autoComplete="off" /></label>
              <label className={lab}>Mobile<input value={me.mobile} disabled={!canSaveRemitter} onChange={(e) => setMe({ ...me, mobile: e.target.value })} className={field + " mt-1"} autoComplete="off" /></label>
              <label className={lab}>Telephone<input value={me.tel} disabled={!canSaveRemitter} onChange={(e) => setMe({ ...me, tel: e.target.value })} className={field + " mt-1"} autoComplete="off" /></label>
              <label className={lab}>E-mail<input value={me.email} disabled={!canSaveRemitter} onChange={(e) => setMe({ ...me, email: e.target.value })} className={field + " mt-1"} autoComplete="off" /></label>
              <label className={lab + " sm:col-span-2"}>Address<input value={me.address} disabled={!canSaveRemitter} onChange={(e) => setMe({ ...me, address: e.target.value })} className={field + " mt-1"} autoComplete="off" /></label>
            </div>
            {canSaveRemitter ? (
              <button type="button" onClick={() => void saveMe()} disabled={!meChanged || savingMe || !ourAccountOk} className="mt-3 inline-flex items-center gap-1.5 rounded-md border border-line bg-card px-3 py-1.5 text-[0.84rem] font-semibold hover:border-brand disabled:opacity-50">
                {savingMe ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}Save our details
              </button>
            ) : <p className="mt-3 text-[0.8rem] text-muted">Only the owner, an administrator, an approver or accounts can change these.</p>}
          </section>
        </div>

        <div className="h-fit space-y-4 rounded-lg border border-line bg-card p-4">
          <h3 className="font-display text-[1rem] font-bold">3. Payment</h3>
          <label className={lab}>Amount to be credited (₹)<input value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^\d.]/g, ""))} inputMode="decimal" className={field + " mt-1 text-[1rem] font-semibold"} /></label>
          <p className="-mt-2 text-[0.78rem] text-muted">{pending != null && pending > 0 && pending !== invoiceAmount ? `Still to pay on this invoice: ₹${inr.format(pending)} (invoice total ₹${inr.format(invoiceAmount)})` : `Invoice total ₹${inr.format(invoiceAmount)}`}</p>
          {words && <p className="rounded-md bg-surface px-3 py-2 text-[0.84rem]">{words}</p>}
          <label className={lab}>Transfer by<select value={mode} onChange={(e) => setMode(e.target.value as "RTGS" | "NEFT")} className={field + " mt-1"}><option value="RTGS">RTGS</option><option value="NEFT">NEFT</option></select></label>
          {mode === "NEFT" && amt >= 200000 && <p className="text-[0.78rem] text-warn">RTGS is usually used from ₹2,00,000 upward.</p>}
          {mode === "RTGS" && amt > 0 && amt < 200000 && <p className="text-[0.78rem] text-warn">RTGS needs at least ₹2,00,000. Use NEFT for a smaller amount.</p>}
          <label className={lab}>Purpose<input value={purpose} onChange={(e) => setPurpose(e.target.value.slice(0, 80))} className={field + " mt-1"} autoComplete="off" /></label>
          <label className={lab}>Remarks<input value={remarks} onChange={(e) => setRemarks(e.target.value.slice(0, 140))} className={field + " mt-1"} autoComplete="off" /></label>
          <div className="grid grid-cols-2 gap-3">
            <label className={lab}>Cheque no <span className="font-normal text-muted">(optional)</span><input value={chequeNo} onChange={(e) => setChequeNo(e.target.value.slice(0, 20))} className={field + " mt-1"} autoComplete="off" /></label>
            <label className={lab}>Time <span className="font-normal text-muted">(optional)</span><input value={time} onChange={(e) => setTime(e.target.value.slice(0, 10))} placeholder="e.g. 11:30" className={field + " mt-1"} autoComplete="off" /></label>
          </div>
          <fieldset className="space-y-1.5 rounded-md border border-line px-3 py-2 text-[0.83rem]">
            <legend className="px-1 text-[0.8rem] font-medium">Account name check (the bank asks for one)</legend>
            <label className="flex items-start gap-2"><input type="radio" name="verify" checked={verify === "bank"} onChange={() => setVerify("bank")} className="mt-0.5" /><span><b>Option 1:</b> HDFC Bank to verify the supplier&apos;s account name</span></label>
            <label className="flex items-start gap-2"><input type="radio" name="verify" checked={verify === "self"} onChange={() => setVerify("self")} className="mt-0.5" /><span><b>Option 2:</b> we have verified the account number, IFSC and name ourselves</span></label>
          </fieldset>
          <label className="flex items-start gap-2 rounded-md border border-line bg-surface/60 px-3 py-2 text-[0.84rem]">
            <input type="checkbox" checked={checked} onChange={(e) => setChecked(e.target.checked)} className="mt-0.5" />
            <span>I have checked the account number, the IFSC and the name against the supplier&apos;s bill.</span>
          </label>
          <div className="grid grid-cols-2 gap-2">
            <button type="button" disabled={!ready || !!busy} onClick={() => void make("preview")} className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-line bg-card px-3 py-2.5 text-sm font-medium hover:border-brand disabled:opacity-50">
              {busy === "preview" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Eye className="h-4 w-4" />}Preview
            </button>
            <button type="button" disabled={!ready || !!busy} onClick={() => void make("pdf")} className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-brand px-3 py-2.5 text-sm font-medium text-white hover:bg-brand-dark disabled:opacity-50">
              {busy === "pdf" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}Download PDF
            </button>
          </div>
          {bankMsg && <div className={"space-y-1.5 text-[0.82rem] " + (bankMsg.ok ? "text-ok" : "text-bad")}><p>{bankMsg.text}</p>{bankMsg.ask && <button type="button" onClick={() => void keep(true)} className="rounded-md border border-bad px-2.5 py-1 font-medium">Yes, the change is confirmed: save it</button>}</div>}
          {canSaveRemitter && kept && !fromSaved && ready && !bankMsg?.ask && <button type="button" onClick={() => void keep(false)} className="text-[0.82rem] font-medium text-brand hover:underline">Save this as {supplier}&apos;s account from now on</button>}
          {!ready && state !== "reading" && <p className="text-[0.78rem] text-muted">{why}</p>}
          {meChanged && canSaveRemitter && <p className="text-[0.78rem] text-muted">Our details were changed but not saved: the form uses them as typed; save them for next time.</p>}
          {err && state !== "error" && <p className="text-[0.84rem] text-bad">{err}</p>}
          <p className="text-[0.76rem] text-muted">The downloaded PDF is HDFC&apos;s own form. Its boxes can still be changed in a PDF reader before printing. Signatures stay blank.</p>
        </div>
      </div>

      {preview && (
        <section className="rounded-lg border border-line bg-card p-4">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-display text-[1rem] font-bold">The filled form</h3>
            {stale && <span className="text-[0.82rem] font-semibold text-warn">Something was changed after this preview: press Preview again.</span>}
          </div>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={preview} alt="The filled HDFC RTGS / NEFT form" className={"mx-auto w-full max-w-3xl rounded border border-line bg-white" + (stale ? " opacity-50" : "")} />
        </section>
      )}
    </div>
  );
}
