import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";
import { Badge, Card, Skeleton } from "@/components/ui";
import { ParamSelect } from "@/components/FilterBar";
import { PayBar } from "@/components/PayBar";
import { ListFooter, PayTable, day, linker, type Col } from "@/components/PayList";
import { PAGE_SIZE, readPayParams, receivablesList, type ReceivableRow } from "@/lib/payments";
import { rupeesShort, rupees2 } from "@/lib/money";

import { PayAdd } from "@/components/pay/PayAdd";
import { ArchiveOne } from "@/components/archive/Buttons";
import { Selection } from "@/components/archive/Selection";
import { receivableItem } from "@/lib/archive/items";
import { DoneCard, PendingOrDone } from "@/components/pay/Done";
import { MarkPaid } from "@/components/pay/MarkPaid";
import { Marked } from "@/components/pay/Marked";
import { canDecide, canUploadDocs, currentStaff } from "@/lib/auth";

type SP = Promise<Record<string, string | undefined>>;

export default function ReceivablesPage({ searchParams }: { searchParams: SP }) {
  return <Suspense fallback={<Card><Skeleton rows={12} /></Card>}><Body searchParams={searchParams} /></Suspense>;
}

async function Body({ searchParams }: { searchParams: SP }) {
  await connection(); // "late" depends on today's date
  const sp = await searchParams;
  const p = readPayParams(sp);
  if (p.show === "done") return <><PayBar entity={p.entity ?? "all"} q={p.q} placeholder="Customer, invoice, PO, salesperson">{null}</PayBar><PendingOrDone base="/payments/receivables" sp={sp} done sheet="M Sale" /><DoneCard p={p} sp={sp} side="in" base="/payments/receivables" title="Paid invoices" /><Marked side="in" title="Money marked received here" /></>;
  const d = await receivablesList(p);
  const me = await currentStaff();
  const edit = canUploadDocs(me?.role), remove = canDecide(me?.role);
  const link = linker("/payments/receivables", sp);
  const cols: Col<ReceivableRow>[] = [
    { key: "party", label: "Customer", cell: (r) => <><span className="font-semibold">{r.party}</span>{r.app_id && <span className="ml-1.5"><Badge tone="info">added here</Badge></span>}{r.party && Number(r.overdue_days) > 0 && Number(r.pending) > 0 && <Link href={`/payments/reminders/prepare?${new URLSearchParams({ party: r.party, entity: r.entity })}`} className="ml-2 text-[0.78rem] font-medium text-brand hover:underline">Remind</Link>}</>, nowrap: false },
    { key: "entity", label: "Company", under: "Customer", info: "The business the entry belongs to: SPF is Sambhav Pipes & Fittings, Sai is Sai Steel & Engineering.", cell: (r) => (r.entity === "SAI" ? "Sai" : "SPF") },
    { key: "invoice_no", label: "Invoice", info: "The invoice number as typed in the payment sheet.", cell: (r) => r.invoice_no },
    { key: "invoice_date", kind: "date", label: "Date", under: "Invoice", cell: (r) => day(r.invoice_date) },
    { key: "due_date", kind: "date", label: "Due", info: "The payment date: the invoice date plus the credit days. Past it and unpaid means overdue.", cell: (r) => day(r.due_date) },
    { key: "po_no", label: "PO no.", under: "Customer", tag: "PO", cell: (r) => r.po_no },
    { key: "salesperson", label: "Salesperson", under: "Customer", tag: "Sales", cell: (r) => r.salesperson },
    { key: "amount", kind: "number", label: "Invoice amount", right: true, cell: (r) => rupees2(r.amount) },
    { key: "received", kind: "number", label: "Received", under: "Invoice amount", tag: "Received", right: true, cell: (r) => (Number(r.received) ? rupees2(r.received) : "") },
    { key: "pending", kind: "number", label: "Owed", right: true, cell: (r) => <span className="font-semibold">{rupees2(r.pending)}</span> },
    { key: "overdue_days", kind: "number", label: "Late", under: "Due", tag: "Late", right: true, cell: (r) => (Number(r.overdue_days) > 0 && Number(r.pending) > 0 ? <span className={Number(r.overdue_days) > 90 ? "font-semibold text-bad" : Number(r.overdue_days) > 30 ? "text-warn" : ""}>{r.overdue_days} d</span> : "") },
    { key: "kind", label: "Note", info: "Blocked means the money is stuck and needs follow-up. Any other label is the sheet's own note, shown as written.", cell: (r) => (r.kind ? <Badge tone={r.kind === "Blocked" ? "error" : r.kind === "Market" ? "info" : "warning"}>{r.kind}</Badge> : null) },
    ...(edit || remove ? [{ label: "Actions", cell: (r: ReceivableRow) => (
      <span className="inline-flex items-center justify-end gap-1.5">
        {edit && Number(r.pending) > 0 && <MarkPaid key={`${r.due_key}|${r.pending}`} side="in" dueKey={r.due_key} pending={Number(r.pending)} label="Mark received" who={r.party ?? "the customer"} />}
        {remove && <ArchiveOne kind="receivable" item={receivableItem(r)} />}
      </span>
    ) }] : []),
  ];
  return (
    <>
      <PayBar entity={p.entity ?? "all"} q={p.q} placeholder="Customer, invoice, PO, salesperson">
        <ParamSelect name="show" label="Show" value={p.show} options={[{ value: "all", label: "All pending" }, { value: "overdue", label: "Past the due date" }, { value: "blocked", label: "Blocked" }]} />
      </PayBar>
      <PendingOrDone base="/payments/receivables" sp={sp} done={false} sheet="M Sale" />
      {edit && <PayAdd kind="sales" />}
      <Card title="Debtors: who owes us">
        <Selection kind="receivable" page={remove ? d.rows.map(receivableItem) : []} total={d.total} list="pay-receivables" noun="rows">
          <PayTable list="pay-receivables" cols={cols} rows={d.rows} pick={remove ? receivableItem : undefined} />
        </Selection>
        <ListFooter total={d.total} sum={d.sum} sumLabel="Owed" page={d.page} pages={d.pages} size={PAGE_SIZE} hrefFor={(n) => link({ page: n })} exportHref={link({ page: undefined }, "/api/export/pay-receivables")} format={rupeesShort} />
      </Card>
      <Marked side="in" title="Money marked received here" />
    </>
  );
}
