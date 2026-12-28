"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { setAside, setResult } from "../make/actions";

const WHY = ["Price", "Delivery", "Make not approved", "MTC or marking", "Credit terms", "No reason given"];

/** What became of a quotation: won, or why it was lost. Two clicks, never a text box. */
export function ResultPicker({ id, status }: { id: string; status: string }) {
  const router = useRouter(), [busy, start] = useTransition(), [err, setErr] = useState<string | null>(null);
  const pick = (v: string) => start(async () => { setErr(null); const [r, why] = v.split("|"); const x = await setResult(id, r as "won", why ?? null).catch(() => ({ ok: false as const, error: "The connection failed." })); if (x.ok) router.refresh(); else setErr(x.error); });
  return (
    <span className="inline-flex items-center gap-2">
      <select value="" disabled={busy} aria-label="Result" onChange={(e) => { if (e.target.value) pick(e.target.value); }} className="rounded-md border border-line bg-field px-2 py-1 text-[0.84rem]">
        <option value="">{status === "quoted" ? "Set the result" : "Change the result"}</option><option value="won">Won</option>
        <optgroup label="Lost because of">{WHY.map((w) => <option key={w} value={`lost|${w}`}>{w}</option>)}</optgroup>
        <option value="no_reply">No reply</option>{status !== "quoted" && <option value="quoted">Still open</option>}
      </select>{err && <span className="text-[0.8rem] text-bad">{err}</span>}
    </span>
  );
}

/** A quotation that was not sent can be set aside, and brought back. Nothing is deleted. */
export function AsideButton({ id, aside }: { id: string; aside: boolean }) {
  const router = useRouter(), [busy, start] = useTransition(), [err, setErr] = useState<string | null>(null);
  return <span><button type="button" disabled={busy} title={aside ? "Put it back in the list" : "Take it out of the list; it can be brought back"} className="text-[0.84rem] font-medium text-muted hover:text-ink hover:underline disabled:opacity-50"
    onClick={() => start(async () => { setErr(null); const r = await setAside(id, !aside).catch(() => ({ ok: false as const, error: "The connection failed." })); if (r.ok) router.refresh(); else setErr(r.error); })}>{aside ? "Bring back" : "Set aside"}</button>{err && <span className="ml-2 text-[0.8rem] text-bad">{err}</span>}</span>;
}
