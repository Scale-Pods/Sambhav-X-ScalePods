"use client";

import { useEffect, useState } from "react";
import { BellRing, Loader2, TriangleAlert, X } from "lucide-react";
import { buildReminder, dmy, type Tone } from "@/lib/reminderMail";
import { openCompose, type ComposeInit } from "@/lib/mail/compose";
import { addressesIn, isOurs } from "@/lib/mail/ours";
import type { Entity, MailClue } from "@/lib/mail/remind";
import { reminderFor, reminderForMail, type Found, type Statement } from "./remindActions";

const inr = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 0 });
const rs = (n: number) => "₹" + inr.format(Math.round(n));
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;
const day = (iso: string) => new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" }).format(new Date(iso));
const key = (p: string, e: Entity) => `${e}|${p}`;
const CO: Record<Entity, string> = { SPF: "SPF", SAI: "Sai" };
const field = "w-full rounded-md border border-line bg-field px-2.5 py-1.5 text-[0.9rem] focus:border-brand";

/** A payment reminder written into the open conversation: who it is for (found from the mail, the person can change it), what they owe, and the mail window with the statement filled in. */
export function RemindPanel({ clue, reply, onClose }: { clue: MailClue; reply: () => ComposeInit; onClose: () => void }) {
  const [found, setFound] = useState<Found | null>(null);
  const [st, setSt] = useState<Statement | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [tone, setTone] = useState<Tone>("statement");
  const show = (s: Statement | null) => { setSt(s); if (s) setTone(s.history.length > 0 || s.overdue.some((r) => r.days > 30) ? "firm" : "statement"); };

  useEffect(() => {
    let live = true;
    reminderForMail(clue).then((f) => { if (!live) return; setFound(f); if (f.ok) show(f.first); }).catch(() => { if (live) setFound({ ok: false, error: "The connection failed. Please try again." }); });
    return () => { live = false; };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps -- the panel is made anew for each conversation

  async function choose(v: string) {
    setErr(null);
    if (!v) { show(null); return; }
    const at = v.indexOf("|");
    setBusy(true);
    try { const r = await reminderFor(v.slice(at + 1), v.slice(0, at) as Entity); if (r.ok) show(r.s); else setErr(r.error); } catch { setErr("The connection failed. Please try again."); } finally { setBusy(false); }
  }

  const guesses = found?.ok ? found.guesses : [];
  const guess = st ? guesses.find((g) => g.party === st.party && g.entity === st.entity) : undefined;
  const total = st?.overdue.reduce((a, r) => a + r.balance, 0) ?? 0;
  const oldest = st?.overdue.reduce((a, r) => Math.max(a, r.days), 0) ?? 0;
  const others = found?.ok ? found.owing.filter((o) => !guesses.some((g) => g.party === o.party && g.entity === o.entity)) : [];

  const inside = !clue.people.some((a) => !isOurs(a)) || (() => { const r = reply(); return !addressesIn(`${r.to},${r.cc}`).some((a) => !isOurs(a)); })();

  function write() {
    if (!st) return;
    const mail = buildReminder({ entity: st.entity, party: st.party, asOf: st.asOf, tone, overdue: st.overdue, soon: st.soon, payTo: st.payTo });
    const base = reply();
    // a conversation among our own people only (a forwarded mail): the customer's remembered address goes in
    if (inside && st.contact.to) { base.to = st.contact.to; base.cc = st.contact.cc; }
    openCompose({ ...base, title: "Payment reminder", html: mail.html + base.html, original: undefined,
      reminder: { party: st.party, entity: st.entity, invoices: st.overdue.map((r) => r.invoice), total, count: st.overdue.length, oldest, tone } });
    onClose();
  }

  return (
    <div className="rounded-lg border border-brand/40 bg-brand-soft/30 px-3 py-3 text-[0.88rem] sm:px-4">
      <div className="mb-2 flex items-center justify-between gap-2">
        <span className="flex items-center gap-1.5 font-semibold"><BellRing className="h-4 w-4 text-brand" />Payment reminder in this conversation</span>
        <button type="button" onClick={onClose} aria-label="Close the payment reminder" className="text-muted hover:text-ink"><X className="h-4 w-4" /></button>
      </div>
      {!found && <p className="flex items-center gap-2 text-muted"><Loader2 className="h-4 w-4 animate-spin" />Finding the customer and their unpaid invoices…</p>}
      {found && !found.ok && <p className="text-bad">{found.error}</p>}
      {found?.ok && (
        <div className="space-y-2.5">
          <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_16rem]">
            <label className="block text-[0.8rem] font-medium">Customer
              <select value={st ? key(st.party, st.entity) : ""} disabled={busy} onChange={(e) => void choose(e.target.value)} className={field + " mt-1"}>
                <option value="">Choose the customer…</option>
                {guesses.length > 0 && <optgroup label={guesses[0].sure ? "Found from this mail" : "Possibly this mail's customer"}>{guesses.map((g) => <option key={key(g.party, g.entity)} value={key(g.party, g.entity)}>{g.party} ({CO[g.entity]})</option>)}</optgroup>}
                <optgroup label="All customers with overdue invoices">{others.map((o) => <option key={key(o.party, o.entity)} value={key(o.party, o.entity)}>{o.party} ({CO[o.entity]}), {rs(o.pending)}</option>)}</optgroup>
              </select>
            </label>
            <label className="block text-[0.8rem] font-medium">Tone
              <select value={tone} onChange={(e) => setTone(e.target.value as Tone)} className={field + " mt-1"}>
                <option value="statement">Polite statement of account</option>
                <option value="firm">Firm: overdue, please pay</option>
              </select>
            </label>
          </div>
          {guess && (guess.sure ? <p className="text-[0.8rem] text-muted">{guess.why}.</p> : <p className="flex items-center gap-1.5 text-[0.82rem] font-medium text-warn"><TriangleAlert className="h-4 w-4 shrink-0" />{guess.why}.</p>)}
          {!st && !busy && guesses.length === 0 && <p className="text-[0.82rem] text-muted">This mail does not name a customer from your unpaid list. Choose one above.</p>}
          {!st && !busy && guesses.length > 0 && <p className="flex items-center gap-1.5 text-[0.82rem] font-medium text-warn"><TriangleAlert className="h-4 w-4 shrink-0" />The mail does not say for certain which customer this is. It may be {guesses[0].party}: choose the right one above.</p>}
          {busy && <p className="flex items-center gap-2 text-muted"><Loader2 className="h-4 w-4 animate-spin" />Reading the invoices…</p>}
          {err && <p className="text-bad">{err}</p>}
          {st && !busy && st.overdue.length === 0 && <p>{st.party} has no invoice past its due date, so there is nothing to remind about{st.soon.length ? `. ${plural(st.soon.length, "invoice")} will fall due in the next 7 days` : ""}.</p>}
          {st && !busy && st.overdue.length > 0 && (
            <>
              <p><b>{rs(total)}</b> overdue across {plural(st.overdue.length, "invoice")}, the oldest by {plural(oldest, "day")}.{st.soon.length > 0 && ` ${plural(st.soon.length, "more invoice")} due in the next 7 days will be listed too.`}</p>
              <ul className="max-h-44 divide-y divide-line overflow-y-auto rounded-md border border-line bg-card">
                {st.overdue.map((r, i) => <li key={i} className="flex flex-wrap items-baseline gap-x-4 gap-y-0.5 px-3 py-1.5 text-[0.82rem]"><span className="w-24 font-medium">{r.invoice || "No number"}</span><span className="text-muted">due {dmy(r.dueDate)}</span><span className="text-bad">{plural(r.days, "day")} late</span><span className="ml-auto font-medium tabular-nums">{rs(r.balance)}</span></li>)}
              </ul>
              <p className="text-[0.8rem] text-muted">{st.payTo ? `Our ${CO[st.entity]} bank details (${st.payTo.bank}, ending ${st.payTo.account.slice(-4)}) will be in it.` : <>Our {CO[st.entity]} bank details are not entered yet, so the mail has none. <a href="/payments/bank" className="font-medium text-brand hover:underline">Enter them</a></>}</p>
              {st.history.length > 0 && <p className="text-[0.8rem] text-muted">Last reminded on {day(st.history[0].at)}{st.history[0].by ? ` by ${st.history[0].by}` : ""}.</p>}
              {inside && <p className="flex items-center gap-1.5 text-[0.82rem] font-medium text-warn"><TriangleAlert className="h-4 w-4 shrink-0" />{st.contact.to ? `The last mail here is only between our own people, so it will be addressed to ${st.contact.to}.` : "The last mail here is only between our own people: put the customer's address in “To” before sending."}</p>}
              <div className="flex flex-wrap items-center gap-3">
                <button type="button" onClick={write} className="inline-flex items-center gap-2 rounded-lg bg-brand px-4 py-1.5 text-sm font-medium text-white hover:bg-brand-dark"><BellRing className="h-4 w-4" />Write the reminder</button>
                <span className="text-[0.8rem] text-muted">It opens as a reply for you to check. Nothing goes out until Send is pressed.</span>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}
