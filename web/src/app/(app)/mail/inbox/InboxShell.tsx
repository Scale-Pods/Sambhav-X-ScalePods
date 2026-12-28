"use client";

import Link from "next/link";
import { useState, useSyncExternalStore, type CSSProperties, type ReactNode } from "react";
import { AlertCircle, CheckCheck, Clock, Columns2, EyeOff, Factory, FileText, Inbox, Mail, Maximize2, Menu, Plus, Send, ShieldAlert, Star, Trash2 } from "lucide-react";

// The Inbox's frame: a menu button (three lines) folds the labels on the left to a column of icons, as Gmail does; pressed again, the names come back.
// The folded column takes its own room (the list never sits over it) and every icon says its name when the pointer rests on it.
// The choice is remembered in the browser. Below the wide layout the labels are a row of chips and the button is not shown.
//
// Two ways to read, and a button to change between them (remembered too):
//   full   the list takes the whole width; an opened mail takes its place, with the labels folded to icons. The start on a laptop.
//   split  the list and the opened mail side by side. The start on a big screen (SPLIT_FROM pixels and up).
// The pages style their rows and headers with group-data-[layout=full]/mail and group-data-[layout=split]/mail.

const KEY = "mail-rail";
const listeners = new Set<() => void>();
const subscribe = (cb: () => void) => { listeners.add(cb); window.addEventListener("storage", cb); return () => { listeners.delete(cb); window.removeEventListener("storage", cb); }; };
const read = () => { try { return localStorage.getItem(KEY) === "closed"; } catch { return false; } };
const write = (closed: boolean) => { try { localStorage.setItem(KEY, closed ? "closed" : "open"); } catch { /* the choice is just not remembered */ } listeners.forEach((f) => f()); };

const LAYOUT = "mail-layout", SPLIT_FROM = 1700;
type Layout = "full" | "split";
const readLayout = (): Layout => {
  try { const v = localStorage.getItem(LAYOUT); if (v === "full" || v === "split") return v; } catch { /* not remembered: go by the screen */ }
  return window.innerWidth >= SPLIT_FROM ? "split" : "full";
};
const writeLayout = (v: Layout) => { try { localStorage.setItem(LAYOUT, v); } catch { /* the choice is just not remembered */ } listeners.forEach((f) => f()); };
const subscribeLayout = (cb: () => void) => { const off = subscribe(cb); window.addEventListener("resize", cb); return () => { off(); window.removeEventListener("resize", cb); }; };

const ICONS = { inbox: Inbox, urgent: AlertCircle, followup: Clock, replied: CheckCheck, ignored: EyeOff, dispatch: Factory, starred: Star, sent: Send, drafts: FileText, all: Mail, spam: ShieldAlert, trash: Trash2 } as const;
export type RailItem = { key: keyof typeof ICONS; name: string; info: string; href: string; count: number; on: boolean };

export function InboxShell({ toolbar, items, admin, list, reader, reading }: { toolbar: ReactNode; items: RailItem[]; admin: boolean; list: ReactNode; reader: ReactNode; reading: boolean }) {
  const kept = useSyncExternalStore(subscribe, read, () => false);
  const layout = useSyncExternalStore(subscribeLayout, readLayout, () => "full" as Layout);
  const full = layout === "full";
  const [peek, setPeek] = useState(false); // the label names asked for while a mail is open at full width
  const wide = full && reading;
  const closed = wide ? !peek : kept;
  const fold = () => (wide ? setPeek(!peek) : write(!kept));
  const columns = !full ? "xl:[grid-template-columns:var(--rail)_minmax(0,24rem)_minmax(0,1fr)]" : "xl:[grid-template-columns:var(--rail)_minmax(0,1fr)]";
  const pane = full ? "" : "xl:max-h-[calc(100vh-9.5rem)] xl:overflow-y-auto";
  return (
    <div className="group/mail space-y-3" data-layout={layout}>
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" onClick={fold} aria-label={closed ? "Show the label names" : "Fold the labels"} aria-pressed={!closed} title={closed ? "Show the label names" : "Fold the labels"}
          className="hidden rounded-full p-2 text-muted hover:bg-surface hover:text-ink xl:inline-flex"><Menu className="h-5 w-5" /></button>
        {toolbar}
        <button type="button" onClick={() => writeLayout(full ? "split" : "full")} title={full ? "Show the list and the mail side by side" : "Give an opened mail the full width"}
          className="hidden items-center gap-1.5 rounded-full border border-line px-3 py-1.5 text-[0.82rem] font-medium text-muted hover:bg-surface hover:text-ink xl:inline-flex">
          {full ? <Columns2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}{full ? "Side by side" : "Full width"}
        </button>
      </div>

      <div className={"grid gap-4 " + columns} style={{ "--rail": closed ? "3rem" : "12.5rem" } as CSSProperties}>
        <nav aria-label="Mail labels" className={"flex flex-wrap gap-1 xl:flex-col xl:flex-nowrap xl:gap-1 " + (reading ? "hidden xl:flex" : "")}>
          {admin && (
            <a href="/api/mail/google/connect" title="Add mailbox"
              className={"mb-1 hidden items-center rounded-2xl bg-brand-soft text-[0.9rem] font-semibold text-brand hover:bg-brand hover:text-white xl:flex " + (closed ? "h-10 w-10 justify-center" : "gap-3 px-3.5 py-3")}>
              <Plus className="h-5 w-5 shrink-0" />{!closed && <span className="whitespace-nowrap">Add mailbox</span>}
            </a>
          )}
          {items.map((l) => {
            const Icon = ICONS[l.key];
            return (
              <Link key={l.key} href={l.href} title={`${l.name}${l.count ? ` (${l.count.toLocaleString("en-IN")})` : ""}: ${l.info}`} aria-current={l.on ? "page" : undefined} aria-label={l.name}
                className={"relative flex shrink-0 items-center whitespace-nowrap rounded-full text-[0.9rem] gap-3 px-3.5 py-2 " + (closed ? "xl:h-10 xl:w-10 xl:justify-center xl:gap-0 xl:p-0 " : "") + (l.on ? "bg-brand-soft font-bold text-brand" : "text-ink hover:bg-surface")}>
                <Icon className="h-[1.1rem] w-[1.1rem] shrink-0" />
                <span className={"flex-1 " + (closed ? "xl:hidden" : "")}>{l.name}</span>
                {l.count > 0 && <span className={"text-[0.78rem] " + (l.on ? "font-bold" : "text-muted") + (closed ? " xl:hidden" : "")}>{l.count.toLocaleString("en-IN")}</span>}
                {closed && l.count > 0 && <span className="absolute right-0.5 top-0.5 hidden h-2 w-2 rounded-full bg-accent xl:block" aria-hidden />}
              </Link>
            );
          })}
        </nav>

        <section aria-label="Mails" className={(!reading ? "block " : full ? "hidden " : "hidden xl:block ") + "min-w-0 " + pane}>{list}</section>
        <section aria-label="Reading pane" className={"min-w-0 rounded-xl border border-line bg-card px-4 pb-5 sm:px-5 " + (reading ? "block " : full ? "hidden " : "hidden xl:block ") + pane}>{reader}</section>
      </div>
    </div>
  );
}
