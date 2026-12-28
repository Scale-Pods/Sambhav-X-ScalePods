import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";
import { ArrowLeft } from "lucide-react";
import { Card, Skeleton } from "@/components/ui";
import { canDecide, canUploadDocs, currentStaff } from "@/lib/auth";
import { todayIST } from "@/lib/filters";
import type { CtxMsg } from "@/lib/mail/compose";
import { canWrite, liveMailboxes, recentThread, type MailThread } from "@/lib/mail/live";
import { isOurs } from "@/lib/mail/ours";
import { enquiryOf, lastOfNumber, quoteById, type Enquiry, type Saved } from "@/lib/quote/data";
import { TERMS, nextRevision, type Company, type Quote } from "@/lib/quote/model";
import { QuoteForm, type Start } from "./QuoteForm";

export const metadata = { title: "Quotation · Sambhav Stock" };
type SP = Promise<Record<string, string | undefined>>;
const UUID = /^[0-9a-f-]{36}$/i, THREAD = /^[0-9a-f]{8,40}$/i;

export default function MakePage({ searchParams }: { searchParams: SP }) {
  return <Suspense fallback={<Card><Skeleton rows={12} /></Card>}><Body searchParams={searchParams} /></Suspense>;
}

/** The mail a quotation answers: the last one of the conversation that is not a draft. */
function lastOf(t: MailThread | null): CtxMsg | null {
  const m = t && [...t.messages].reverse().find((x) => !x.isDraft);
  return m ? { id: m.id, from: m.from, replyTo: m.replyTo, to: m.to, cc: m.cc, at: m.at, subject: m.subject, html: m.html, text: m.text, messageId: m.messageId, references: m.references, attachments: m.attachments.length } : null;
}
const istDay = (iso: string) => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date(iso));

async function Body({ searchParams }: { searchParams: SP }) {
  await connection();
  const sp = await searchParams, me = await currentStaff().catch(() => null);
  const back = (href: string, text: string) => <Link href={href} className="mb-3 inline-flex items-center gap-1.5 text-sm font-medium text-muted hover:text-ink"><ArrowLeft className="h-4 w-4" />{text}</Link>;
  if (!canUploadDocs(me?.role)) return <>{back("/mail/quotations", "Quotations")}<Card><p className="px-5 py-10 text-muted">Your login may read quotations but not make them.</p></Card></>;

  const boxes = await liveMailboxes().catch(() => []);
  const from = sp.id ?? sp.rev, saved: Saved | null = from && UUID.test(from) ? await quoteById(from).catch(() => null) : null;
  if (from && !saved) return <>{back("/mail/quotations/made", "Quotations made in the app")}<Card><p className="px-5 py-10 text-muted">That quotation could not be found.</p></Card></>;
  const revising = Boolean(sp.rev && saved);

  const mb = saved ? saved.mailbox : sp.mb && UUID.test(sp.mb) ? sp.mb : null, t = saved ? saved.thread : sp.t && THREAD.test(sp.t) ? sp.t : null;
  const box = boxes.find((b) => b.id === mb) ?? null;
  let thread: MailThread | null = null, enquiry: Enquiry | null = null, mailError = false;
  if (box && t) {
    try { if (saved) { enquiry = await enquiryOf(box.id, t).catch(() => null); thread = enquiry?.thread ?? await recentThread(box.id, t, box.address); } else { enquiry = await enquiryOf(box.id, t); thread = enquiry?.thread ?? null; } } catch { mailError = true; }
  }

  const today = todayIST();
  let quote: Quote;
  if (saved) quote = revising ? { ...saved.quote, date: today, no: nextRevision(await lastOfNumber(saved.quote.company, saved.quote.no, today).catch(() => saved.quote.no)), lines: saved.quote.lines.map((l) => ({ ...l, was: l.kind === "item" && !l.regret ? l.rate : "" })) } : saved.quote;
  else {
    const company: Company = box?.address.toLowerCase().startsWith("saisteel") ? "SAI" : "SPF";
    const who = enquiry ? (enquiry.ask.replyTo[0] ?? enquiry.ask.from) : null, theirs = who && !isOurs(who.addr);
    quote = {
      company, no: "", date: today, party: enquiry?.customer?.party ?? "", address: enquiry?.customer?.address ?? "", attn: theirs && who.name !== who.addr ? who.name : "", email: theirs ? who.addr : "", phone: enquiry?.customer?.phone ?? "",
      enquiryDate: enquiry ? istDay(enquiry.ask.at) : "", clientRef: enquiry?.clientRef ?? "", lines: enquiry?.lines ?? [], terms: TERMS[company], showTotal: true,
    };
  }
  const start: Start = {
    id: saved && !revising ? saved.id : null, quote, stage: saved && !revising ? saved.stage : "draft", aside: Boolean(saved && !revising && saved.status === "withdrawn"), by: saved && !revising ? saved.by : null,
    revisionOf: revising ? saved!.id : saved?.revisionOf ?? null, revisedNo: revising ? saved!.quote.no : null, reason: revising ? null : saved?.reason ?? null,
    mailbox: box?.id ?? null, address: box?.address ?? null, thread: thread?.id ?? t, subject: thread?.subject ?? saved?.subject ?? null, last: lastOf(thread), notes: enquiry?.notes ?? [], enquiry: enquiry?.text ?? "", prefilled: Boolean(!saved && enquiry?.lines.length), read: Boolean(!saved && enquiry),
  };
  const writable = box ? await canWrite(box.id).catch(() => false) : false;
  const others = await Promise.all(boxes.map(async (b) => ({ id: b.id, address: b.address })));
  return (
    <>
      {box && t ? back(`/mail/mailbox?${new URLSearchParams({ mb: box.id, t })}`, "Back to the mail") : back("/mail/quotations/made", "Quotations made in the app")}
      {mailError && <p className="mb-3 rounded-md bg-warn-soft px-3 py-2 text-[0.88rem] text-warn">Gmail did not give the mail just now, so nothing could be filled in from it. Open this page again, or write the quotation by hand.</p>}
      <QuoteForm key={`${start.id ?? "new"}-${start.revisionOf ?? ""}-${start.thread ?? ""}`} start={start} boxes={others} writable={writable} canSend={canDecide(me?.role)} />
    </>
  );
}
