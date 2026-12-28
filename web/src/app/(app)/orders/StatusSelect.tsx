"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { setStatus } from "./actions";
import { offerUndo } from "@/lib/undo";

const TONE: Record<string, string> = {
  Open: "bg-warn-soft text-warn ring-warn/25",
  Complete: "bg-ok-soft text-ok ring-ok/25",
  Closed: "bg-surface text-muted ring-line",
};

/** The status of an order, with Undo. It follows the sent ticks until someone chooses one; "Auto" (offered then) goes back to the ticks. */
export function StatusSelect({ orderKey, orderNo, status, byHand }: { orderKey: string; orderNo: string; status: string; byHand: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [picked, setPicked] = useState("");
  const [error, setError] = useState("");
  const shown = pending ? picked : status;
  return (
    <span className="inline-flex flex-col items-start">
      <select aria-label={`Status of order ${orderNo}`} disabled={pending} value={shown}
        className={"cursor-pointer rounded-md border-0 py-1 pl-1.5 pr-1 text-[0.78rem] font-semibold ring-1 ring-inset disabled:opacity-60 " + (TONE[shown] ?? TONE.Closed)}
        onChange={(e) => {
          const next = e.target.value;
          setPicked(next);
          start(async () => {
            const r = await setStatus(orderKey, next);
            if (!r.ok) return setError(r.error ?? "Not saved");
            setError("");
            offerUndo({ label: next ? `Order ${orderNo} set to ${next}` : `Order ${orderNo} follows its ticks again`, undo: () => setStatus(orderKey, r.before ?? "") });
            router.refresh();
          });
        }}>
        <option value="Open">Open</option>
        <option value="Complete">Complete</option>
        <option value="Closed">Closed</option>
        {(byHand || shown === "") && <option value="">Auto</option>}
      </select>
      {error && <span role="status" className="max-w-[12rem] whitespace-normal text-[0.76rem] text-bad">{error}</span>}
    </span>
  );
}
