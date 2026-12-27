"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { RotateCcw, X } from "lucide-react";
import { UNDO_EVENT, type UndoOffer } from "@/lib/undo";

const SECONDS = 15;
type Toast = UndoOffer & { id: number; left: number; busy?: boolean; error?: string };
let nextId = 0;

/** Notices at the bottom of the screen with an Undo button, each for fifteen seconds. Kept in the page frame, so they survive moving to another page. */
export function UndoToasts() {
  const router = useRouter();
  const [toasts, setToasts] = useState<Toast[]>([]);

  useEffect(() => {
    const add = (e: Event) => setToasts((t) => [...t.slice(-3), { ...(e as CustomEvent<UndoOffer>).detail, id: ++nextId, left: SECONDS }]);
    window.addEventListener(UNDO_EVENT, add);
    const tick = setInterval(() => setToasts((t) => (t.length ? t.map((x) => (x.busy ? x : { ...x, left: x.left - 1 })).filter((x) => x.left > 0) : t)), 1000);
    return () => { window.removeEventListener(UNDO_EVENT, add); clearInterval(tick); };
  }, []);

  const change = (id: number, patch: Partial<Toast>) => setToasts((t) => t.map((x) => (x.id === id ? { ...x, ...patch } : x)));
  const drop = (id: number) => setToasts((t) => t.filter((x) => x.id !== id));
  async function undo(toast: Toast) {
    if (!toast.undo) return;
    change(toast.id, { busy: true, error: undefined });
    const r = await toast.undo().catch(() => ({ ok: false, error: "The undo did not reach the server." }));
    if (r.ok) { drop(toast.id); router.refresh(); }
    else change(toast.id, { busy: false, left: SECONDS, error: r.error ?? "It could not be undone." });
  }

  if (!toasts.length) return null;
  return (
    <div className="fixed inset-x-0 bottom-4 z-50 flex flex-col items-center gap-2 px-3" aria-live="polite">
      {toasts.map((t) => (
        <div key={t.id} role="status" className="flex w-full max-w-md items-center gap-3 rounded-lg bg-ink px-4 py-3 text-[0.9rem] text-surface shadow-lg">
          <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{t.error ?? t.label}</span>
          {t.undo ? (
            <button type="button" disabled={t.busy} onClick={() => undo(t)} className="inline-flex shrink-0 items-center gap-1.5 rounded-md bg-accent px-3 py-1.5 text-[0.85rem] font-semibold text-white disabled:opacity-60">
              <RotateCcw className="h-3.5 w-3.5" /> {t.busy ? "Undoing…" : `Undo (${t.left})`}
            </button>
          ) : t.href ? (
            <Link href={t.href} onClick={() => drop(t.id)} className="shrink-0 rounded-md bg-accent px-3 py-1.5 text-[0.85rem] font-semibold text-white">Open</Link>
          ) : null}
          <button type="button" aria-label="Close" onClick={() => drop(t.id)} className="shrink-0 opacity-70 hover:opacity-100"><X className="h-4 w-4" /></button>
        </div>
      ))}
    </div>
  );
}
