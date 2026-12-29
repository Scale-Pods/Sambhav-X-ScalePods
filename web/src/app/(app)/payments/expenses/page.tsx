import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";
import { Badge, Card, Skeleton } from "@/components/ui";
import { FilterShell, ParamSelect } from "@/components/FilterBar";
import { PayBar, PayExtras } from "@/components/PayBar";
import { FileLink, ListFooter, PayTable, day, linker, type Col } from "@/components/PayList";
import { PAGE_SIZE, expensesList, readPayParams, type ExpenseRow } from "@/lib/payments";
import { rupeesShort, rupees2 } from "@/lib/money";

import { PayAdd } from "@/components/pay/PayAdd";
import { ArchiveOne } from "@/components/archive/Buttons";
import { Selection } from "@/components/archive/Selection";
import { expenseItem } from "@/lib/archive/items";
import { DoneCard } from "@/components/pay/Done";
import { MarkPaid } from "@/components/pay/MarkPaid";
import { Marked } from "@/components/pay/Marked";
import { canDecide, canUploadDocs, currentStaff } from "@/lib/auth";

const SHOW = [{ value: "all", label: "All bills" }, { value: "open", label: "Still to pay" }, { value: "done", label: "Paid" }];
type SP = Promise<Record<string, string | undefined>>;

export default function ExpensesPage({ searchParams }: { searchParams: SP }) {
  return <Suspense fallback={<Card><Skeleton rows={12} /></Card>}><Body searchParams={searchParams} /></Suspense>;
}

async function Body({ searchParams }: { searchParams: SP }) {
  await connection();
  const sp = await searchParams;
  const p = readPayParams(sp);
  if (p.show === "done") return <><PayBar entity={p.entity ?? "all"} q={p.q} placeholder="Type, supplier, invoice">{null}</PayBar><div className="mb-4"><ParamSelect name="show" label="Show" value={p.show} options={SHOW} /></div><DoneCard p={p} sp={sp} side="exp" base="/payments/expenses" title="Paid expenses" /><Marked side="exp" title="Expenses marked paid here" /></>;
  const d = await expensesList(p);
  const me = await currentStaff();
  const edit = canUploadDocs(me?.role), remove = canDecide(me?.role);
  const link = linker("/payments/expenses", sp);
  const cols: Col<ExpenseRow>[] = [
    { key: "invoice_date", kind: "date", label: "Date", cell: (r) => day(r.invoice_date) },
    { key: "category", label: "Type", under: "Paid to", cell: (r) => <span className="font-semibold">{r.category}{r.app_id && <span className="ml-1.5"><Badge tone="info">added here</Badge></span>}</span> },
    { key: "entity", label: "Company", under: "Date", info: "The business the entry belongs to: SPF is Sambhav Pipes & Fittings, Sai is Sai Steel & Engineering.", cell: (r) => (r.entity === "SAI" ? "Sai" : "SPF") },
    { key: "vendor", label: "Paid to", cell: (r) => r.vendor, nowrap: false },
    { key: "invoice_no", label: "Invoice", info: "The invoice number as typed in the payment sheet.", cell: (r) => r.invoice_no },
    { key: "amount", kind: "number", label: "Amount", right: true, cell: (r) => <span className="font-medium">{rupees2(r.amount)}</span> },
    { key: "tds", kind: "number", label: "TDS", under: "Amount", tag: "TDS", right: true, cell: (r) => (r.tds && Number(r.tds) ? rupees2(r.tds) : "") },
    { key: "checked_by", label: "Checked by", cell: (r) => r.checked_by },
    { label: "Bill", group: "Bill", info: "A link to the bill file (scan or PDF).", cell: (r) => <FileLink url={r.file_url} /> },
    ...(edit || remove ? [{ label: "Actions", under: "Bill", cell: (r: ExpenseRow) => (
      <span className="inline-flex items-center justify-end gap-1.5">
        {Number(r.paid ?? 0) >= Number(r.amount ?? 0) && Number(r.paid ?? 0) > 0 ? <Badge tone="ok">Paid</Badge> : edit && <MarkPaid key={`${r.due_key}|${r.paid}`} side="exp" dueKey={r.due_key} pending={Number(r.amount ?? 0) - Number(r.paid ?? 0)} label="Mark paid" who={r.vendor ?? "the supplier"} />}
        {remove && <ArchiveOne kind="expense" item={expenseItem(r)} />}
      </span>
    ) }] : []),
  ];
  return (
    <FilterShell grades={[]} hide={["book", "grade", "thickness", "unit"]} extra={<PayExtras entity={p.entity ?? "all"} q={p.q} placeholder="Type, supplier, invoice" />}>
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <ParamSelect name="show" label="Show" value={p.show} options={SHOW} />
        <Link href={`/payments/sheet?${new URLSearchParams({ co: p.entity === "SAI" ? "SAI" : "SPF", tab: "Exp" })}`} className="ml-auto text-[0.88rem] font-semibold text-brand hover:underline">Open as a sheet</Link>
      </div>
      {edit && <PayAdd kind="expense" />}
      <Card title="Expenses">
        <Selection kind="expense" page={remove ? d.rows.map(expenseItem) : []} total={d.total} list="pay-expenses" noun="expenses">
          <PayTable list="pay-expenses" cols={cols} rows={d.rows} pick={remove ? expenseItem : undefined} />
        </Selection>
        <ListFooter total={d.total} sum={d.sum} sumLabel="Spent" page={d.page} pages={d.pages} size={PAGE_SIZE} hrefFor={(n) => link({ page: n })} exportHref={link({ page: undefined }, "/api/export/pay-expenses")} format={rupeesShort} />
      </Card>
      <Marked side="exp" title="Expenses marked paid here" />
    </FilterShell>
  );
}
