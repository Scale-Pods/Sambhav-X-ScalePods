import { Suspense } from "react";
import { connection } from "next/server";
import { Badge, Card, Skeleton } from "@/components/ui";
import { FilterShell } from "@/components/FilterBar";
import { PayExtras } from "@/components/PayBar";
import { FileLink, ListFooter, PayTable, day, linker, type Col } from "@/components/PayList";
import { PAGE_SIZE, readPayParams, salesList, type SalesRow } from "@/lib/payments";
import { rupeesShort, rupees2 } from "@/lib/money";

import { PayAdd } from "@/components/pay/PayAdd";
import { ArchiveOne } from "@/components/archive/Buttons";
import { Selection } from "@/components/archive/Selection";
import { salesItem } from "@/lib/archive/items";
import { canDecide, canUploadDocs, currentStaff } from "@/lib/auth";

type SP = Promise<Record<string, string | undefined>>;

export default function SalesPage({ searchParams }: { searchParams: SP }) {
  return <Suspense fallback={<Card><Skeleton rows={12} /></Card>}><Body searchParams={searchParams} /></Suspense>;
}

async function Body({ searchParams }: { searchParams: SP }) {
  await connection(); // the period depends on today's date
  const sp = await searchParams;
  const p = readPayParams(sp);
  const d = await salesList(p);
  const me = await currentStaff();
  const edit = canUploadDocs(me?.role), remove = canDecide(me?.role);
  const link = linker("/payments/sales", sp);
  const cols: Col<SalesRow>[] = [
    { key: "invoice_date", kind: "date", label: "Date", cell: (r) => day(r.invoice_date) },
    { key: "invoice_no", label: "Invoice", under: "Date", cell: (r) => <span className="font-semibold">{r.invoice_no}{r.fy_mismatch && <span title="The date does not match the year in the invoice number" className="ml-1.5"><Badge tone="warning">check year</Badge></span>}{r.app_id && <span className="ml-1.5"><Badge tone="info">added here</Badge></span>}</span> },
    { key: "entity", label: "Company", under: "Date", info: "The business the entry belongs to: SPF is Sambhav Pipes & Fittings, Sai is Sai Steel & Engineering.", cell: (r) => (r.entity === "SAI" ? "Sai" : "SPF") },
    { key: "client", label: "Customer", cell: (r) => r.client, nowrap: false },
    { key: "salesperson", label: "Salesperson", under: "Customer", tag: "Sales", cell: (r) => r.salesperson },
    { key: "po_no", label: "PO no.", under: "Customer", tag: "PO", cell: (r) => r.po_no },
    { key: "amount", kind: "number", label: "Amount", right: true, cell: (r) => <span className="font-medium">{rupees2(r.amount)}</span> },
    { key: "credit_days", kind: "number", label: "Days", under: "Due", tag: "Credit days", info: "Credit days: how many days after the invoice the payment is allowed.", right: true, cell: (r) => r.credit_days },
    { key: "due_date", kind: "date", label: "Due", info: "The payment date: the invoice date plus the credit days.", cell: (r) => day(r.due_date) },
    { key: "transporter", label: "Transporter", cell: (r) => r.transporter },
    { key: "made_by", label: "Made by", under: "Transporter", tag: "Made by", cell: (r) => r.made_by },
    { label: "Bill", group: "Bill", cell: (r) => <FileLink url={r.file_url} /> },
    ...(remove ? [{ label: "Actions", under: "Bill", cell: (r: SalesRow) => <ArchiveOne kind="sales" item={salesItem(r)} /> }] : []),
  ];
  return (
    <FilterShell grades={[]} hide={["book", "grade", "thickness", "unit"]} extra={<PayExtras entity={p.entity ?? "all"} q={p.q} placeholder="Invoice, customer, PO, salesperson" />}>
      {edit && <PayAdd kind="sales" />}
      <Card title="Sales invoices">
        <Selection kind="sales" page={remove ? d.rows.map(salesItem) : []} total={d.total} list="pay-sales" noun="sales invoices">
          <PayTable list="pay-sales" cols={cols} rows={d.rows} pick={remove ? salesItem : undefined} />
        </Selection>
        <ListFooter total={d.total} sum={d.sum} sumLabel="Invoiced" page={d.page} pages={d.pages} size={PAGE_SIZE} hrefFor={(n) => link({ page: n })} exportHref={link({ page: undefined }, "/api/export/pay-sales")} format={rupeesShort} />
      </Card>
    </FilterShell>
  );
}
