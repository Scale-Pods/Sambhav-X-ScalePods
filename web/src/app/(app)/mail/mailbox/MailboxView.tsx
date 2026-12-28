import Link from "next/link";
import { ArrowLeft, ChevronLeft, ChevronRight, ExternalLink, FileText, Paperclip, Search, Star } from "lucide-react";
import { Card } from "@/components/ui";
import { GmailLogo } from "@/components/GmailLogo";
import { canDecide, canUploadDocs } from "@/lib/auth";
import type { CtxMsg } from "@/lib/mail/compose";
import { isBusy } from "@/lib/mail/google";
import { LABELS, canWrite, draftOfThread, getThread, isLabelKey, listThreads, liveMailboxes, unreadCounts, PER_PAGE, type Addr, type LabelKey, type MailMessage, type MailThread, type ThreadRow } from "@/lib/mail/live";
import { quotesOfThread, type Brief } from "@/lib/quote/data";
import { InboxShell, type RailItem } from "../inbox/InboxShell";
import { BACK, ROW } from "../inbox/look";
import { ComposeButton, ComposeHost } from "./Composer";
import { LiveMailboxSelect } from "./LiveMailboxSelect";
import { MailActions } from "./MailActions";
import { MessageBody } from "./MessageBody";
import { ThreadMessages, type ThreadItem } from "./ThreadMessages";

const IST = "Asia/Kolkata";
const dayKey = (d: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: IST }).format(d);
/** Today: the time. This year: "12 Nov". Earlier: "12/11/25" (India time, as in Gmail). */
function short(iso: string): string {
  const d = new Date(iso), now = new Date();
  const fmt = (o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-IN", { ...o, timeZone: IST }).format(d);
  if (dayKey(d) === dayKey(now)) return fmt({ hour: "numeric", minute: "2-digit", hour12: true });
  if (dayKey(d).slice(0, 4) === dayKey(now).slice(0, 4)) return fmt({ day: "numeric", month: "short" });
  return fmt({ day: "2-digit", month: "2-digit", year: "2-digit" });
}
const full = (iso: string) => new Intl.DateTimeFormat("en-IN", { weekday: "short", day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit", hour12: true, timeZone: IST }).format(new Date(iso));
const size = (n: number) => (n >= 1_000_000 ? `${(n / 1_000_000).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1000))} KB`);

const HUES = ["bg-brand-soft text-brand", "bg-ok-soft text-ok", "bg-warn-soft text-warn", "bg-info-soft text-brand-dark", "bg-bad-soft text-bad"];
const hue = (s: string) => HUES[[...s].reduce((a, c) => a + c.charCodeAt(0), 0) % HUES.length];
const Avatar = ({ name, big }: { name: string; big?: boolean }) => <span className={`inline-flex ${big ? "h-10 w-10" : "h-9 w-9"} shrink-0 items-center justify-center rounded-full text-[0.85rem] font-semibold ${hue(name)}`}>{(name.replace(/[^A-Za-z0-9]/g, "").slice(0, 1) || "?").toUpperCase()}</span>;
const who = (a: Addr) => (a.name && a.name !== a.addr ? `${a.name}` : a.addr);
const people = (l: Addr[]) => l.map((a) => (a.name && a.name !== a.addr ? `${a.name} <${a.addr}>` : a.addr)).join(", ");

/** The first words of a mail, for its one-line form: its own words only, not the earlier mails copied under it. */
function opening(m: MailMessage): string {
  const t = m.text ?? (m.html ?? "").slice(0, 60_000).replace(/<(style|script|head)[\s\S]*?<\/\1>/gi, " ").replace(/<[^>]+>/g, " ").replace(/&nbsp;/gi, " ").replace(/&lt;/gi, "<").replace(/&gt;/gi, ">").replace(/&#39;|&rsquo;/gi, "'").replace(/&quot;/gi, '"').replace(/&amp;/gi, "&");
  return t.split(/\bOn .{5,120}\bwrote:|-{4,} ?(?:Original|Forwarded) message|\bFrom: .{3,120}\bSent:/i)[0].replace(/\s+/g, " ").trim().slice(0, 160);
}

type SP = Record<string, string | undefined>;

/** The Mailbox page: a connected Gmail mailbox read live, laid out like Gmail (labels, conversations, the reading pane). */
const ctx = (m: MailMessage): CtxMsg => ({ id: m.id, from: m.from, replyTo: m.replyTo, to: m.to, cc: m.cc, at: m.at, subject: m.subject, html: m.html, text: m.text, messageId: m.messageId, references: m.references, attachments: m.attachments.length });

export async function MailboxView({ sp, admin, role, money = false, path = "/mail/mailbox" }: { sp: SP; admin: boolean; role?: string; money?: boolean; path?: string }) {
  const boxes = await liveMailboxes();
  if (boxes.length === 0) {
    return (
      <Card><div className="px-5 py-12 text-center text-[0.95rem] text-muted">
        <p>No mailbox is connected yet.</p>
        {admin ? <a href="/api/mail/google/connect" className="mt-3 inline-block rounded-lg bg-brand px-4 py-2 text-sm font-medium text-white hover:bg-brand-dark">Connect a Gmail mailbox</a> : <p className="mt-1">Ask an administrator to connect one.</p>}
      </div></Card>
    );
  }
  const box = boxes.find((b) => b.id === sp.mb) ?? boxes[0];
  const label: LabelKey = isLabelKey(sp.label) ? sp.label : "inbox";
  const q = (sp.q ?? "").trim().slice(0, 120);
  const pt = sp.pt && /^[A-Za-z0-9_-]{4,300}$/.test(sp.pt) ? sp.pt : null;
  const sel = sp.t && /^[0-9a-f]{8,40}$/i.test(sp.t) ? sp.t : null;

  const href = (o: Record<string, string | null>) => {
    const u = new URLSearchParams();
    for (const [k, v] of Object.entries({ mb: box.id, label: label === "inbox" ? null : label, q: q || null, pt, t: sel, ...o })) if (v) u.set(k, v);
    return `${path}?${u}`;
  };

  // each part stands on its own: when Gmail refuses the list, an opened mail and the writing buttons still work
  const settle = <T,>(p: Promise<T>, what: string) => p.then((v) => ({ v, e: null }), (e: unknown) => { console.warn(`[mailbox] ${box.address} ${what}: ${e instanceof Error ? e.message : "failed"}`); return { v: null, e }; });
  const [found, counts, opened, tokenWrites, quotes] = await Promise.all([
    settle(listThreads(box.id, label, q, pt), "list"), unreadCounts(box.id).catch(() => ({ inbox: 0, drafts: 0 })),
    sel ? settle(getThread(box.id, sel, box.address), "conversation") : null, canWrite(box.id).catch(() => false), sel ? quotesOfThread(sel) : ([] as Brief[]),
  ]);
  const rows = found.v?.rows ?? [], next = found.v?.next ?? null, missed = found.v?.missed ?? 0;
  const thread: MailThread | null = opened?.v ?? null;
  const again = <Link href={href({})} replace className="font-medium text-brand hover:underline">Try again</Link>;
  const wait = <p className="mx-auto max-w-lg px-5 py-10 text-center text-[0.92rem] text-muted">Gmail has asked for a short pause on {box.address}, because many mails were read from it at the same moment. The mailbox is connected and nothing is lost. It opens again in about a minute. {again}</p>;

  // writing and organising: the mailbox's login must hold the permission, and so must the person's role (sending needs an approver)
  const writable = tokenWrites && canUploadDocs(role);
  const canSend = canDecide(role);
  const msgs = thread?.messages ?? [];
  const lastMsg = [...msgs].reverse().find((m) => !m.isDraft) ?? null;
  const draftMsg = [...msgs].reverse().find((m) => m.isDraft) ?? null;
  const draftId = writable && thread && draftMsg ? await draftOfThread(box.id, thread.id).catch(() => null) : null;
  const flag = (l: string) => msgs.some((m) => m.labels.includes(l));

  const gmailLink = (id: string) => `https://mail.google.com/mail/u/${encodeURIComponent(box.address)}/#all/${id}`;

  const toolbar = (
    <>
      <ComposeButton mb={box.id} address={box.address} disabled={!writable} why={tokenWrites ? "Your login may read mail but not write it" : "This mailbox is connected read-only: an administrator must connect it again"} />
      <LiveMailboxSelect value={box.id} options={boxes.map((b) => ({ value: b.id, label: b.address }))} canAdd={admin} />
      <form action={path} className="relative min-w-60 flex-1">
        <input type="hidden" name="mb" value={box.id} />
        {label !== "inbox" && <input type="hidden" name="label" value={label} />}
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
        <input name="q" defaultValue={q} placeholder="Search mail (like Gmail: from:name, has:attachment, subject:...)" className="w-full rounded-full border border-line bg-field py-2 pl-9 pr-3 text-[0.92rem]" />
      </form>
      <span className="ml-auto flex items-center gap-2 text-[0.82rem] text-muted">
        {pt && <Link href={href({ pt: null, t: null })} className="hover:text-ink hover:underline">First page</Link>}
        {next && <Link href={href({ pt: next, t: null })} className="inline-flex items-center gap-0.5 rounded-full px-2 py-1 hover:bg-surface hover:text-ink">Older<ChevronRight className="h-4 w-4" /></Link>}
      </span>
    </>
  );

  const items: RailItem[] = LABELS.map((l) => ({
    key: l.key, name: l.name, info: l.name === "Inbox" ? "Unread conversations" : `${l.name} of ${box.address}`,
    count: l.key === "inbox" ? counts.inbox : l.key === "drafts" ? counts.drafts : 0, on: l.key === label, href: href({ label: l.key === "inbox" ? null : l.key, pt: null, t: null }),
  }));

  const list = (
    <div className="overflow-hidden rounded-xl border border-line bg-card">
      {found.e !== null && (isBusy(found.e) ? wait : <p className="px-5 py-10 text-center text-[0.92rem] text-bad">{/Gmail said 40[13]|Google refused the login/.test(String(found.e)) ? "Google no longer lets the app into this mailbox. An administrator can connect it again (Mailboxes tab)." : "Gmail could not be reached just now."} {again}</p>)}
      {missed > 0 && <p className="border-b border-line bg-warn-soft px-4 py-2 text-[0.84rem] text-warn">{missed} conversation{missed === 1 ? " is" : "s are"} not shown: Gmail asked for a short pause. {again}</p>}
      {found.e === null && missed === 0 && rows.length === 0 && <p className="px-5 py-14 text-center text-muted">{q ? `No mail matches “${q}”.` : "Nothing here."}</p>}
      <ul className="divide-y divide-line">
        {rows.map((r) => {
          const on = r.id === sel;
          return (
            <li key={r.id} data-thread={r.id} className="group/row">
              <Link href={href({ t: r.id })} className={"flex gap-3 px-4 py-2.5 hover:bg-surface/70 " + (on ? "bg-brand-soft/60" : r.unread ? "bg-card" : "bg-surface/40")}>
                <Avatar name={r.last.name || r.last.addr} />
                <span className={ROW.box}>
                  <span className={ROW.top}>
                    <span className={ROW.who + (r.unread ? "font-bold group-data-read/row:font-medium group-data-read/row:text-muted" : "font-medium text-muted")}>{r.who}{r.count > 1 && <span className="ml-1 text-[0.78rem] font-normal text-muted">{r.count}</span>}</span>
                    <span className={ROW.at + (r.unread ? "font-bold text-ink group-data-read/row:font-normal group-data-read/row:text-muted" : "text-muted")}>{short(r.at)}</span>
                  </span>
                  <span className={"flex items-center gap-1 " + ROW.subject + (r.unread ? "font-semibold group-data-read/row:font-normal" : "")}>{r.starred && <Star className="h-3.5 w-3.5 shrink-0 fill-warn text-warn" />}<span className="truncate">{r.subject}</span></span>
                  <span className={"block truncate text-[0.82rem] text-muted " + ROW.rest}>{r.snippet}</span>
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
      <p className="border-t border-line px-4 py-2 text-[0.76rem] text-muted">{rows.length ? `Showing up to ${PER_PAGE} per page. ` : ""}Read live from {box.address}.</p>
    </div>
  );

  // the conversations before and after this one, in the order of the list
  const at = rows.findIndex((r) => r.id === sel);
  const step = (r: ThreadRow | undefined, label: string, icon: React.ReactNode) => r
    ? <Link href={href({ t: r.id })} aria-label={label} title={`${label}: ${r.subject}`} className="rounded-full p-1.5 text-muted hover:bg-surface hover:text-ink">{icon}</Link>
    : <span className="p-1.5 text-muted opacity-30">{icon}</span>;
  const remind = thread && money ? { subjects: [...new Set([thread.subject, ...msgs.map((m) => m.subject)])], files: msgs.flatMap((m) => m.attachments.map((x) => x.name)), people: [...new Set(msgs.flatMap((m) => [m.from, ...m.to, ...m.cc].map((x) => x.addr)))] } : null;

  const mails: ThreadItem[] = msgs.map((m, i) => ({
    id: m.id, name: who(m.from), avatar: <Avatar name={m.from.name || m.from.addr} />, snippet: opening(m), at: short(m.at), files: m.attachments.length, draft: m.isDraft,
    open: i === msgs.length - 1 || m.labels.includes("UNREAD"),
    head: (
      <div className="flex items-start gap-3">
        <Avatar name={m.from.name || m.from.addr} big />
        <div className="min-w-0 flex-1 text-[0.88rem]">
          <div className="flex flex-wrap items-baseline justify-between gap-x-4">
            <p className="min-w-0 break-words">{m.isDraft && <span className="mr-1.5 rounded bg-warn-soft px-1.5 py-0.5 text-[0.7rem] font-semibold uppercase text-warn">Draft</span>}<span className="font-bold">{who(m.from)}</span>{m.from.name && m.from.name !== m.from.addr ? <span className="text-muted"> &lt;{m.from.addr}&gt;</span> : null}</p>
            <p className="text-[0.8rem] text-muted">{full(m.at)}</p>
          </div>
          <p className="truncate text-muted" title={people(m.to)}>to {m.to.length ? m.to.map(who).join(", ") : "—"}</p>
          {m.cc.length > 0 && <p className="truncate text-muted" title={people(m.cc)}>cc {m.cc.map(who).join(", ")}</p>}
        </div>
      </div>
    ),
    body: (
      <>
        <MessageBody html={m.html} text={m.text} trim={i > 0} />
        {m.attachments.length > 0 && (
          <ul className="flex flex-wrap gap-2 border-t border-line pt-3">
            {m.attachments.map((a, k) => {
              const url = `/api/mail/attachment?${new URLSearchParams({ mb: box.id, m: m.id, a: a.attachmentId, name: a.name, mime: a.mime, view: "1" })}`;
              return (
                <li key={k} className="max-w-full">
                  <a href={url} target="_blank" rel="noreferrer" title={a.name} className="inline-flex max-w-full items-center gap-1.5 rounded-lg border border-line bg-surface px-2.5 py-1.5 text-[0.82rem] hover:border-brand sm:max-w-md">
                    {/pdf|image/i.test(a.mime) ? <FileText className="h-4 w-4 shrink-0 text-bad" /> : <Paperclip className="h-4 w-4 shrink-0 text-muted" />}<span className="truncate">{a.name}</span><span className="shrink-0 text-muted">{size(a.size)}</span>
                  </a>
                </li>
              );
            })}
          </ul>
        )}
      </>
    ),
  }));

  const reader = thread ? (
    <article className="space-y-3">
      <header className="space-y-1.5 pt-3">
        <div className="flex items-center justify-between gap-3">
          <Link href={href({ t: null })} className={BACK}><ArrowLeft className="h-4 w-4" /> Back to the list</Link>
          <span className="ml-auto flex items-center gap-1">
            {at >= 0 && step(rows[at - 1], "Newer", <ChevronLeft className="h-5 w-5" />)}
            {at >= 0 && step(rows[at + 1], "Older", <ChevronRight className="h-5 w-5" />)}
            <a href={gmailLink(thread.id)} target="_blank" rel="noreferrer" className="ml-1 inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-line px-3 py-1.5 text-[0.82rem] font-medium hover:bg-surface"><ExternalLink className="h-4 w-4" />Open in Gmail</a>
          </span>
        </div>
        <h2 className="break-words font-display text-xl font-semibold leading-snug">{thread.subject}</h2>
        <p className="flex flex-wrap items-center gap-1.5 text-[0.8rem] text-muted"><GmailLogo className="h-3 w-auto" />{box.address} · {thread.messages.length + thread.hidden} {thread.messages.length + thread.hidden === 1 ? "message" : "messages"}</p>
        {thread.hidden > 0 && <p className="text-[0.82rem] text-muted">The latest {thread.messages.length} are shown. The {thread.hidden} earlier ones are in Gmail: use “Open in Gmail”.</p>}
        {quotes.length > 0 && <p className="flex flex-wrap items-center gap-1.5 text-[0.82rem]"><FileText className="h-4 w-4 text-brand" />{quotes.map((x) => <Link key={x.id} href={`/mail/quotations/make?id=${x.id}`} className="rounded-full bg-brand-soft px-2.5 py-0.5 font-medium text-brand hover:underline">Quotation {x.no}, {x.stage === "sent" ? (x.status === "quoted" ? "sent" : x.status.replace("_", " ")) : x.stage === "in_mail" ? "in a draft mail" : "not sent yet"}</Link>)}</p>}
      </header>
      <MailActions key={thread.id} mb={box.id} address={box.address} threadId={thread.id} last={lastMsg ? ctx(lastMsg) : null} draft={draftMsg ? ctx(draftMsg) : null} draftId={draftId}
        starred={flag("STARRED")} unread={flag("UNREAD")} inInbox={flag("INBOX")} trashed={flag("TRASH")} spam={flag("SPAM")} writable={writable} remind={remind} />
      <ThreadMessages key={`m-${thread.id}`} items={mails} />
    </article>
  ) : sel ? <div className="space-y-2 pt-4"><Link href={href({ t: null })} className={BACK}><ArrowLeft className="h-4 w-4" /> Back to the list</Link>{isBusy(opened?.e) ? wait : <p className="text-[0.92rem] text-muted">That conversation could not be opened. {again}</p>}</div> : null;

  return (
    <>
      <InboxShell toolbar={toolbar} items={items} admin={admin} list={list} reading={Boolean(reader)}
        reader={reader ?? <p className="flex min-h-48 items-center justify-center text-center text-[0.92rem] text-muted">Select a conversation to read it.</p>} />
      <ComposeHost canSend={canSend} />
    </>
  );
}
