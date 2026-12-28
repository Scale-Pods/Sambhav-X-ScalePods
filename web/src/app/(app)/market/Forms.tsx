"use client";

import { useState, useTransition } from "react";
import { STATUSES } from "@/lib/market/labels";
import { assignFiltered, assignOne, logFollowup } from "./actions";
import { askYes } from "@/lib/ask";

const box = "rounded-md border border-line bg-field px-2 py-1.5 text-[0.88rem] text-ink";
const button = "rounded-md bg-brand px-3.5 py-1.5 text-[0.86rem] font-semibold text-white hover:bg-brand-dark disabled:opacity-60";
type Person = { id: string; name: string; login: boolean };

const People = ({ people, value, onChange, empty }: { people: Person[]; value: string; onChange: (v: string) => void; empty: string }) => (
  <select aria-label="Person" className={box} value={value} onChange={(e) => onChange(e.target.value)}>
    <option value="">{empty}</option>
    {people.map((p) => <option key={p.id} value={p.id}>{p.name}{p.login ? "" : " (no login yet)"}</option>)}
  </select>
);

/** "Assign the 120 companies shown to ..." */
export function AssignShown({ search, count, people }: { search: Record<string, string>; count: number; people: Person[] }) {
  const [who, setWho] = useState("");
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const go = async () => {
    const person = people.find((p) => p.id === who);
    if (!person || !(await askYes(`Assign ${count.toLocaleString("en-IN")} companies to ${person.name}? Anyone they are assigned to now loses them.`, "Assign"))) return;
    start(async () => {
      const r = await assignFiltered(search, who);
      setMessage(r.ok ? { ok: true, text: `${(r.changed ?? 0).toLocaleString("en-IN")} assigned` } : { ok: false, text: r.error });
    });
  };
  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className="text-[0.84rem] text-muted">Assign all {count.toLocaleString("en-IN")} to</span>
      <People people={people} value={who} onChange={setWho} empty="Choose a person" />
      <button type="button" className={button} disabled={!who || pending || count === 0} onClick={() => void go()}>{pending ? "Assigning…" : "Assign"}</button>
      {message && <span role="status" className={"text-[0.82rem] " + (message.ok ? "text-ok" : "text-bad")}>{message.text}</span>}
    </div>
  );
}

export function AssignOne({ companyId, assignedTo, people }: { companyId: string; assignedTo: string; people: Person[] }) {
  const [who, setWho] = useState(assignedTo);
  const [error, setError] = useState("");
  const [pending, start] = useTransition();
  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      <People people={people} value={who} empty="Not assigned" onChange={(v) => {
        const before = who;
        setWho(v);
        start(async () => {
          const r = await assignOne(companyId, v);
          if (r.ok) setError(""); else { setWho(before); setError(r.error); }
        });
      }} />
      {pending && <span className="text-[0.8rem] text-muted">Saving…</span>}
      {error && <span role="status" className="text-[0.8rem] text-bad">{error}</span>}
    </span>
  );
}

export function FollowupForm({ companyId, status, nextDate }: { companyId: string; status: string; nextDate: string }) {
  const [s, setS] = useState(status);
  const [d, setD] = useState(nextDate);
  const [note, setNote] = useState("");
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  return (
    <form className="space-y-3 p-4 sm:p-5" onSubmit={(e) => {
      e.preventDefault();
      start(async () => {
        const r = await logFollowup(companyId, s, d, note);
        if (r.ok) { setNote(""); setMessage({ ok: true, text: "Saved" }); } else setMessage({ ok: false, text: r.error });
      });
    }}>
      <div className="flex flex-wrap items-center gap-3">
        <label className="flex items-center gap-2 text-[0.82rem] text-muted">Status
          <select className={box} value={s} onChange={(e) => setS(e.target.value)}>{STATUSES.map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select>
        </label>
        <label className="flex items-center gap-2 text-[0.82rem] text-muted">Next follow-up
          <input type="date" className={box} value={d} onChange={(e) => setD(e.target.value)} />
        </label>
      </div>
      <textarea className={box + " block w-full"} rows={3} maxLength={1000} placeholder="What was said, who you spoke to, what comes next" aria-label="Note" value={note} onChange={(e) => setNote(e.target.value)} />
      <div className="flex items-center gap-3">
        <button type="submit" className={button} disabled={pending}>{pending ? "Saving…" : "Save follow-up"}</button>
        {message && <span role="status" className={"text-[0.84rem] " + (message.ok ? "text-ok" : "text-bad")}>{message.text}</span>}
      </div>
    </form>
  );
}
