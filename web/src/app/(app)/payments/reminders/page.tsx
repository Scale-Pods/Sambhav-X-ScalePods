import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";
import { Card, Skeleton } from "@/components/ui";
import { PayTable, type Col } from "@/components/PayList";
import { historySummary, overdueDebtors, type Debtor } from "@/lib/reminders";
import { rupees } from "@/lib/money";
import { filterRows, readColState, rowValues, type ColKind } from "@/lib/colstate";

type SP = Promise<Record<string, string | undefined>>;

export default function RemindersPage({ searchParams }: { searchParams: SP }) {
  return <Suspense fallback={<Card><Skeleton rows={10} /></Card>}><Body searchParams={searchParams} /></Suspense>;
}

async function Body({ searchParams }: { searchParams: SP }) {
  await connection(); // "overdue" depends on today's date
  const sp = await searchParams;
  const entity = sp.entity === "SPF" || sp.entity === "SAI" ? sp.entity : null;
  const [all, hist] = await Promise.all([overdueDebtors(entity), historySummary()]);
  const last = (r: Debtor) => hist.get(r.party.trim().toLowerCase());
  // filters and sorting from the column menus: this list is short and complete, so it is filtered here rather than in the database
  const st = readColState(sp);
  const get: Record<string, (r: Debtor) => unknown> = { party: (r) => r.party, entity: (r) => (r.entity === "SAI" ? "Sai" : "SPF"), invoices: (r) => r.invoices, pending: (r) => r.pending, oldest_days: (r) => r.oldest_days, reminded: (r) => last(r)?.n ?? 0 };
  const kinds: Record<string, ColKind> = { invoices: "number", pending: "number", oldest_days: "number", reminded: "number" };
  const rows = filterRows(all, st, get, kinds);
  const values = Object.fromEntries(Object.keys(get).map((k) => [k, rowValues(all, st, get, k, kinds)]));
  const dayOf = (iso: string) => new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "Asia/Kolkata" }).format(new Date(iso));
  const total = rows.reduce((a, r) => a + r.pending, 0);
  const cols: Col<Debtor>[] = [
    { key: "party", label: "Customer", cell: (r) => <span className="font-semibold">{r.party}</span>, nowrap: false },
    { key: "entity", label: "Company", info: "The business the entry belongs to: SPF is Sambhav Pipes & Fittings, Sai is Sai Steel & Engineering.", cell: (r) => (r.entity === "SAI" ? "Sai" : "SPF") },
    { key: "invoices", kind: "number", label: "Overdue invoices", right: true, cell: (r) => r.invoices },
    { key: "pending", kind: "number", label: "Overdue amount (₹)", right: true, cell: (r) => <span className="font-semibold">{rupees(r.pending)}</span> },
    { key: "oldest_days", kind: "number", label: "Oldest overdue", info: "Days since the oldest unpaid invoice passed its due date.", right: true, cell: (r) => <span className={r.oldest_days > 90 ? "font-semibold text-bad" : r.oldest_days > 30 ? "text-warn" : ""}>{r.oldest_days} d</span> },
    { key: "reminded", kind: "number", label: "Reminded", info: "Reminders sent from the app to this customer, and when the last one went.", right: true, cell: (r) => { const h = last(r); return h ? <span>{h.n}× <span className="text-muted">· {dayOf(h.last)}</span></span> : <span className="text-muted">never</span>; } },
    { label: "", cell: (r) => <Link href={`/payments/reminders/prepare?${new URLSearchParams({ party: r.party, entity: r.entity })}`} className="rounded-md border border-line bg-field px-2.5 py-1 text-[0.82rem] font-medium text-brand hover:border-brand">Prepare reminder</Link> },
  ];
  return (
    <>
      <p className="-mt-2 mb-5 max-w-3xl text-[0.92rem] text-muted">Customers with unpaid invoices past their due date. Open one to see the reminder e-mail the app has prepared from the Debtors list: a statement of what is pending and what is falling due, ready to check, adjust and send.</p>
      <Card title="Customers to remind" aside={<span className="text-[0.85rem] text-muted">{rows.length} customers · {rupees(total)} overdue</span>}>
        <PayTable cols={cols} rows={rows} values={values} empty={all.length ? "No customer matches the filters." : "No customer has an overdue invoice."} />
      </Card>
    </>
  );
}
