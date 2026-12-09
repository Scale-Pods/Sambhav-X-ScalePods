"use client";

import { useEffect } from "react";

/**
 * On a phone a plain table with many columns turns into a stack of cards (the CSS for it is `.pt-cards` in globals.css, active below 640 px).
 * The CSS needs each cell to know its column name, so this marks every eligible table in the page: it copies the heading text of the column
 * onto each cell (`data-label`) and adds the class. A table is eligible when it has one header row, at least four columns, no merged cells,
 * and does not carry `no-grid` (heat maps, grids) or `data-keep-table`. It runs again whenever a table's content changes.
 */
const MIN_COLUMNS = 4;

function labelOf(th: Element): string {
  const c = th.cloneNode(true) as Element;
  c.querySelectorAll(".cursor-help, [role=tooltip], svg").forEach((e) => e.remove()); // the little "i" buttons and icons are not part of the name
  return (c.textContent ?? "").replace(/\s+/g, " ").trim();
}

/**
 * React attaches an internal key to each element as it hydrates it. Touching the class or attributes of a server-rendered table before that
 * would be reported as a hydration mismatch, so a table is left alone until its last cell has been hydrated (every earlier cell comes first).
 */
const hydrated = (t: HTMLTableElement) => {
  const last = t.querySelector(":scope > tbody > tr:last-child > :last-child") ?? t;
  return Object.keys(last).some((k) => k.startsWith("__reactFiber$"));
};

/** returns false when the table is not ready yet and should be looked at again shortly */
function mark(t: HTMLTableElement): boolean {
  if (!hydrated(t)) return false;
  const off = () => { t.classList.remove("pt-cards"); return true; };
  if (t.classList.contains("no-grid") || t.hasAttribute("data-keep-table")) return off();
  const heads = t.querySelectorAll(":scope > thead > tr");
  if (heads.length !== 1) return off();
  const ths = Array.from(heads[0].children) as HTMLTableCellElement[];
  if (ths.length < MIN_COLUMNS || ths.some((h) => h.colSpan > 1 || h.rowSpan > 1)) return off();
  const labels = ths.map(labelOf);
  let ok = true;
  const rows = t.querySelectorAll(":scope > tbody > tr");
  rows.forEach((tr) => {
    const cells = Array.from(tr.children) as HTMLTableCellElement[];
    if (cells.length === 1 && cells[0].colSpan >= ths.length) return; // an empty-state row: left as it is
    if (cells.length !== ths.length || cells.some((c) => c.colSpan > 1 || c.rowSpan > 1)) { ok = false; return; }
    cells.forEach((c, i) => { if (labels[i]) c.setAttribute("data-label", labels[i]); else c.removeAttribute("data-label"); });
  });
  if (ok) { t.classList.add("pt-cards"); return true; }
  return off();
}

export function PhoneTables() {
  useEffect(() => {
    const root = document.querySelector("main");
    if (!root) return;
    let frame = 0;
    let retry: ReturnType<typeof setTimeout> | undefined;
    const all = () => {
      let waiting = false;
      root.querySelectorAll("table").forEach((t) => { if (!mark(t as HTMLTableElement)) waiting = true; });
      // hydration changes nothing in the page, so no mutation will announce it: look again until every table is ready
      if (waiting) { clearTimeout(retry); retry = setTimeout(all, 150); }
    };
    const later = () => { if (!frame) frame = requestAnimationFrame(() => { frame = 0; all(); }); };
    all();
    const watch = new MutationObserver((list) => {
      for (const m of list) {
        const el = m.target instanceof Element ? m.target : m.target.parentElement;
        if (el?.closest("table")) return later();
        for (const n of Array.from(m.addedNodes)) if (n instanceof Element && (n.tagName === "TABLE" || n.querySelector("table"))) return later();
      }
    });
    watch.observe(root, { childList: true, subtree: true });
    return () => { watch.disconnect(); clearTimeout(retry); if (frame) cancelAnimationFrame(frame); };
  }, []);
  return null;
}
