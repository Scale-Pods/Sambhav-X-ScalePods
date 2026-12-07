"use client";

import { useState, useTransition } from "react";
import { resolveClash, saveRule, tickOutcome, type Result } from "./actions";

const field = "rounded-md border border-line bg-field px-2 py-1 text-[0.85rem] text-ink";
const btn = "rounded-md bg-brand px-3 py-1 text-[0.85rem] font-medium text-white hover:bg-brand-dark disabled:opacity-50";
const Note = ({ r }: { r: Result | null }) => (r ? <span className={"text-[0.82rem] " + (r.ok ? "text-ok" : "text-bad")}>{r.ok ? r.message : r.error}</span> : null);

export function Tick({ id, outcome, competitor, rate }: { id: string; outcome: string; competitor: string; rate: string }) {
  const [o, setO] = useState(outcome === "unclear" ? "" : outcome);
  const [c, setC] = useState(competitor);
  const [r, setR] = useState(rate);
  const [res, setRes] = useState<Result | null>(null);
  const [busy, go] = useTransition();
  return (
    <div className="flex flex-wrap items-center gap-2">
      <select aria-label="Outcome" className={field} value={o} onChange={(e) => setO(e.target.value)}>
        <option value="">Not decided</option><option value="won">Won</option><option value="lost">Lost</option><option value="no_reply">No reply</option>
      </select>
      <input aria-label="Competitor" className={field + " w-36"} placeholder="Competitor" value={c} onChange={(e) => setC(e.target.value)} />
      <input aria-label="Competitor rate" className={field + " w-24"} placeholder="Their rate" value={r} onChange={(e) => setR(e.target.value)} />
      <button type="button" className={btn} disabled={busy} onClick={() => go(async () => setRes(await tickOutcome(id, o, c, r)))}>{busy ? "Saving…" : "Save"}</button>
      <Note r={res} />
    </div>
  );
}

export function Owner({ partyId, staff }: { partyId: string; staff: { id: string; full_name: string }[] }) {
  const [who, setWho] = useState("");
  const [res, setRes] = useState<Result | null>(null);
  const [busy, go] = useTransition();
  return (
    <div className="flex flex-wrap items-center gap-2">
      <select aria-label="Owner" className={field} value={who} onChange={(e) => setWho(e.target.value)}>
        <option value="">Choose the owner</option>
        {staff.map((s) => <option key={s.id} value={s.id}>{s.full_name}</option>)}
      </select>
      <button type="button" className={btn} disabled={busy || !who} onClick={() => go(async () => setRes(await resolveClash(partyId, who)))}>Save</button>
      <Note r={res} />
    </div>
  );
}

export function Rule({ name, label, value }: { name: string; label: string; value: number }) {
  const [v, setV] = useState(String(value));
  const [res, setRes] = useState<Result | null>(null);
  const [busy, go] = useTransition();
  return (
    <div className="flex flex-wrap items-center gap-2 text-[0.88rem]">
      <label className="min-w-72 text-muted" htmlFor={name}>{label}</label>
      <input id={name} type="number" min={1} className={field + " w-24"} value={v} onChange={(e) => setV(e.target.value)} />
      <button type="button" className={btn} disabled={busy} onClick={() => go(async () => setRes(await saveRule(name, Number(v))))}>Save</button>
      <Note r={res} />
    </div>
  );
}
