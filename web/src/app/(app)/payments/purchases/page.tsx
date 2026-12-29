import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";
import { Badge, Card, Skeleton } from "@/components/ui";
import { FilterShell } from "@/components/FilterBar";
import { PayExtras } from "@/components/PayBar";
import { FileLink, ListFooter, PayTable, day, linker, type Col } from "@/components/PayList";
import { accountsOf, partyKey } from "@/lib/bank/data";
import { tail } from "@/lib/bank/model";
import { PAGE_SIZE, purchasesList, readPayParams, type PurchaseRow } from "@/lib/payments";
import { rupees2, rupeesShort } from "@/lib/money";

import { PayAdd } from "@/components/pay/PayAdd";
import { ArchiveOne } from "@/components/archive/Buttons";
import { Selection } from "@/components/archive/Selection";
import { purchaseItem } from "@/lib/archive/items";
import { canDecide, canUploadDocs, currentStaff } from "@/lib/auth";

type SP = Promise<Record<string, string | undefined>>;

export default function PurchasesPage({ searchParams }: { searchParams: SP }) {
  return <Suspense fallback={<Card><Skeleton rows={12} /></Card>}><Body searchParams={searchParams} /></Suspense>;
}

async function Body({ searchParams }: { searchParams: SP }) {
  await connection();
  const sp = await searchParams;
  const p = readPayParams(sp);
  const d = await purchasesList(p);
  const [me, banks] = await Promise.all([currentStaff(), accountsOf(d.rows.map((r) => r.vendor))]);
  const edit = canUploadDocs(me?.role), remove = canDecide(me?.role);
  const link = linker("/payments/purchases", sp);
  const cols: Col<PurchaseRow>[] = [
    { key: "invoice_date", kind: "date", label: "Date", cell: (r) => day(r.invoice_date) },
    { key: "invoice_no", label: "Invoice", under: "Date", info: "The invoice number as typed in the payment sheet.", cell: (r) => <span className="font-semibold">{r.invoice_no}{r.app_id && <span className="ml-1.5"><Badge tone="info">added here</Badge></span>}</span> },
    { key: "entity", label: "Company", under: "Date", info: "The business the entry belongs to: SPF is Sambhav Pipes & Fittings, Sai is Sai Steel & Engineering.", cell: (r) => (r.entity === "SAI" ? "Sai" : "SPF") },
    { key: "vendor", label: "Supplier", cell: (r) => r.vendor, nowrap: false },
    { key: "purchased_for", label: "Purchased for", under: "Supplier", tag: "For", cell: (r) => r.purchased_for },
    { key: "amount", kind: "number", label: "Amount", right: true, cell: (r) => <span className="font-medium">{rupees2(r.amount)}</span> },
    { key: "credit_days", kind: "number", label: "Days", under: "Due", tag: "Credit days", info: "Credit days: how many days after the invoice the payment is allowed.", right: true, cell: (r) => r.credit_days },
    { key: "due_date", kind: "date", label: "Due", info: "The payment date: the invoice date plus the credit days.", cell: (r) => day(r.due_date) },
    { key: "broker", label: "Broker", cell: (r) => r.broker },
    { key: "purchased_by", label: "Bought by", under: "Broker", tag: "Bought by", cell: (r) => r.purchased_by },
    { key: "checked_by", label: "Checked by", under: "Broker", tag: "Checked by", cell: (r) => r.checked_by },
    { label: "Bill", group: "Bill and pay", info: "A link to the bill file (scan or PDF).", cell: (r) => <FileLink url={r.file_url} /> },
    { label: "Bank", under: "Bill", info: "The supplier's saved bank account. It fills the RTGS / NEFT form by itself. Kept under Bank details.", cell: (r) => { const a = banks.get(partyKey(r.vendor)); return a ? <Link prefetch={false} href="/payments/bank" title={`${a.holder}, ${a.bank}, ${a.ifsc}`} className="whitespace-nowrap text-[0.82rem] text-brand hover:underline">{a.bank.split(" ")[0]} {tail(a.account)}</Link> : null; } },
    { label: "Pay", under: "Bill", info: "Fills HDFC's RTGS / NEFT form (PDF) for this invoice: the supplier's saved bank details fill it, or they are read from its bill.", cell: (r) => (!r.app_id && Number(r.amount) > 0 && r.invoice_no && r.vendor ? <Link prefetch={false} href={`/payments/purchases/rtgs?${new URLSearchParams({ inv: r.invoice_no, party: r.vendor, entity: r.entity })}`} className="rounded-md border border-line bg-field px-2 py-1 text-[0.78rem] font-medium text-brand hover:border-brand">RTGS form</Link> : null) },
    ...(remove ? [{ label: "Actions", under: "Bill", cell: (r: PurchaseRow) => <ArchiveOne kind="purchase" item={purchaseItem(r)} /> }] : []),
  ];
  return (
    <FilterShell grades={[]} hide={["book", "grade", "thickness", "unit"]} extra={<PayExtras entity={p.entity ?? "all"} q={p.q} placeholder="Invoice, supplier, broker" />}>
      {edit && <PayAdd kind="purchase" />}
      <Card title="Purchase invoices">
        <Selection kind="purchase" page={remove ? d.rows.map(purchaseItem) : []} total={d.total} list="pay-purchases" noun="purchase invoices">
          <PayTable list="pay-purchases" cols={cols} rows={d.rows} pick={remove ? purchaseItem : undefined} />
        </Selection>
        <ListFooter total={d.total} sum={d.sum} sumLabel="Purchased" page={d.page} pages={d.pages} size={PAGE_SIZE} hrefFor={(n) => link({ page: n })} exportHref={link({ page: undefined }, "/api/export/pay-purchases")} format={rupeesShort} />
      </Card>
    </FilterShell>
  );
}
