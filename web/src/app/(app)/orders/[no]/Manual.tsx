"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { markSent } from "../actions";
import { offerUndo } from "@/lib/undo";

/** "Mark sent" on one item of an order typed into the app, with ten seconds to take it back. */
export function SentButton({ lineId, sent, label }: { lineId: string; sent: boolean; label: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState("");
  return (
    <span className="inline-flex flex-col items-start">
      <button type="button" disabled={pending}
        className={"rounded-md px-2.5 py-1 text-[0.82rem] font-semibold disabled:opacity-60 " + (sent ? "text-muted hover:underline" : "bg-brand text-white hover:bg-brand-dark")}
        onClick={() => start(async () => {
          const r = await markSent(lineId, !sent);
          if (!r.ok) return setError(r.error);
          setError("");
          offerUndo({ label: sent ? `${label}: back to "to send"` : `${label}: marked sent`, undo: () => markSent(lineId, sent) });
          router.refresh();
        })}>
        {pending ? "Saving…" : sent ? "Not sent after all" : "Mark sent"}
      </button>
      {error && <span role="status" className="text-[0.78rem] text-bad">{error}</span>}
    </span>
  );
}
