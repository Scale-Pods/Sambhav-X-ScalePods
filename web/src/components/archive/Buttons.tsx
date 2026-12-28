"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Archive, RotateCcw } from "lucide-react";
import { archiveRows, restoreRows, undoArchive } from "@/lib/archive/actions";
import type { ArchiveKind, Item } from "@/lib/archive/types";
import { offerUndo } from "@/lib/undo";
import { askYes } from "@/lib/ask";

const error_ = "max-w-[16rem] text-right text-[0.78rem] text-bad";

/** "Archive" for one row, with a question first and time to undo after. With `label` it is a text button, without it an icon. */
export function ArchiveOne({ kind, item, label }: { kind: ArchiveKind; item: Item; label?: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState("");
  return (
    <span className="inline-flex flex-col items-end">
      <button type="button" disabled={pending} aria-label={label ? undefined : `Archive ${item.label}`} title={label ? undefined : "Archive"}
        className={"inline-flex items-center gap-1.5 font-medium disabled:opacity-60 " + (label ? "text-[0.84rem] text-muted hover:text-ink hover:underline" : "rounded-md p-1.5 text-muted hover:bg-surface hover:text-ink")}
        onClick={async () => {
          if (!(await askYes(`Archive ${item.label}? It leaves this list and can be restored from Archived.`, "Archive"))) return;
          start(async () => {
            const r = await archiveRows(kind, [item]);
            if (!r.ok) return setError(r.error);
            if (!r.done && r.skipped) return setError("Stock or another record was made from this, so it stays.");
            setError("");
            const batch = r.batch;
            offerUndo({ label: `Archived ${item.label}`, undo: () => undoArchive(batch) });
            router.refresh();
          });
        }}>
        <Archive className="h-4 w-4" /> {label && (pending ? "Archiving…" : label)}
      </button>
      {error && <span role="status" className={error_}>{error}</span>}
    </span>
  );
}

/** "Restore" for one archived row. */
export function RestoreOne({ id, what }: { id: string; what: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState("");
  return (
    <span className="inline-flex flex-col items-end">
      <button type="button" disabled={pending} className="inline-flex items-center gap-1.5 whitespace-nowrap text-[0.84rem] font-semibold text-brand hover:underline disabled:opacity-60"
        onClick={() => start(async () => {
          const r = await restoreRows([id]);
          if (!r.ok) return setError(r.error ?? "Not restored");
          setError("");
          offerUndo({ label: `Restored ${what}` });
          router.refresh();
        })}>
        <RotateCcw className="h-3.5 w-3.5" /> {pending ? "Restoring…" : "Restore"}
      </button>
      {error && <span role="status" className={error_}>{error}</span>}
    </span>
  );
}
