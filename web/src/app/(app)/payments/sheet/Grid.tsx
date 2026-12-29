"use client";

import Link from "next/link";
import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ArrowDownAZ, ArrowUpAZ, Check, Filter, RotateCcw } from "lucide-react";
import { askYes, tell } from "@/lib/ask";
import { keepPayRow, markPaid, setPayCell, unmarkPaid } from "@/lib/pay/actions";
import type { Column, Line } from "@/lib/pay/columns";
import { offerUndo } from "@/lib/undo";
import { RemoveButton } from "@/components/RemoveButton";
import { Paper } from "../../sheets/stock/[book]/Paper";
import { Box } from "./Box";

const HEAD = "#442f65"; // the violet of the sheets' heading row
const inr = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 2 });
const today = () => new Date(Date.now() + 5.5 * 3_600_000).toISOString().slice(0, 10); // India
const day = (iso: string) => new Date(iso + "T00:00:00Z").toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "2-digit", timeZone: "UTC" });
const NAME: Record<string, string> = { kind: "TYPE", person: "PERSON", po_no: "PO. NO.", credit_days: "DAYS", remark: "REMARK", colour: "colour", checked: "CHECK", purchased_for: "FOR", broker: "BROKER", tds: "TDS", category: "TYPE" };
// for sorting: 26-Dec-26 and ₹1,158,318.00 as what they stand for
const MON = "JanFebMarAprMayJunJulAugSepOctNovDec";
const rank = (t: string): number | string => {
  const d = /^(\d\d)-([A-Z][a-z]{2})-(\d\d)$/.exec(t);
  if (d) return Number(d[3]) * 10_000 + (MON.indexOf(d[2]) / 3 + 1) * 100 + Number(d[1]);
  const n = t.replace(/[₹,\s]/g, "");
  return n !== "" && /^-?\d+(\.\d+)?$/.test(n) ? Number(n) : t.toLowerCase();
};
const order = (a: string, b: string) => { if (!a || !b) return a ? -1 : b ? 1 : 0; const x = rank(a), y = rank(b); return typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y)); };

/** The payment sheet on its white paper. A cell that can be changed is typed into where it stands; RECEIVED and PENDING AMT open the money window. */
export function Grid({ lines, columns, canEdit, canRemove, done, words }: { lines: Line[]; columns: Column[]; canEdit: boolean; canRemove: boolean; done?: boolean; /** what was typed before, offered while typing */ words: Record<string, string[]> }) {
  const router = useRouter();
  const [saving, start] = useTransition();
  const [at, setAt] = useState<{ key: string; k: string } | null>(null);          // the cell being typed into
  const [mine, setMine] = useState<Record<string, { v: string; was: string }>>({}); // shown until the page has the saved value
  const [open, setOpen] = useState<string | null>(null);
  const [head, setHead] = useState<Column | null>(null);
  const [sort, setSort] = useState<{ k: string; up: boolean } | null>(null);
  const [only, setOnly] = useState<Record<string, string[]>>({});

  const val = (l: Line, k: string) => { const m = mine[`${l.key}|${k}`]; return m && m.was === l.v[k] ? m.v : l.v[k] ?? ""; };
  const shown = useMemo(() => {
    const rows = lines.filter((l) => Object.entries(only).every(([k, vs]) => vs.includes(l.v[k] ?? "")));
    return sort ? [...rows].sort((a, b) => { const x = a.v[sort.k] ?? "", y = b.v[sort.k] ?? ""; return !x || !y ? order(x, y) : order(x, y) * (sort.up ? 1 : -1); }) : rows;
  }, [lines, only, sort]);
  const row = open ? lines.find((l) => l.key === open) ?? null : null;
  const narrowed = Object.keys(only).length > 0;

  const save = (l: Line, k: string, v: string) => {
    setAt(null);
    if (v.trim() === (k === "tds" ? (l.v[k] ?? "").replace(/[₹,]/g, "") : l.v[k] ?? "")) return;
    const id = `${l.key}|${k}`;
    setMine((m) => ({ ...m, [id]: { v: v.trim(), was: l.v[k] ?? "" } }));
    start(async () => {
      const r = await setPayCell(l.side, l.key, k, v);
      if (!r.ok) { setMine((m) => { const n = { ...m }; delete n[id]; return n; }); await tell("Not saved", r.error); return; }
      router.refresh();
    });
  };
  const putBack = (l: Line) => start(async () => {
    const r = await keepPayRow(l.rowId!, true);
    if (!r.ok) { await tell("Not moved", r.error); return; }
    offerUndo({ label: `${l.invoice} ${l.party} is pending again`, undo: () => keepPayRow(l.rowId!, false) });
    router.refresh();
  });

  const width = columns.reduce((a, c) => a + c.w, 0) + (done ? 84 : 0);
  const pend = shown.reduce((a, l) => a + l.pending, 0), due = shown.filter((l) => l.v.dued === "DUE").reduce((a, l) => a + l.pending, 0);
  const side = lines[0]?.side ?? "in";
  return (
    <>
      <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-[0.86rem] text-muted">
        <span><b className="num text-ink">{shown.length.toLocaleString("en-IN")}</b> invoice{shown.length === 1 ? "" : "s"}{narrowed && ` of ${lines.length}`}</span>
        {done ? <span>Amount <b className="num text-ink">₹{inr.format(shown.reduce((a, l) => a + l.amount, 0))}</b></span>
          : <><span>{side === "in" ? "Pending" : "To pay"} <b className="num text-ink">₹{inr.format(pend)}</b></span>{side !== "exp" && <span>Due <b className="num text-bad">₹{inr.format(due)}</b></span>}</>}
        {(narrowed || sort) && <button type="button" className="font-semibold text-brand hover:underline" onClick={() => { setOnly({}); setSort(null); }}>Show everything again</button>}
        {saving && <span role="status">Saving…</span>}
        {!done && canEdit && <span className="ml-auto hidden lg:inline">Click a cell to change it. Click RECEIVED, ADVANCE or PENDING AMT to enter money. Click a heading to filter or sort.</span>}
      </div>
      {Object.entries(words).map(([k, list]) => <datalist key={k} id={`w-${k}`}>{list.map((w) => <option key={w} value={w} />)}</datalist>)}
      <Paper width={width}>
        <table data-keep-table className="sp sheet-grid no-grid" style={{ width }}>
          <colgroup>{columns.map((c) => <col key={c.k} style={{ width: c.w }} />)}{done && <col style={{ width: 84 }} />}</colgroup>
          <thead><tr>
            {columns.map((c) => (
              <td key={c.k} style={{ background: HEAD, color: "#fff", fontWeight: 700, textAlign: "center", padding: 0 }}>
                <button type="button" className="flex h-full w-full items-center justify-center gap-1 px-1 py-0.5 hover:bg-white/15" title={`Filter or sort ${c.h}`} onClick={() => setHead(c)}>{c.h}{(only[c.k] || sort?.k === c.k) && <Filter className="h-3 w-3 shrink-0" />}</button>
              </td>
            ))}
            {done && <td style={{ background: HEAD }} />}
          </tr></thead>
          <tbody>
            {shown.length === 0 && <tr><td colSpan={columns.length + (done ? 1 : 0)} style={{ height: 70, textAlign: "center", color: "#666" }}>Nothing here.</td></tr>}
            {shown.map((l) => (
              <tr key={l.key + (l.rowId ?? "")} className="group/line">
                {columns.map((c) => {
                  const text = val(l, c.k), typing = at?.key === l.key && at.k === c.k, change = l.changes.find((x) => x.field === c.k), live = canEdit && !done;
                  const bg = c.k === "pending" && !done && l.colour !== "ffffff" ? `#${l.colour}` : undefined;
                  const style = { textAlign: c.al === "L" ? "left" : c.al === "R" ? "right" : "center", fontWeight: c.bold ? 700 : undefined, background: bg, color: c.k === "dued" && text === "DUE" ? "#c00000" : undefined } as const;
                  if (typing) return <td key={c.k} style={{ ...style, padding: 0, overflow: "visible" }}><Typing start={c.edit === "money" ? text.replace(/[₹,]/g, "") : text} list={words[c.k] ? `w-${c.k}` : undefined} label={c.h} num={c.edit !== "text"} onDone={(v) => (v === null ? setAt(null) : save(l, c.k, v))} /></td>;
                  if (c.check) return <td key={c.k} style={style}><input type="checkbox" className="h-3.5 w-3.5 align-middle" aria-label={`Checked: ${l.invoice}`} disabled={!live} checked={text === "true"} onChange={(e) => save(l, c.k, e.target.checked ? "true" : "false")} /></td>;
                  if (c.link) return <td key={c.k} style={{ ...style, color: "#1155cc" }}>{l.url && <a href={l.url} target="_blank" rel="noreferrer">Open</a>}</td>;
                  const tip = change ? `${text || "(empty)"}\nChanged here by ${change.by ?? "the app"}, ${day(change.at)}` : c.k === "no" && l.added ? `Added here by ${l.added}` : text;
                  if (live && (c.edit || c.pay)) return (
                    <td key={c.k} style={{ ...style, padding: 0 }} data-note={change ? "" : undefined}>
                      <button type="button" title={tip} aria-label={`${c.h}, ${l.invoice}: ${text || "empty"}`} className="block h-full min-h-[19px] w-full truncate px-[3px] hover:outline hover:outline-2 hover:-outline-offset-1 hover:outline-[#1a73e8] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#1a73e8]"
                        style={{ textAlign: "inherit", fontWeight: "inherit" }} onClick={() => (c.pay ? setOpen(l.key) : setAt({ key: l.key, k: c.k }))}>{text || "\u00a0"}</button>
                    </td>
                  );
                  return <td key={c.k} style={style} title={tip}>{c.k === "no" && l.added && !done ? <span style={{ borderBottom: "2px solid #1a73e8" }}>{text}</span> : text}</td>;
                })}
                {done && <td style={{ textAlign: "center" }}>{canEdit && l.rowId && <button type="button" disabled={saving} className="underline" style={{ color: "#1155cc" }} onClick={() => putBack(l)}>Put back</button>}</td>}
              </tr>
            ))}
          </tbody>
        </table>
      </Paper>
      {head && <HeadBox column={head} lines={lines} chosen={only[head.k]} sort={sort?.k === head.k ? sort.up : null} onClose={() => setHead(null)}
        onSort={(up) => { setSort({ k: head.k, up }); setHead(null); }} onPick={(vs) => { setOnly((o) => { const n = { ...o }; if (vs) n[head.k] = vs; else delete n[head.k]; return n; }); setHead(null); }} />}
      {row && <MoneyBox key={row.key + row.pending} line={row} canRemove={canRemove} onClose={() => setOpen(null)} onColour={(v) => save(row, "colour", v)} />}
    </>
  );
}

/** Typing in a cell: Enter or leaving the cell saves, Esc leaves it as it was. */
function Typing({ start, list, label, num, onDone }: { start: string; list?: string; label: string; num: boolean; onDone: (v: string | null) => void }) {
  const [v, setV] = useState(start);
  const [over, setOver] = useState(false);
  const end = (x: string | null) => { if (over) return; setOver(true); onDone(x); };
  return <input autoFocus value={v} list={list} aria-label={label} inputMode={num ? "decimal" : undefined} onFocus={(e) => e.currentTarget.select()} onChange={(e) => setV(e.target.value)} onBlur={() => end(v)}
    onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); end(v); } else if (e.key === "Escape") { e.preventDefault(); end(null); } }}
    className="h-[21px] w-full min-w-[5rem] border-2 border-[#1a73e8] bg-white px-1 text-[12.5px] text-black outline-none" style={{ textAlign: "inherit" }} />;
}

/** What a click on a heading opens: sort the list, or show only some of its values. */
function HeadBox({ column, lines, chosen, sort, onClose, onSort, onPick }: { column: Column; lines: Line[]; chosen?: string[]; sort: boolean | null; onClose: () => void; onSort: (up: boolean) => void; onPick: (vs: string[] | null) => void }) {
  const values = useMemo(() => { const n = new Map<string, number>(); for (const l of lines) n.set(l.v[column.k] ?? "", (n.get(l.v[column.k] ?? "") ?? 0) + 1); return [...n].sort((a, b) => order(a[0], b[0])); }, [lines, column.k]);
  const [on, setOn] = useState<Set<string>>(() => new Set(chosen ?? values.map((v) => v[0])));
  const [find, setFind] = useState("");
  const seen = values.filter(([v]) => v.toLowerCase().includes(find.trim().toLowerCase()));
  const all = seen.every(([v]) => on.has(v));
  const btn = (x: boolean) => "inline-flex flex-1 items-center justify-center gap-1.5 rounded-md border px-3 py-1.5 text-[0.86rem] font-medium " + (x ? "border-brand text-brand" : "border-line hover:bg-surface");
  const flip = (v: string) => setOn((s) => { const n = new Set(s); if (!n.delete(v)) n.add(v); return n; });
  return (
    <Box title={column.h} onClose={onClose}>
      <div className="flex gap-2"><button type="button" className={btn(sort === true)} onClick={() => onSort(true)}><ArrowDownAZ className="h-4 w-4" /> Low to high</button><button type="button" className={btn(sort === false)} onClick={() => onSort(false)}><ArrowUpAZ className="h-4 w-4" /> High to low</button></div>
      {column.pick && <>
        <input value={find} onChange={(e) => setFind(e.target.value)} placeholder="Find a value" aria-label="Find a value" className="mt-3 w-full rounded-md border border-line bg-field px-3 py-1.5 text-[0.9rem]" />
        <label className="mt-3 flex items-center gap-2 border-b border-line pb-2 text-[0.88rem] font-semibold"><input type="checkbox" className="h-4 w-4" checked={all} onChange={() => setOn((s) => { const n = new Set(s); seen.forEach(([v]) => (all ? n.delete(v) : n.add(v))); return n; })} /> All {find.trim() ? "found" : "values"}</label>
        <div className="max-h-64 overflow-y-auto py-1">{seen.map(([v, n]) => <label key={v} className="flex items-center gap-2 py-1 text-[0.88rem]"><input type="checkbox" className="h-4 w-4" checked={on.has(v)} onChange={() => flip(v)} /><span className="min-w-0 flex-1 truncate">{v || "(empty)"}</span><span className="num text-[0.8rem] text-muted">{n}</span></label>)}</div>
        <div className="mt-3 flex justify-end gap-2"><button type="button" className="rounded-md border border-line px-4 py-1.5 text-[0.88rem] font-medium hover:bg-surface" onClick={() => onPick(null)}>Show all</button>
          <button type="button" disabled={on.size === 0} className="rounded-md bg-brand px-4 py-1.5 text-[0.88rem] font-semibold text-white hover:bg-brand-dark disabled:opacity-50" onClick={() => onPick(on.size === values.length ? null : [...on])}>Show these</button></div>
      </>}
    </Box>
  );
}

/** Money on one invoice: enter what came in (or was paid), see what was entered before, set the colour. When nothing is left the invoice moves to Done. */
function MoneyBox({ line: l, canRemove, onClose, onColour }: { line: Line; canRemove: boolean; onClose: () => void; onColour: (v: string) => void }) {
  const router = useRouter();
  const [amount, setAmount] = useState(String(l.pending)), [on, setOn] = useState(today), [note, setNote] = useState(""), [close, setClose] = useState(false), [error, setError] = useState("");
  const [busy, start] = useTransition();
  const n = Number(amount.replace(/[₹,\s]/g, "")), left = Math.round((l.pending - n) * 100) / 100;
  const got = l.side === "in" ? "received" : "paid", box = "mt-1 w-full rounded-md border border-line bg-field px-3 py-2 text-[0.95rem]";
  const shut = close && left >= 0.01, finished = left < 0.5 || shut;
  const submit = () => start(async () => {
    if (shut && left > l.amount * 0.05 && !(await askYes(`Close the remaining ₹${inr.format(left)}? It is more than 5% of the invoice, and it will no longer be asked for.`, "Close it", true))) return;
    const r = await markPaid(l.side, l.key, n, on, note, shut);
    if (!r.ok) return setError(r.error);
    offerUndo({ label: `₹${inr.format(n)} ${l.side === "in" ? "received from" : "paid to"} ${l.party}${finished ? ". Moved to Done" : ""}`, undo: () => unmarkPaid(r.id) });
    onClose(); router.refresh();
  });
  return (
    <Box wide title={l.party} sub={<>Invoice {l.invoice}{l.v.invoice_date && ` of ${l.v.invoice_date}`} · {l.entity === "SAI" ? "Sai Steel" : "Sambhav"}{l.added && ` · added here by ${l.added}`}</>} onClose={onClose}>
      <dl className="grid grid-cols-3 gap-2 text-[0.8rem] text-muted sm:gap-3">
        {[["Invoice", l.amount], [l.side === "in" ? "Received" : "Paid", l.received], ["Pending", l.pending]].map(([h, v]) => <div key={h as string} className="rounded-lg border border-line px-2 py-2 sm:px-3"><dt className="truncate">{h}</dt><dd className="num text-[0.88rem] font-bold text-ink sm:text-[1.02rem]">₹{inr.format(v as number)}</dd></div>)}
      </dl>
      {l.due && <p className="mt-2 text-[0.86rem] text-muted">Due {l.v.due_date}{l.late > 0 && <span className="font-semibold text-bad"> · {l.late} days late</span>}</p>}
      <form className="mt-4 grid gap-3 sm:grid-cols-2" onSubmit={(e) => { e.preventDefault(); if (n > 0 && !busy) submit(); }}>
        <label className="text-[0.82rem] font-medium text-muted">Money {got} (₹)<input data-first inputMode="decimal" className={box + " num"} value={amount} onFocus={(e) => e.currentTarget.select()} onChange={(e) => setAmount(e.target.value)} /></label>
        <label className="text-[0.82rem] font-medium text-muted">Date<input type="date" max={today()} className={box} value={on} onChange={(e) => setOn(e.target.value)} /></label>
        <label className="text-[0.82rem] font-medium text-muted sm:col-span-2">Remark or UTR (optional)<input className={box} maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} /></label>
        {n > 0 && left >= 0.01 && <label className="flex items-start gap-2 text-[0.88rem] sm:col-span-2"><input type="checkbox" className="mt-0.5 h-4 w-4" checked={close} onChange={(e) => setClose(e.target.checked)} /><span>No more will come: close the remaining ₹{inr.format(left)} (TDS, charges, rounding)</span></label>}
        <div className="flex flex-wrap items-center gap-3 sm:col-span-2">
          <button type="submit" disabled={busy || !(n > 0) || left < -0.5} className="inline-flex items-center gap-1.5 rounded-md bg-brand px-4 py-2 text-[0.92rem] font-semibold text-white hover:bg-brand-dark disabled:opacity-50"><Check className="h-4 w-4" /> {busy ? "Saving…" : finished && n > 0 ? "Save and move to Done" : "Save"}</button>
          <span className="text-[0.86rem] text-muted">{!(n > 0) ? "Type the amount" : left < -0.5 ? "That is more than is pending" : finished ? "Nothing stays pending" : `₹${inr.format(left)} stays pending`}</span>
        </div>
        {error && <p role="status" className="text-[0.86rem] font-medium text-bad sm:col-span-2">{error}</p>}
      </form>
      {l.paid.length > 0 && (
        <div className="mt-4 border-t border-line pt-3"><h3 className="text-[0.84rem] font-semibold">Entered here</h3>
          <ul className="mt-1 divide-y divide-line text-[0.88rem]">{l.paid.map((p) => <li key={p.id} className="flex flex-wrap items-center gap-x-3 py-1.5"><b className="num">₹{inr.format(p.amount)}</b><span>{day(p.on)}</span><span className="min-w-0 flex-1 text-muted">{[p.less ? "closed, not money (TDS, charges, rounding)" : p.note, p.by && `by ${p.by}`].filter(Boolean).join(" · ")}</span>{canRemove && <RemoveButton kind="pay_payment" id={p.id} label="Take back" done="Payment taken back" question={`Take back the payment of ₹${inr.format(p.amount)}? The money goes back to pending.`} />}</li>)}</ul></div>
      )}
      <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-2 border-t border-line pt-3 text-[0.86rem]">
        <span className="flex items-center gap-1.5 text-muted">Colour {([["green", "#00ff00"], ["red", "#ff0000"], ["none", "#ffffff"]] as const).map(([k, c]) => <button key={k} type="button" aria-label={`Colour ${k}`} title={k === "none" ? "No colour" : k} aria-pressed={`#${l.colour}` === c} onClick={() => { onColour(k); onClose(); }} className={"h-6 w-6 rounded border-2 " + (`#${l.colour}` === c ? "border-brand" : "border-line")} style={{ background: c }} />)}</span>
        {l.url && <a href={l.url} target="_blank" rel="noreferrer" className="font-medium text-brand hover:underline">Open the bill</a>}
        {l.side === "in" && l.late > 0 && <Link href={`/payments/reminders/prepare?${new URLSearchParams({ party: l.party, entity: l.entity })}`} className="font-medium text-brand hover:underline">Send a reminder</Link>}
        {l.side === "out" && <Link href={`/payments/purchases/rtgs?${new URLSearchParams({ inv: l.invoice, party: l.party, entity: l.entity })}`} className="font-medium text-brand hover:underline">RTGS / NEFT form</Link>}
        {l.rowId && <PutDone id={l.rowId} onDone={onClose} />}
      </div>
      {l.changes.length > 0 && <p className="mt-3 text-[0.8rem] text-muted">Changed here: {l.changes.map((c) => `${NAME[c.field] ?? c.field} by ${c.by ?? "the app"} on ${day(c.at)}`).join("; ")}.</p>}
    </Box>
  );
}

/** A row that a person put back on Pending can go to Done again without money being entered. */
function PutDone({ id, onDone }: { id: string; onDone: () => void }) {
  const router = useRouter();
  const [busy, start] = useTransition();
  return <button type="button" disabled={busy} className="inline-flex items-center gap-1 font-medium text-brand hover:underline" onClick={() => start(async () => { const r = await keepPayRow(id, false); if (!r.ok) { await tell("Not moved", r.error); return; } onDone(); router.refresh(); })}><RotateCcw className="h-3.5 w-3.5" /> Move to Done without a payment</button>;
}
