"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { X } from "lucide-react";

/** A small window over the page. Esc, the cross and a click beside it close it. */
export function Box({ title, sub, onClose, children, wide }: { title: string; sub?: ReactNode; onClose: () => void; children: ReactNode; wide?: boolean }) {
  const box = useRef<HTMLDialogElement>(null);
  useEffect(() => { if (box.current && !box.current.open) { box.current.showModal(); box.current.querySelector<HTMLElement>("[data-first]")?.focus(); } }, []);
  return (
    <dialog ref={box} aria-label={title} onCancel={(e) => { e.preventDefault(); onClose(); }} onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}
      className={"mx-auto my-auto max-h-[88dvh] overflow-hidden rounded-xl border border-line bg-card p-0 text-ink shadow-2xl backdrop:bg-black/55 " + (wide ? "w-[min(40rem,calc(100vw-1.5rem))]" : "w-[min(24rem,calc(100vw-1.5rem))]")}>
      <div className="flex max-h-[88dvh] flex-col">
        <div className="flex items-start gap-3 border-b border-line px-5 py-3">
          <div className="min-w-0 flex-1"><h2 className="font-display text-[1.05rem] font-bold leading-snug [overflow-wrap:anywhere]">{title}</h2>{sub && <p className="mt-0.5 text-[0.84rem] text-muted">{sub}</p>}</div>
          <button type="button" onClick={onClose} aria-label="Close" className="rounded-md p-1.5 text-muted hover:bg-surface hover:text-ink"><X className="h-4 w-4" /></button>
        </div>
        <div className="overflow-y-auto px-5 py-4">{children}</div>
      </div>
    </dialog>
  );
}
