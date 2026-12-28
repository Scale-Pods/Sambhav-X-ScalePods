"use client";

import { useEffect, useRef, useState } from "react";
import { Minus, Plus } from "lucide-react";

const KEY = "sheet-zoom", MIN = 0.5, MAX = 1.5;
const clamp = (z: number) => Math.min(MAX, Math.max(MIN, Math.round(z * 100) / 100));

/** The sheet on its white paper: it scrolls inside its own box, and can be made smaller or larger like Ctrl − and Ctrl + in Google Sheets. The size is remembered on this device; "Fit" shows every column at once. */
export function Paper({ html, width }: { html: string; width: number }) {
  const box = useRef<HTMLDivElement>(null);
  const [room, setRoom] = useState(0);
  const [chosen, setChosen] = useState<number | null>(null); // null = fit
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    let first = true;
    const see = new ResizeObserver(() => {
      setRoom(el.clientWidth);
      if (first) {
        first = false;
        try { const z = Number(localStorage.getItem(KEY)); if (z >= MIN && z <= MAX) setChosen(z); } catch { /* private window: fit */ }
      }
    });
    see.observe(el);
    return () => see.disconnect();
  }, []);
  // fitted, but never smaller than can be read: a phone scrolls sideways instead
  const fit = room ? Math.min(1.15, Math.max(room < 700 ? 0.8 : 0.62, Math.floor((room / width) * 1000) / 1000)) : 0.75;
  const zoom = chosen ?? fit;
  const pick = (z: number | null) => {
    setChosen(z);
    try { if (z == null) localStorage.removeItem(KEY); else localStorage.setItem(KEY, String(z)); } catch { /* not remembered */ }
  };
  const btn = "grid h-8 w-8 place-items-center text-muted hover:bg-surface hover:text-ink";
  return (
    <div className="overflow-hidden rounded-lg border border-line bg-card shadow-[0_1px_2px_rgba(24,34,45,0.04)]">
      <div className="flex items-center gap-2 border-b border-line px-3 py-1.5 text-[0.8rem] text-muted">
        <span>Size</span>
        <div className="flex items-center overflow-hidden rounded-md border border-line bg-field">
          <button type="button" className={btn} onClick={() => pick(clamp(zoom - 0.1))} aria-label="Smaller"><Minus className="h-3.5 w-3.5" /></button>
          <span className="num w-12 text-center text-ink">{Math.round(zoom * 100)}%</span>
          <button type="button" className={btn} onClick={() => pick(clamp(zoom + 0.1))} aria-label="Larger"><Plus className="h-3.5 w-3.5" /></button>
        </div>
        <button type="button" onClick={() => pick(null)} aria-pressed={chosen == null} className={"rounded-md border px-2.5 py-1 font-medium " + (chosen == null ? "border-brand text-brand" : "border-line hover:text-ink")}>Fit all columns</button>
      </div>
      <div ref={box} className="max-h-[max(22rem,calc(100dvh-15rem))] overflow-auto bg-white">
        <div style={{ zoom }} dangerouslySetInnerHTML={{ __html: html }} />
      </div>
    </div>
  );
}
