"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Archive, BellRing, FileText, Forward, Inbox, Loader2, MailOpen, MailPlus, Reply, ReplyAll, ShieldAlert, Sparkles, Star, Trash2, Undo2, X } from "lucide-react";
import { buildInit, draftInit, openCompose, type CtxMsg } from "@/lib/mail/compose";
import type { MailClue } from "@/lib/mail/remind";
import { threadAction, type ThreadAction } from "./actions";
import { RemindPanel } from "./RemindPanel";
import { askText, askYes } from "@/lib/ask";

const btn = "inline-flex items-center gap-1.5 rounded-lg border border-line px-2 py-1.5 text-[0.82rem] font-medium hover:bg-surface disabled:opacity-50";

const row = (id: string) => document.querySelector(`li[data-thread="${CSS.escape(id)}"]`);

/** The buttons above a conversation: write (reply, reply to all, forward, a payment reminder, a quotation, edit the draft) and organise (star, mark unread, archive, trash, spam). They stay in view while a long conversation is scrolled (not on a phone, where they take several rows). */
export function MailActions({ mb, address, threadId, last, draft, draftId, starred, inInbox, trashed, spam, writable, remind, unread: wasUnread }: {
  mb: string; address: string; threadId: string; last: CtxMsg | null; draft: CtxMsg | null; draftId: string | null;
  starred: boolean; unread: boolean; inInbox: boolean; trashed: boolean; spam: boolean; writable: boolean;
  remind: MailClue | null; // what the conversation says about its customer; null when this login may not see what customers owe
}) {
  const router = useRouter();
  const [busy, start] = useTransition();
  const [err, setErr] = useState<string | null>(null);
  const done = useRef(false);
  const [read, setRead] = useState(false); // marked as read by opening it
  const unread = wasUnread && !read;
  const [reminding, setReminding] = useState(false);
  const [sum, setSum] = useState<{ text?: string; error?: string; busy?: boolean } | null>(null);
  async function summarise() {
    setSum({ busy: true });
    try {
      const r = await fetch("/api/mail/assist", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ mode: "summarise", mb, threadId }) });
      const j = (await r.json().catch(() => ({}))) as { ok?: boolean; text?: string; error?: string };
      setSum(r.ok && j.ok ? { text: j.text } : { error: j.error ?? "The AI could not answer." });
    } catch { setSum({ error: "The connection failed. Please try again." }); }
  }
  const act = (a: ThreadAction) => start(async () => { setErr(null); const r = await threadAction(mb, threadId, a); if (!r.ok) { setErr(r.error); return; } if (a === "unread") { setRead(false); row(threadId)?.removeAttribute("data-read"); } router.refresh(); });

  async function aiReply(to: CtxMsg) {
    const ins = await askText("Reply with AI", "Write the reply", { label: "What should the reply say?", placeholder: "For example: we can deliver by Friday, payment 30 days", long: true, emptyYes: "Suggest a reply" }, "Leave it empty and the AI suggests one. You read and change it before anything is sent.");
    if (ins !== null) openCompose({ ...buildInit("reply", mb, address, to, threadId), assist: ins });
  }

  // opening a conversation marks it read, as Gmail does. Its line in the list is changed here: loading the whole page again for it doubled what each mail cost.
  useEffect(() => {
    if (!writable || !unread || done.current) return;
    done.current = true;
    void threadAction(mb, threadId, "read").then((r) => { if (r.ok) { setRead(true); row(threadId)?.setAttribute("data-read", ""); } }).catch(() => {});
  }, [writable, unread, mb, threadId]);

  const summaryBox = sum && (
    <div className="rounded-lg border border-brand/40 bg-brand-soft/40 px-3 py-2.5 text-[0.88rem]">
      <div className="mb-1 flex items-center justify-between gap-2"><span className="flex items-center gap-1.5 text-[0.74rem] font-semibold uppercase tracking-wider text-brand"><Sparkles className="h-3.5 w-3.5" />AI summary</span>
        <button type="button" onClick={() => setSum(null)} aria-label="Close the summary" className="text-muted hover:text-ink"><X className="h-4 w-4" /></button></div>
      {sum.busy && <p className="flex items-center gap-2 text-muted"><Loader2 className="h-4 w-4 animate-spin" />Reading the conversation…</p>}
      {sum.error && <p className="text-bad">{sum.error}</p>}
      {sum.text && <><p className="whitespace-pre-wrap leading-relaxed">{sum.text}</p><p className="mt-1.5 text-[0.74rem] text-muted">Written by the AI from this conversation. Check anything important in the mails below.</p></>}
    </div>
  );
  const summariseBtn = <button type="button" disabled={sum?.busy} className={btn} onClick={() => void summarise()}><Sparkles className="h-4 w-4 text-brand" />Summarise</button>;
  if (!writable) return <div className="space-y-1.5"><div>{summariseBtn}</div>{summaryBox}<p className="rounded-md bg-warn-soft px-3 py-1.5 text-[0.82rem] text-warn">Replying, sending and organising are off: this mailbox is connected read-only, or your login may only read mail. An administrator can connect the mailbox again from the Mailboxes tab to allow them.</p></div>;
  return (
    <>
      <div className="-mx-4 flex flex-wrap items-center gap-1 border-b border-line bg-card px-4 py-2.5 sm:sticky sm:top-[4.4rem] sm:z-[5] sm:-mx-5 sm:px-5 group-data-[layout=split]/mail:xl:top-0">
        {last && <>
          <button type="button" className={btn} onClick={() => openCompose(buildInit("reply", mb, address, last, threadId))}><Reply className="h-4 w-4" />Reply</button>
          <button type="button" className={btn} onClick={() => openCompose(buildInit("replyall", mb, address, last, threadId))}><ReplyAll className="h-4 w-4" />Reply all</button>
          <button type="button" className={btn} onClick={() => openCompose(buildInit("forward", mb, address, last, threadId))}><Forward className="h-4 w-4" />Forward</button>
          <button type="button" className={btn} title="The AI writes a reply for you to check" onClick={() => void aiReply(last)}><Sparkles className="h-4 w-4 text-brand" />AI reply</button>
        </>}
        {summariseBtn}
        {last && remind && <button type="button" className={btn + (reminding ? " border-brand text-brand" : "")} aria-expanded={reminding} onClick={() => setReminding(!reminding)} title="Payment reminder: send this customer their overdue invoices, in this conversation"><BellRing className="h-4 w-4 text-brand" />Reminder</button>}
        {last && <Link className={btn} href={`/mail/quotations/make?${new URLSearchParams({ mb, t: threadId })}`} title="Make a quotation from this mail and answer in this conversation"><FileText className="h-4 w-4 text-brand" />Quotation</Link>}
        {draft && draftId && <button type="button" className={btn + " border-brand text-brand"} onClick={() => openCompose(draftInit(mb, address, draft, threadId, draftId))}><MailPlus className="h-4 w-4" />Edit draft</button>}
        <span className="mx-1 h-5 w-px bg-line" />
        <button type="button" disabled={busy} className={btn} onClick={() => act(starred ? "unstar" : "star")} title={starred ? "Remove the star" : "Star"}><Star className={"h-4 w-4 " + (starred ? "fill-warn text-warn" : "")} /></button>
        <button type="button" disabled={busy} className={btn} onClick={() => act(unread ? "read" : "unread")} title={unread ? "Mark as read" : "Mark as unread"}><MailOpen className="h-4 w-4" /></button>
        {inInbox ? <button type="button" disabled={busy} className={btn} onClick={() => act("archive")} title="Archive" aria-label="Archive"><Archive className="h-4 w-4" /></button>
          : !trashed && !spam && <button type="button" disabled={busy} className={btn} onClick={() => act("inbox")} title="Move to the Inbox"><Inbox className="h-4 w-4" />Move to Inbox</button>}
        {trashed ? <button type="button" disabled={busy} className={btn} onClick={() => act("untrash")}><Undo2 className="h-4 w-4" />Restore from Trash</button>
          : <button type="button" disabled={busy} className={btn} onClick={async () => { if (await askYes("Move this conversation to Trash? It stays there for 30 days.", "Move to Trash", true)) act("trash"); }} title="Move to Trash"><Trash2 className="h-4 w-4" /></button>}
        {spam ? <button type="button" disabled={busy} className={btn} onClick={() => act("notspam")}>Not spam</button>
          : <button type="button" disabled={busy} className={btn} onClick={async () => { if (await askYes("Report this conversation as spam? It moves to the Spam folder.", "Report spam", true)) act("spam"); }} title="Report spam"><ShieldAlert className="h-4 w-4" /></button>}
      </div>
      {err && <p className="text-[0.82rem] text-bad">{err}</p>}
      {reminding && last && remind && <RemindPanel clue={remind} reply={() => buildInit("replyall", mb, address, last, threadId)} onClose={() => setReminding(false)} />}
      {summaryBox}
    </>
  );
}
