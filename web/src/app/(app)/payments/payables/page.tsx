import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";
import { Badge, Card, Skeleton } from "@/components/ui";
import { ParamSelect } from "@/components/FilterBar";
import { PayBar } from "@/components/PayBar";
import { FileLink, ListFooter, PayTable, day, linker, type Col } from "@/components/PayList";
import { accountsOf, partyKey } from "@/lib/bank/data";
import { tail } from "@/lib/bank/model";
import { PAGE_SIZE, payablesList, readPayParams, type PayableRow } from "@/lib/payments";
import { rupeesShort, rupees2 } from "@/lib/money";

import { PayAdd } from "@/components/pay/PayAdd";
import { ArchiveOne } from "@/components/archive/Buttons";
import { Selection } from "@/components/archive/Selection";
import { payableItem } from "@/lib/archive/items";
import { DoneCard, PendingOrDone } from "@/components/pay/Done";
import { MarkPaid } from "@/components/pay/MarkPaid";
import { Marked } from "@/components/pay/Marked";
import { canDecide, canUploadDocs, currentStaff } from "@/lib/auth";

type SP = Promise<Record<string, string | undefined>>;

export default function PayablesPage({ searchParams }: { searchParams: SP }) {
  return <Suspense fallback={<Card><Skeleton rows={12} /></Card>}><Body searchParams={searchParams} /></Suspense>;
}

async function Body({ searchParams }: { searchParams: SP }) {
  await connection();
  const sp = await searchParams;
  const p = readPayParams(sp);
  if (p.show === "done") return <><PayBar entity={p.entity ?? "all"} q={p.q} placeholder="Supplier, invoice, broker">{null}</PayBar><PendingOrDone base="/payments/payables" sp={sp} done sheet="M Pur" /><DoneCard p={p} sp={sp} side="out" base="/payments/payables" title="Paid bills" /><Marked side="out" title="Payments to suppliers marked here" /></>;
  const d = await payablesList(p);
  const [me, banks] = await Promise.all([currentStaff(), accountsOf(d.rows.map((r) => r.vendor))]);
  const edit = canUploadDocs(me?.role), remove = canDecide(me?.role);
  const link = linker("/payments/payables", sp);
  const cols: Col<PayableRow>[] = [
    { key: "vendor", label: "Supplier", cell: (r) => <span className="font-semibold">{r.vendor}{r.app_id && <span className="ml-1.5"><Badge tone="info">added here</Badge></span>}</span>, nowrap: false },
    { key: "entity", label: "Company", under: "Supplier", info: "The business the entry belongs to: SPF is Sambhav Pipes & Fittings, Sai is Sai Steel & Engineering.", cell: (r) => (r.entity === "SAI" ? "Sai" : "SPF") },
    { key: "invoice_no", label: "Invoice", info: "The invoice number as typed in the payment sheet.", cell: (r) => r.invoice_no },
    { key: "invoice_date", kind: "date", label: "Date", under: "Invoice", cell: (r) => day(r.invoice_date) },
    { key: "due_date", kind: "date", label: "Due", info: "The payment date: the invoice date plus the credit days.", cell: (r) => day(r.due_date) },
    { key: "purchased_for", label: "Bought for", under: "Supplier", tag: "For", cell: (r) => r.purchased_for },
    { key: "broker", label: "Broker", under: "Supplier", tag: "Broker", cell: (r) => r.broker },
    { key: "amount", kind: "number", label: "Invoice amount", right: true, cell: (r) => rupees2(r.amount) },
    { key: "paid", kind: "number", label: "Advance", under: "Invoice amount", tag: "Advance", right: true, cell: (r) => (Number(r.paid) ? rupees2(r.paid) : "") },
    { key: "tds", kind: "number", label: "TDS", under: "Invoice amount", tag: "TDS", right: true, cell: (r) => (Number(r.tds) ? rupees2(r.tds) : "") },
    { key: "pending", kind: "number", label: "To pay", right: true, cell: (r) => <span className="font-semibold">{rupees2(r.pending)}</span> },
    { key: "overdue_days", kind: "number", label: "Late", under: "Due", tag: "Late", right: true, cell: (r) => (Number(r.overdue_days) > 0 && Number(r.pending) > 0 ? <span className={Number(r.overdue_days) > 30 ? "font-semibold text-bad" : "text-warn"}>{r.overdue_days} d</span> : "") },
    { key: "checked", label: "Checked", under: "Note", cell: (r) => (r.checked ? <Badge tone="ok">Checked</Badge> : null) },
    { label: "Bill", group: "Bill", info: "A link to the bill file (scan or PDF).", cell: (r) => <FileLink url={r.file_url} /> },
    { label: "Bank", under: "Bill", info: "The supplier's saved bank account. It fills the RTGS / NEFT form by itself. Kept under Bank details.", cell: (r) => { const a = banks.get(partyKey(r.vendor)); return a ? <Link prefetch={false} href="/payments/bank" title={`${a.holder}, ${a.bank}, ${a.ifsc}`} className="whitespace-nowrap text-[0.82rem] text-brand hover:underline">{a.bank.split(" ")[0]} {tail(a.account)}</Link> : null; } },
    { key: "remark", label: "Note", info: "The remark written against the bill in the payment sheet.", cell: (r) => r.remark, nowrap: false },
    ...(edit || remove ? [{ label: "Actions", under: "Bill", cell: (r: PayableRow) => (
      <span className="inline-flex items-center justify-end gap-1.5">
        {edit && Number(r.pending) > 0 && <MarkPaid key={`${r.due_key}|${r.pending}`} side="out" dueKey={r.due_key} pending={Number(r.pending)} label="Mark paid" who={r.vendor ?? "the supplier"} />}
        {remove && <ArchiveOne kind="payable" item={payableItem(r)} />}
      </span>
    ) }] : []),
  ];
  return (
    <>
      <PayBar entity={p.entity ?? "all"} q={p.q} placeholder="Supplier, invoice, broker">
        <ParamSelect name="show" label="Show" value={p.show} options={[{ value: "all", label: "All pending" }, { value: "overdue", label: "Past the due date" }]} />
      </PayBar>
      <PendingOrDone base="/payments/payables" sp={sp} done={false} sheet="M Pur" />
      {edit && <PayAdd kind="purchase" />}
      <Card title="Creditors: who we owe">
        <Selection kind="payable" page={remove ? d.rows.map(payableItem) : []} total={d.total} list="pay-payables" noun="rows">
          <PayTable list="pay-payables" cols={cols} rows={d.rows} pick={remove ? payableItem : undefined} />
        </Selection>
        <ListFooter total={d.total} sum={d.sum} sumLabel="To pay" page={d.page} pages={d.pages} size={PAGE_SIZE} hrefFor={(n) => link({ page: n })} exportHref={link({ page: undefined }, "/api/export/pay-payables")} format={rupeesShort} />
      </Card>
      <Marked side="out" title="Payments to suppliers marked here" />
    </>
  );
}
