"use client";

import { useEffect, useState, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import { Menu, X } from "lucide-react";

/**
 * The menu on a phone or small tablet (below 1024 px, where the left menu is not shown): a button for the top bar that slides the same
 * menu in from the left. It closes when a page is picked, on a tap outside, or on Esc. `children` is the menu itself (the same links the
 * desktop sidebar shows), `footer` the Privacy / theme / sign-out part, `logo` the dark-background logo.
 */
export function MobileMenu({ logo, children, footer }: { logo: ReactNode; children: ReactNode; footer: ReactNode }) {
  const path = usePathname();
  const [openAt, setOpenAt] = useState<string | null>(null); // the page it was opened on: moving to another page closes it by itself
  const open = openAt === path;
  const setOpen = (v: boolean) => setOpenAt(v ? path : null);

  useEffect(() => {
    if (!open) return;
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") setOpenAt(null); };
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden"; // the page behind does not scroll while the menu is open
    window.addEventListener("keydown", key);
    return () => { document.body.style.overflow = prev; window.removeEventListener("keydown", key); };
  }, [open]);

  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className="grid h-10 w-10 shrink-0 place-items-center rounded-lg border border-line text-ink hover:bg-surface lg:hidden" aria-label="Open the menu" aria-expanded={open}>
        <Menu className="h-5 w-5" />
      </button>
      {open && (
        <div className="fixed inset-0 z-50 lg:hidden" role="dialog" aria-modal="true" aria-label="Menu">
          <button type="button" className="absolute inset-0 bg-black/50" onClick={() => setOpen(false)} aria-label="Close the menu" />
          <aside className="absolute left-0 top-0 flex h-dvh w-[min(20rem,86vw)] flex-col bg-steel px-4 pb-4 pt-4 shadow-[10px_0_30px_rgba(0,0,0,0.4)]">
            <div className="mb-4 flex items-center justify-between gap-3">
              <div className="w-40 min-w-0">{logo}</div>
              <button type="button" onClick={() => setOpen(false)} className="grid h-10 w-10 shrink-0 place-items-center rounded-md text-steel-ink hover:bg-white/[0.08] hover:text-white" aria-label="Close the menu"><X className="h-5 w-5" /></button>
            </div>
            <div className="flex min-h-0 flex-1 flex-col">{children}</div>
            <div className="mt-3 border-t border-white/10 pt-3">{footer}</div>
          </aside>
        </div>
      )}
    </>
  );
}
