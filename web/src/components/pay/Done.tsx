import Link from "next/link";
import { ListFooter, FileLink, PayTable, day, linker, type Col } from "@/components/PayList";
import { Card } from "@/components/ui";
import { canUploadDocs, currentStaff } from "@/lib/auth";
import { rupees2, rupeesShort } from "@/lib/money";
import { PAGE_SIZE, doneList, type DoneRow, type PayParams } from "@/lib/payments";
import { PutBack } from "./PutBack";

const pill = (on: boolean) => "rounded-md px-3.5 py-1.5 text-[0.88rem] font-semibold ring-1 ring-inset " + (on ? "bg-ink text-surface ring-ink" : "bg-field text-muted ring-line hover:text-ink");

/** Pending | Done above a money list, with the way to the sheet view. */
export function PendingOrDone({ base, sp, done, sheet }: { base: string; sp: Record<string, string | undefined>; done: boolean; sheet: string }) {
  const link = linker(base, sp);
  return (
    <div className="mb-4 flex flex-wrap items-center gap-2">
      <Link href={link({ show: undefined, page: undefined })} aria-current={!done ? "page" : undefined} className={pill(!done)}>Pending</Link>
      <Link href={link({ show: "done", page: undefined })} aria-current={done ? "page" : undefined} className={pill(done)}>Done</Link>
      <Link href={`/payments/sheet?${new URLSearchParams({ co: sp.entity === "SAI" ? "SAI" : "SPF", tab: sheet })}`} className="ml-auto text-[0.88rem] font-semibold text-brand hover:underline">Open as a sheet</Link>
    </div>
  );
}

/** The paid invoices of one side, newest first. */
export async function DoneCard({ p, sp, side, base, title }: { p: PayParams; sp: Record<string, string | undefined>; side: "in" | "out" | "exp"; base: string; title: string }) {
  const [d, me] = await Promise.all([doneList(p, side), currentStaff()]);
  const link = linker(base, sp), edit = canUploadDocs(me?.role);
  const cols: Col<DoneRow>[] = [
    { label: side === "in" ? "Customer" : side === "out" ? "Supplier" : "Paid to", cell: (r) => <span className="font-semibold">{r.party}</span>, nowrap: false },
    { label: "Company", cell: (r) => (r.entity === "SAI" ? "Sai" : "SPF") },
    { label: "Invoice", cell: (r) => r.invoice_no }, { label: "Date", kind: "date", cell: (r) => day(r.invoice_date) },
    ...(side === "exp" ? [{ label: "Type", cell: (r: DoneRow) => r.category }] : [{ label: side === "in" ? "Salesperson" : "Bought by", cell: (r: DoneRow) => r.person }]),
    { label: "Invoice amount", right: true, cell: (r) => rupees2(r.amount) },
    { label: "Done on", kind: "date", info: "The day the money was marked here, or the day your team took the invoice off the Google Sheet.", cell: (r) => day(r.done_on) },
    { label: "Done by", cell: (r) => (r.how === "app" ? r.done_by ?? "Marked in the app" : r.how === "form" ? `${r.done_by ?? ""} (paid already)` : "Taken off the sheet") },
    ...(side === "in" ? [] : [{ label: "Bill", cell: (r: DoneRow) => <FileLink url={r.file_url} /> }]),
    ...(edit ? [{ label: "Actions", cell: (r: DoneRow) => (r.row_id ? <PutBack id={r.row_id} what={`${r.invoice_no ?? ""} ${r.party ?? ""}`} /> : null) }] : []),
  ];
  return (
    <Card title={title}>
      <PayTable cols={cols} rows={d.rows} empty="Nothing is done yet." />
      <ListFooter total={d.total} sum={d.sum} sumLabel="Amount" page={d.page} pages={d.pages} size={PAGE_SIZE} hrefFor={(n) => link({ page: n })} format={rupeesShort} />
    </Card>
  );
}
