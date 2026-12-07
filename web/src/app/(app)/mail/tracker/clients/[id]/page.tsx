import { Suspense } from "react";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Card, Skeleton } from "@/components/ui";
import { day } from "@/components/PayList";
import { canUploadDocs, currentStaff } from "@/lib/auth";
import { client, clientThreads, staffList } from "@/lib/mail/tracker";
import { Owner } from "../../Controls";
import { SubNav, Threads } from "../../parts";

export const metadata = { title: "Client · Sambhav Stock" };
type P = Promise<{ id: string }>;

export default function ClientPage({ params }: { params: P }) {
  return <Suspense fallback={<Card><Skeleton rows={10} /></Card>}><Body params={params} /></Suspense>;
}

async function Body({ params }: { params: P }) {
  await connection();
  const c = await client((await params).id);
  if (!c) notFound();
  const me = await currentStaff().catch(() => null);
  const [rows, staff] = await Promise.all([clientThreads(c.id), staffList()]);
  const facts: [string, string | null | undefined][] = [
    ["Our company", c.company], ["Location", [c.city, c.country].filter(Boolean).join(", ")], ["Contacts", c.contacts],
    ["Inquiries", `${c.inquiries} (won ${c.won}, lost ${c.lost}, no reply ${c.no_reply})`], ["Last contact", String(day(c.last_contact) ?? "")], ["Owner", c.owner],
  ];
  return (
    <>
      <SubNav at="/mail/tracker/clients" />
      <Card title={c.name} className="mb-5">
        <dl className="grid grid-cols-[minmax(7rem,auto)_1fr] gap-x-4 gap-y-1.5 px-5 py-4 text-[0.9rem]">
          {facts.map(([k, v]) => <div key={k} className="contents"><dt className="text-muted">{k}</dt><dd className="min-w-0 [overflow-wrap:anywhere]">{v || "—"}</dd></div>)}
        </dl>
        {canUploadDocs(me?.role) && <div className="border-t border-line px-5 py-3"><Owner partyId={c.id} staff={staff} /></div>}
      </Card>
      <Card title="Conversations"><Threads rows={rows} canTick={canUploadDocs(me?.role)} /></Card>
    </>
  );
}
