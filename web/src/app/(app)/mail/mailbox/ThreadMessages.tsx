"use client";

import { useState, type ReactNode } from "react";
import { ChevronDown, ChevronUp, Paperclip } from "lucide-react";

export type ThreadItem = { id: string; avatar: ReactNode; name: string; snippet: string; at: string; files: number; draft: boolean; head: ReactNode; body: ReactNode; open: boolean };

/** The mails of one conversation, oldest first. The latest (and any unread) are open; the earlier ones are one line each until they are pressed, as in Gmail. */
export function ThreadMessages({ items }: { items: ThreadItem[] }) {
  const [open, setOpen] = useState<Set<string>>(() => new Set(items.filter((i) => i.open).map((i) => i.id)));
  const [known, setKnown] = useState(() => items.map((i) => i.id).join());
  const now = items.map((i) => i.id).join();
  if (now !== known) { // a mail was added (a reply was sent, a draft saved): open the new one, leave the others as they are
    const before = new Set(known.split(","));
    setKnown(now);
    setOpen(new Set([...open, ...items.filter((i) => i.open && !before.has(i.id)).map((i) => i.id)]));
  }
  const toggle = (id: string) => setOpen((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const all = items.every((i) => open.has(i.id));
  return (
    <div className="space-y-2">
      {items.length > 1 && (
        <p className="flex justify-end"><button type="button" onClick={() => setOpen(new Set(all ? items.slice(-1).map((i) => i.id) : items.map((i) => i.id)))} className="inline-flex items-center gap-1 text-[0.8rem] font-medium text-brand hover:underline">
          {all ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}{all ? "Fold the earlier mails" : `Open all ${items.length} mails`}</button></p>
      )}
      {items.map((m) => open.has(m.id) ? (
        <section key={m.id} className="rounded-lg border border-line p-3 sm:p-4">
          <div className="flex items-start gap-2">
            <div className="min-w-0 flex-1">{m.head}</div>
            {items.length > 1 && <button type="button" onClick={() => toggle(m.id)} aria-label={`Fold the mail from ${m.name}`} title="Fold this mail" className="rounded-full p-1 text-muted hover:bg-surface hover:text-ink"><ChevronUp className="h-4 w-4" /></button>}
          </div>
          <div className="mt-3 space-y-3">{m.body}</div>
        </section>
      ) : (
        <button key={m.id} type="button" onClick={() => toggle(m.id)} title="Open this mail" className="flex w-full items-center gap-3 rounded-lg border border-line px-3 py-2 text-left hover:bg-surface sm:px-4">
          {m.avatar}
          <span className="min-w-0 max-w-[40%] shrink-0 truncate text-[0.88rem] font-semibold">{m.name}</span>
          <span className="min-w-0 flex-1 truncate text-[0.84rem] text-muted">{m.draft && <span className="mr-1 font-semibold text-warn">Draft</span>}{m.snippet}</span>
          {m.files > 0 && <span className="inline-flex shrink-0 items-center gap-0.5 text-[0.76rem] text-muted"><Paperclip className="h-3.5 w-3.5" />{m.files}</span>}
          <span className="shrink-0 text-[0.78rem] text-muted">{m.at}</span>
        </button>
      ))}
    </div>
  );
}
