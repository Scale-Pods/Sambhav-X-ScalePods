import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";
import { Card, Skeleton } from "@/components/ui";
import { ListFooter, PayTable, linker, type Col } from "@/components/PayList";
import { canUploadDocs, currentStaff } from "@/lib/auth";
import { PAGE, readFilters, staffList, summary, threads, VIEWS, type BoxSummary } from "@/lib/mail/tracker";
import { SubNav, Threads } from "./parts";

export const metadata = { title: "Mail tracker · Sambhav Stock" };
type SP = Promise<Record<string, string | undefined>>;
const field = "rounded-md border border-line bg-field px-2 py-1.5 text-[0.85rem] text-ink";

export default function TrackerPage({ searchParams }: { searchParams: SP }) {
  return <Suspense fallback={<Card><Skeleton rows={12} /></Card>}><Body searchParams={searchParams} /></Suspense>;
}

async function Body({ searchParams }: { searchParams: SP }) {
  await connection();
  const sp = await searchParams;
  const f = readFilters(sp);
  const me = await currentStaff().catch(() => null);
  const [boxes, staff, d] = await Promise.all([summary(), staffList(), threads(f)]);
  const link = linker("/mail/tracker", sp);
  const cols: Col<BoxSummary>[] = [
    { label: "Mailbox", cell: (b) => <Link href={`/mail/tracker?mb=${b.id}`} className="text-brand hover:underline">{b.address}</Link> },
    { label: "Business conversations", right: true, cell: (b) => b.threads },
    { label: "Waiting for reply", right: true, cell: (b) => b.reply },
    { label: "Follow-up", right: true, cell: (b) => b.follow },
    { label: "Dead leads", right: true, cell: (b) => b.dead },
    { label: "Not analysed", right: true, cell: (b) => b.waiting_ai },
  ];
  return (
    <>
      <SubNav at="/mail/tracker" />
      <Card title="All mailboxes" className="mb-5"><PayTable cols={cols} rows={boxes} empty="No mailbox is connected yet." /></Card>
      <form className="mb-4 flex flex-wrap items-center gap-2" action="/mail/tracker">
        <select name="view" defaultValue={f.view} aria-label="Show" className={field}>{VIEWS.map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select>
        <select name="mb" defaultValue={f.mb ?? ""} aria-label="Mailbox" className={field}><option value="">All mailboxes</option>{boxes.map((b) => <option key={b.id} value={b.id}>{b.address}</option>)}</select>
        <select name="owner" defaultValue={f.owner ?? ""} aria-label="Owner" className={field}><option value="">Any owner</option>{staff.map((s) => <option key={s.id} value={s.id}>{s.full_name}</option>)}</select>
        <input name="q" defaultValue={f.q} placeholder="Company, contact, city, material, grade" className={field + " w-72"} />
        <label className="text-[0.82rem] text-muted">From <input type="date" name="from" defaultValue={f.from ?? ""} className={field} /></label>
        <label className="text-[0.82rem] text-muted">To <input type="date" name="to" defaultValue={f.to ?? ""} className={field} /></label>
        <button className="rounded-md bg-brand px-3.5 py-1.5 text-[0.85rem] font-medium text-white hover:bg-brand-dark">Show</button>
      </form>
      <Card title="Conversations, quotations and follow-ups">
        <Threads rows={d.rows} canTick={canUploadDocs(me?.role)} />
        <ListFooter total={d.total} page={f.page} pages={d.pages} size={PAGE} hrefFor={(n) => link({ page: n })} format={(v) => String(v)} />
      </Card>
    </>
  );
}
