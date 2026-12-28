"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { RotateCcw } from "lucide-react";
import { tell } from "@/lib/ask";
import { keepPayRow } from "@/lib/pay/actions";
import { offerUndo } from "@/lib/undo";

/** Takes a paid invoice back to Pending. */
export function PutBack({ id, what }: { id: string; what: string }) {
  const router = useRouter();
  const [busy, start] = useTransition();
  return (
    <button type="button" disabled={busy} className="inline-flex items-center gap-1 whitespace-nowrap text-[0.84rem] font-medium text-brand hover:underline disabled:opacity-60"
      onClick={() => start(async () => {
        const r = await keepPayRow(id, true);
        if (!r.ok) { await tell("Not moved", r.error); return; }
        offerUndo({ label: `${what} is pending again`, undo: () => keepPayRow(id, false) });
        router.refresh();
      })}><RotateCcw className="h-3.5 w-3.5" /> {busy ? "Moving…" : "Put back"}</button>
  );
}
