"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Bell } from "lucide-react";
import type { Notices } from "@/lib/notifications";
import { offerUndo } from "@/lib/undo";

const EVERY = 60_000;

/** The bell in the top bar. It looks for new notices every minute and shows each new one at the bottom of the screen as well. */
export function NotificationBell({ initial }: { initial: Notices }) {
  const router = useRouter();
  const [data, setData] = useState(initial);
  const [open, setOpen] = useState(false);
  const shown = useRef(new Set(initial.items.map((i) => i.id)));
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const look = async () => {
      if (document.visibilityState !== "visible") return;
      try {
        const r = await fetch("/api/notifications", { credentials: "same-origin" });
        if (!r.ok) return;
        const next = (await r.json()) as Notices;
        setData(next);
        const fresh = next.items.filter((i) => i.unread && !shown.current.has(i.id));
        next.items.forEach((i) => shown.current.add(i.id));
        fresh.slice(0, 2).forEach((i) => offerUndo({ label: i.title + (i.body ? `. ${i.body}` : ""), href: i.href }));
        if (fresh.length) router.refresh(); // the figures on the open page may have changed
      } catch { /* the next look tries again */ }
    };
    const timer = setInterval(look, EVERY);
    document.addEventListener("visibilitychange", look);
    return () => { clearInterval(timer); document.removeEventListener("visibilitychange", look); };
  }, [router]);

  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("mousedown", away);
    return () => document.removeEventListener("mousedown", away);
  }, [open]);

  const count = data.waiting + data.unread;
  const toggle = () => {
    setOpen((o) => !o);
    if (!open && data.unread) {
      void fetch("/api/notifications", { method: "POST", credentials: "same-origin" });
      setData((d) => ({ ...d, unread: 0 }));
    }
  };

  return (
    <div ref={box} className="relative">
      <button type="button" onClick={toggle} aria-expanded={open} aria-label={count ? `${count} notifications` : "Notifications"} title="Notifications" className="relative rounded-full p-2 text-muted hover:bg-surface hover:text-ink">
        <Bell className="h-[1.1rem] w-[1.1rem]" />
        {count > 0 && <span className="absolute -right-0.5 -top-0.5 min-w-[1.1rem] rounded-full bg-accent px-1 text-center text-[0.65rem] font-bold leading-[1.1rem] text-white">{count}</span>}
      </button>
      {open && (
        <div className="fixed inset-x-2 top-16 z-40 max-h-[70vh] overflow-auto rounded-lg border border-line bg-card shadow-lg sm:absolute sm:inset-x-auto sm:right-0 sm:top-full sm:mt-2 sm:w-96">
          <Link href="/mail/dispatch" onClick={() => setOpen(false)} className="block border-b border-line px-4 py-3 text-[0.9rem] font-semibold hover:bg-surface">
            {data.waiting ? `${data.waiting} mill mail${data.waiting === 1 ? "" : "s"} waiting for approval` : "No mill mails waiting for approval"}
          </Link>
          {data.items.length === 0 && <p className="px-4 py-5 text-[0.88rem] text-muted">Nothing new. When the mill&apos;s mail arrives it shows here.</p>}
          {data.items.map((i) => (
            <Link key={i.id} href={i.href} onClick={() => setOpen(false)} className={"block border-b border-line px-4 py-3 text-[0.86rem] last:border-b-0 hover:bg-surface " + (i.unread ? "bg-accent-soft" : "")}>
              <span className="block font-semibold text-ink">{i.title}</span>
              {i.body && <span className="block text-muted">{i.body}</span>}
              <span className="block text-[0.76rem] text-muted">{i.at}</span>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
