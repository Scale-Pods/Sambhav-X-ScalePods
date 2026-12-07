import Link from "next/link";
import { Badge } from "@/components/ui";
import { day } from "@/components/PayList";
import type { ThreadRow } from "@/lib/mail/tracker";
import { Tick } from "./Controls";

const SUB: [string, string][] = [["/mail/tracker", "Conversations"], ["/mail/tracker/clients", "Clients"], ["/mail/tracker/study", "Study and rules"]];

export function SubNav({ at }: { at: string }) {
  return (
    <nav className="mb-4 flex flex-wrap gap-2" aria-label="Tracker">
      {SUB.map(([href, text]) => (
        <Link key={href} href={href} aria-current={at === href ? "page" : undefined}
          className={"rounded-md border border-line px-3 py-1 text-[0.85rem] font-medium " + (at === href ? "bg-ink text-surface" : "text-muted hover:text-ink")}>{text}</Link>
      ))}
    </nav>
  );
}

const material = (m: NonNullable<ThreadRow["materials"]>[number]) => [m.item, m.grade, m.size, m.qty && `${m.qty} ${m.unit ?? ""}`.trim()].filter(Boolean).join(" · ");

export function Threads({ rows, canTick }: { rows: ThreadRow[]; canTick: boolean }) {
  if (!rows.length) return <p className="px-5 py-10 text-center text-muted">Nothing matches.</p>;
  return (
    <ul className="divide-y divide-line">
      {rows.map((r) => (
        <li key={r.id} className="space-y-1.5 px-5 py-3">
          <div className="flex flex-wrap items-center gap-2">
            <Link href={`/mail/mailbox?mb=${r.mailbox_id}&t=${r.gmail_thread_id}`} className="font-semibold text-brand hover:underline [overflow-wrap:anywhere]">{r.subject || "(no subject)"}</Link>
            {r.needs_reply && <Badge tone="warning">Waiting for our reply</Badge>}
            {r.lead_status === "needs_follow_up" && <Badge tone="warning">Needs follow-up</Badge>}
            {r.lead_status === "dead_lead" && <Badge tone="error">Dead lead</Badge>}
            {r.outcome && <Badge tone={r.outcome === "won" ? "ok" : r.outcome === "lost" ? "error" : "info"}>{r.outcome.replace("_", " ")}{r.manual ? " (ticked)" : " (AI)"}</Badge>}
            {!r.analysed && <Badge>Not analysed yet</Badge>}
          </div>
          <p className="text-[0.85rem] text-muted [overflow-wrap:anywhere]">
            {day(r.last_at)} · {r.mailbox}
            {r.party_id && <> · <Link href={`/mail/tracker/clients/${r.party_id}`} className="hover:underline">{r.client}</Link></>}
            {r.owner && <> · {r.owner}</>}
          </p>
          {r.materials && r.materials.length > 0 && <p className="text-[0.85rem] [overflow-wrap:anywhere]">{r.materials.slice(0, 4).map(material).join("; ")}</p>}
          {r.evidence && !r.manual && <p className="text-[0.82rem] text-muted">AI: {r.evidence}</p>}
          <div className="flex flex-wrap items-center gap-3">
            {canTick && <Tick id={r.id} outcome={r.outcome ?? ""} competitor={r.competitor ?? ""} rate={r.competitor_rate ?? ""} />}
            {canTick && <a href={`/api/mail/quotation?thread=${r.id}`} className="text-[0.85rem] font-medium text-brand hover:underline">Quotation Excel</a>}
          </div>
        </li>
      ))}
    </ul>
  );
}
