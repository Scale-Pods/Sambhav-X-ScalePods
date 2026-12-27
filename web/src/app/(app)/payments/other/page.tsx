import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";
import { Card, Skeleton } from "@/components/ui";
import { FilterShell } from "@/components/FilterBar";
import { PayExtras } from "@/components/PayBar";
import { FileLink, ListFooter, PayTable, day, linker, type Col } from "@/components/PayList";
import { PAGE_SIZE, brokerageList, gpayList, pettyList, readPayParams, type BrokerageRow, type GpayRow, type PettyRow } from "@/lib/payments";
import { amount, rupeesShort, rupees2 } from "@/lib/money";

import { PayAdd } from "@/components/pay/PayAdd";
import { ArchiveOne } from "@/components/archive/Buttons";
import { Selection } from "@/components/archive/Selection";
import { brokerageItem, gpayItem, pettyItem } from "@/lib/archive/items";
import { canDecide, canUploadDocs, currentStaff } from "@/lib/auth";

type SP = Promise<Record<string, string | undefined>>;
const VIEWS = [["gpay", "GPay payments"], ["cash", "Small cash expenses"], ["brokerage", "Brokerage"]] as const;

export default function OtherPage({ searchParams }: { searchParams: SP }) {
  return <Suspense fallback={<Card><Skeleton rows={12} /></Card>}><Body searchParams={searchParams} /></Suspense>;
}

async function Body({ searchParams }: { searchParams: SP }) {
  await connection();
  const sp = await searchParams;
  const p = readPayParams(sp);
  const view = VIEWS.find((v) => v[0] === sp.view)?.[0] ?? "gpay";
  const link = linker("/payments/other", sp);
  const me = await currentStaff();
  const edit = canUploadDocs(me?.role), remove = canDecide(me?.role);
  const chip = (on: boolean) => "rounded-md px-3 py-1.5 text-sm font-medium ring-1 ring-inset " + (on ? "bg-ink text-surface ring-ink" : "bg-field text-muted ring-line hover:text-ink");
  let table;
  if (view === "gpay") {
    const d = await gpayList(p);
    const cols: Col<GpayRow>[] = [
      { key: "entered_at", kind: "date", label: "Date", cell: (r) => day(r.entered_at) }, { key: "description", label: "What for", cell: (r) => <span className="font-semibold">{r.description}</span>, nowrap: false },
      { key: "for_whom", label: "For whom", cell: (r) => r.for_whom }, { key: "amount", kind: "number", label: "Amount", right: true, cell: (r) => <span className="font-medium">{rupees2(r.amount)}</span> },
      { key: "paid_by", label: "Paid by", cell: (r) => r.paid_by }, { label: "Screenshot", cell: (r) => <FileLink url={r.file_url} /> },
      ...(remove ? [{ label: "Actions", cell: (r: GpayRow) => <ArchiveOne kind="gpay" item={gpayItem(r)} /> }] : []),
    ];
    table = <><Selection kind="gpay" page={remove ? d.rows.map(gpayItem) : []} total={d.total} list="pay-gpay" noun="GPay payments"><PayTable list="pay-gpay" cols={cols} rows={d.rows} pick={remove ? gpayItem : undefined} /></Selection><ListFooter total={d.total} sum={d.sum} sumLabel="Paid" page={d.page} pages={d.pages} size={PAGE_SIZE} hrefFor={(n) => link({ page: n })} exportHref={link({ page: undefined }, "/api/export/pay-gpay")} format={rupeesShort} /></>;
  } else if (view === "cash") {
    const d = await pettyList(p);
    const cols: Col<PettyRow>[] = [
      { key: "entered_at", kind: "date", label: "Date", cell: (r) => day(r.entered_at) }, { key: "who", label: "Spent by", cell: (r) => r.who }, { key: "what", label: "On what", cell: (r) => <span className="font-semibold">{r.what}</span>, nowrap: false },
      { key: "amount", kind: "number", label: "Amount", right: true, cell: (r) => <span className="font-medium">{rupees2(r.amount)}</span> }, { label: "Bill", cell: (r) => <FileLink url={r.file_url} /> },
      ...(remove ? [{ label: "Actions", cell: (r: PettyRow) => <ArchiveOne kind="petty" item={pettyItem(r)} /> }] : []),
    ];
    table = <><Selection kind="petty" page={remove ? d.rows.map(pettyItem) : []} total={d.total} list="pay-cash" noun="small cash expenses"><PayTable list="pay-cash" cols={cols} rows={d.rows} pick={remove ? pettyItem : undefined} /></Selection><ListFooter total={d.total} sum={d.sum} sumLabel="Spent" page={d.page} pages={d.pages} size={PAGE_SIZE} hrefFor={(n) => link({ page: n })} exportHref={link({ page: undefined }, "/api/export/pay-cash")} format={rupeesShort} /></>;
  } else {
    const d = await brokerageList(p);
    const cols: Col<BrokerageRow>[] = [
      { key: "entry_date", kind: "date", label: "Date", cell: (r) => day(r.entry_date) }, { key: "entity", label: "Company", cell: (r) => (r.entity === "SAI" ? "Sai" : "SPF") },
      { key: "party", label: "Party", cell: (r) => <span className="font-semibold">{r.party}</span>, nowrap: false }, { key: "broker", label: "Broker", cell: (r) => r.broker },
      { key: "weight", kind: "number", label: "Weight", right: true, cell: (r) => (r.weight ? amount(r.weight) : "") }, { key: "rate", kind: "number", label: "Rate", right: true, cell: (r) => (r.rate ? amount(r.rate) : "") },
      { key: "basic_amount", kind: "number", label: "Basic", right: true, cell: (r) => <span className="font-medium">{rupees2(r.basic_amount)}</span> },
      { label: "Paper", cell: (r) => <FileLink url={r.file_url} /> },
      ...(remove ? [{ label: "Actions", cell: (r: BrokerageRow) => <ArchiveOne kind="brokerage" item={brokerageItem(r)} /> }] : []),
    ];
    table = <><Selection kind="brokerage" page={remove ? d.rows.map(brokerageItem) : []} total={d.total} list="pay-brokerage" noun="brokerage entries"><PayTable list="pay-brokerage" cols={cols} rows={d.rows} pick={remove ? brokerageItem : undefined} /></Selection><ListFooter total={d.total} sum={d.sum} sumLabel="Total" page={d.page} pages={d.pages} size={PAGE_SIZE} hrefFor={(n) => link({ page: n })} exportHref={link({ page: undefined }, "/api/export/pay-brokerage")} format={rupeesShort} /></>;
  }
  return (
    <FilterShell grades={[]} hide={["book", "grade", "thickness", "unit"]} extra={<PayExtras entity={p.entity ?? "all"} q={p.q} placeholder="Search" />}>
      <div className="mb-4 flex flex-wrap gap-2">
        {VIEWS.map(([k, l]) => <Link key={k} href={link({ view: k, page: undefined })} className={chip(view === k)}>{l}</Link>)}
      </div>
      {edit && <PayAdd key={view} kind={view === "cash" ? "petty" : view} />}
      <Card title={VIEWS.find((v) => v[0] === view)![1]}>{table}</Card>
    </FilterShell>
  );
}
