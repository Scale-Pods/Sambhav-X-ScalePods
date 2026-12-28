"use client";

import { createContext, useContext, useState, useTransition, type ReactNode } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Archive, RotateCcw } from "lucide-react";
import { archiveRows, restoreRows, selectAll, undoArchive } from "@/lib/archive/actions";
import type { ArchiveKind, Item, ListName } from "@/lib/archive/types";
import { offerUndo } from "@/lib/undo";
import { askYes } from "@/lib/ask";

type Ctx = { has: (ref: string) => boolean; toggle: (item: Item) => void };
const SelectionContext = createContext<Ctx | null>(null);
const NONE = new Map<string, Item>();
const MONEY: ArchiveKind[] = ["sales", "purchase", "expense", "receivable", "payable", "gpay", "petty", "brokerage"];

/** The tick box on one row. Shows only inside a <Selection>. */
export function Tick({ item }: { item: Item }) {
  const c = useContext(SelectionContext);
  if (!c) return null;
  return <input type="checkbox" className="mr-2 h-4 w-4 cursor-pointer align-middle" checked={c.has(item.ref)} onChange={() => c.toggle(item)} aria-label={`Select ${item.label}`} />;
}

/**
 * Picking several rows of a list, then "Archive selected" (or, on the Archived page, "Restore selected").
 * `page` is what is on screen; with `list`, "Select all" reaches every row the filters show.
 */
export function Selection({ kind, page, total, list, noun, children }: { kind: ArchiveKind | "restore"; page: Item[]; total: number; list?: ListName; noun: string; children: ReactNode }) {
  const router = useRouter();
  const at = useSearchParams().toString();
  // a choice made under one filter or page is dropped when that changes
  const [state, setState] = useState<{ at: string; picked: Map<string, Item> }>({ at, picked: NONE });
  const picked = state.at === at ? state.picked : NONE;
  const set = (next: Map<string, Item>) => setState({ at, picked: next });
  const [busy, start] = useTransition();
  const [error, setError] = useState("");
  const restore = kind === "restore";

  const toggle = (item: Item) => {
    const next = new Map(picked);
    if (!next.delete(item.ref)) next.set(item.ref, item);
    set(next);
  };
  const pageTicked = page.length > 0 && page.every((i) => picked.has(i.ref));
  const togglePage = () => {
    const next = new Map(picked);
    page.forEach((i) => (pageTicked ? next.delete(i.ref) : next.set(i.ref, i)));
    set(next);
  };

  const everything = () => start(async () => {
    const r = await selectAll(list!, Object.fromEntries(new URLSearchParams(at)));
    if (!r.ok) return setError(r.error);
    setError("");
    set(new Map(r.items.map((i) => [i.ref, i])));
  });

  const act = async () => {
    const chosen = [...picked.values()];
    const question = restore
      ? `Restore ${chosen.length} to where they were?`
      : `Archive ${chosen.length} ${noun}? They leave this list${MONEY.includes(kind as ArchiveKind) ? " and its totals" : ""}. Nothing is deleted, and you can restore them from Archived.`;
    if (!(await askYes(question, restore ? "Restore" : "Archive"))) return;
    start(async () => {
      setError("");
      if (restore) {
        const r = await restoreRows(chosen.map((i) => i.ref));
        if (!r.ok) return setError(r.error ?? "Not restored");
        offerUndo({ label: `${chosen.length} restored` });
      } else {
        let batch: string | undefined, done = 0, skipped = 0;
        for (let i = 0; i < chosen.length; i += 1000) {
          const r = await archiveRows(kind as ArchiveKind, chosen.slice(i, i + 1000), batch);
          if (!r.ok) { setError(r.error); break; }
          batch = r.batch; done += r.done; skipped += r.skipped;
        }
        if (skipped) setError(`${skipped} stayed: stock or another record was made from them.`);
        if (batch && done) { const b = batch; offerUndo({ label: `${done} ${noun} archived`, undo: () => undoArchive(b) }); }
      }
      set(NONE);
      router.refresh();
    });
  };

  const plain = "font-semibold text-brand hover:underline disabled:opacity-60";
  return (
    <SelectionContext.Provider value={{ has: (ref) => picked.has(ref), toggle }}>
      {page.length > 0 && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-b border-line px-4 py-2 text-[0.85rem] text-muted sm:px-5">
          <label className="inline-flex cursor-pointer items-center gap-2"><input type="checkbox" className="h-4 w-4" checked={pageTicked} onChange={togglePage} /> Select this page</label>
          {list && total > page.length && picked.size < total && <button type="button" disabled={busy} className={plain} onClick={everything}>Select all {total.toLocaleString("en-IN")}</button>}
          {error && <span role="status" className="font-medium text-bad">{error}</span>}
        </div>
      )}
      {children}
      {picked.size > 0 && (
        <div className="sticky bottom-0 z-20 flex flex-wrap items-center gap-3 border-t border-line bg-card px-4 py-3 text-[0.9rem] shadow-[0_-4px_12px_rgba(0,0,0,0.12)] sm:px-5">
          <span className="font-semibold">{picked.size.toLocaleString("en-IN")} selected</span>
          <button type="button" disabled={busy} onClick={() => void act()} className="inline-flex items-center gap-1.5 rounded-md bg-brand px-4 py-1.5 font-semibold text-white hover:bg-brand-dark disabled:opacity-60">
            {restore ? <RotateCcw className="h-4 w-4" /> : <Archive className="h-4 w-4" />} {busy ? "Working…" : restore ? "Restore selected" : "Archive selected"}
          </button>
          <button type="button" disabled={busy} className={plain} onClick={() => set(NONE)}>Clear</button>
        </div>
      )}
    </SelectionContext.Provider>
  );
}
