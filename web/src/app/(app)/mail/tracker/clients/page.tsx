import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";
import { Card, Skeleton } from "@/components/ui";
import { ListFooter, PayTable, day, linker, type Col } from "@/components/PayList";
import { canUploadDocs, currentStaff } from "@/lib/auth";
import { clashes, clients, PAGE, staffList, uuid, type ClientRow } from "@/lib/mail/tracker";
import { Owner } from "../Controls";
import { SubNav } from "../parts";

export const metadata = { title: "Mail clients · Sambhav Stock" };
type SP = Promise<Record<string, string | undefined>>;
const field = "rounded-md border border-line bg-field px-2 py-1.5 text-[0.85rem] text-ink";

export default function TrackerClients({ searchParams }: { searchParams: SP }) {
  return <Suspense fallback={<Card><Skeleton rows={12} /></Card>}><Body searchParams={searchParams} /></Suspense>;
}

async function Body({ searchParams }: { searchParams: SP }) {
  await connection();
  const sp = await searchParams;
  const f = { q: sp.q ?? "", status: sp.status ?? "all", owner: uuid(sp.owner), page: Math.max(1, Number(sp.page) || 1) };
  const me = await currentStaff().catch(() => null);
  const [d, staff, open] = await Promise.all([clients(f), staffList(), clashes()]);
  const link = linker("/mail/tracker/clients", sp);
  const cols: Col<ClientRow>[] = [
    { label: "Client", cell: (r) => <Link href={`/mail/tracker/clients/${r.id}`} className="font-semibold text-brand hover:underline">{r.name}</Link> },
    { label: "Company", cell: (r) => r.company },
    { label: "City", cell: (r) => [r.city, r.country].filter(Boolean).join(", ") },
    { label: "Contacts", cell: (r) => <span className="block lg:min-w-[14rem]">{r.contacts}</span> },
    { label: "Inquiries", right: true, cell: (r) => r.inquiries },
    { label: "Won", right: true, cell: (r) => r.won },
    { label: "Lost", right: true, cell: (r) => r.lost },
    { label: "No reply", right: true, cell: (r) => r.no_reply },
    { label: "Last contact", nowrap: true, cell: (r) => day(r.last_contact) },
    { label: "Owner", cell: (r) => r.owner },
  ];
  return (
    <>
      <SubNav at="/mail/tracker/clients" />
      {open.length > 0 && (
        <Card title="Who does this client belong to?" className="mb-5">
          <ul className="divide-y divide-line">
            {open.map((c) => (
              <li key={c.party_id} className="flex flex-wrap items-center justify-between gap-2 px-5 py-3">
                <span><span className="font-semibold">{c.name}</span> <span className="text-[0.85rem] text-muted">{c.mailboxes}</span></span>
                {canUploadDocs(me?.role) && <Owner partyId={c.party_id} staff={staff} />}
              </li>
            ))}
          </ul>
        </Card>
      )}
      <form className="mb-4 flex flex-wrap items-center gap-2" action="/mail/tracker/clients">
        <select name="status" defaultValue={f.status} aria-label="Status" className={field}>
          <option value="all">All clients</option><option value="active">Active</option><option value="lost">Lost clients</option>
          <option value="revive">Lost-lead list (dead leads and lost clients)</option>
        </select>
        <select name="owner" defaultValue={f.owner ?? ""} aria-label="Owner" className={field}><option value="">Any owner</option>{staff.map((s) => <option key={s.id} value={s.id}>{s.full_name}</option>)}</select>
        <input name="q" defaultValue={f.q} placeholder="Company, contact, phone, city, country" className={field + " w-72"} />
        <button className="rounded-md bg-brand px-3.5 py-1.5 text-[0.85rem] font-medium text-white hover:bg-brand-dark">Show</button>
      </form>
      <Card title="Clients found in mail">
        <PayTable wholeWords cols={cols} rows={d.rows} empty="No clients yet. They appear once mail has been analysed and the daily run has passed." />
        <ListFooter total={d.total} page={f.page} pages={d.pages} size={PAGE} hrefFor={(n) => link({ page: n })} format={(v) => String(v)} />
      </Card>
    </>
  );
}
