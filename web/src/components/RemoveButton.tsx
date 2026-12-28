"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Trash2 } from "lucide-react";
import { remove, undoRemove, type Removable } from "@/lib/removeActions";
import { offerUndo } from "@/lib/undo";
import { askYes } from "@/lib/ask";

/** "Remove", with a question first and ten seconds to undo after. `icon` shows only a bin, for tight table rows; `goTo` leaves the page when what it showed is gone. */
export function RemoveButton({ kind, id, question, label = "Remove", icon = false, goTo, done = "Removed" }: { kind: Removable; id: string; question: string; label?: string; icon?: boolean; goTo?: string; done?: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState("");
  return (
    <span className="inline-flex flex-col items-end">
      <button type="button" disabled={pending} aria-label={icon ? label : undefined} title={icon ? label : undefined}
        className={"inline-flex items-center gap-1 font-medium text-bad disabled:opacity-60 " + (icon ? "rounded-md p-1.5 hover:bg-bad-soft" : "text-[0.84rem] hover:underline")}
        onClick={async () => {
          if (!(await askYes(question, "Remove", true))) return;
          start(async () => {
            const r = await remove(kind, id);
            if (!r.ok) return setError(r.error ?? "Not removed");
            setError("");
            const batch = r.batch!;
            offerUndo({ label: done, undo: () => undoRemove(batch) });
            if (goTo) router.push(goTo);
            router.refresh();
          });
        }}>
        {icon ? <Trash2 className="h-4 w-4" /> : pending ? "Removing…" : label}
      </button>
      {error && <span role="status" className="max-w-[16rem] text-right text-[0.78rem] text-bad">{error}</span>}
    </span>
  );
}
