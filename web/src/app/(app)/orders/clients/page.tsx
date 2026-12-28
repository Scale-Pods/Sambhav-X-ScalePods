import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";
import { X } from "lucide-react";
import { Badge, Card, Skeleton } from "@/components/ui";
import { FilterShell, ParamSelect } from "@/components/FilterBar";
import { PayExtras } from "@/components/PayBar";
import { ListFooter, day, linker } from "@/components/PayList";
import { orderHref } from "@/lib/archive/types";
import { CLIENTS_PAGE, MONTHS_SHOWN, clientMonths, clientOrders } from "@/lib/clientMonths";
import { periodLabel } from "@/lib/filters";
import { readOrderParams } from "@/lib/orders";

export const metadata = { title: "Orders by client · Sambhav Stock" };

type SP = Promise<Record<string, string | undefined>>;

export default function ClientsPage({ searchParams }: { searchParams: SP }) {
  return <Suspense fallback={<Card><Skeleton rows={12} /></Card>}><Body searchParams={searchParams} /></Suspense>;
}

const monthName = (m: string) => new Date(m + "-01T00:00:00Z").toLocaleDateString("en-GB", { month: "short", year: "2-digit", timeZone: "UTC" });

async function Body({ searchParams }: { searchParams: SP }) {
  await connection();
  const sp = await searchParams;
  const p = readOrderParams(sp);
  const person = (sp.person && sp.person !== "all" ? sp.person : "").slice(0, 40);
  const d = await clientMonths(p, person);
  const pages = Math.max(1, Math.ceil(d.rows.length / CLIENTS_PAGE));
  const page = Math.min(p.page, pages);
  const rows = d.rows.slice((page - 1) * CLIENTS_PAGE, page * CLIENTS_PAGE);

  const picked = sp.c ? d.rows.find((r) => r.key === sp.c) : undefined;
  const month = picked && sp.m && d.months.includes(sp.m) ? sp.m : "";
  const orders = picked ? await clientOrders(p, person, picked.key, month ? [month] : d.months) : [];
  const link = linker("/orders/clients", sp);
  const open = (c: string, m?: string) => link({ c, m }) + "#picked";
  const num = "block rounded px-1 py-0.5 font-semibold text-brand hover:bg-brand-soft";

  return (
    <FilterShell grades={[]} hide={["book", "grade", "thickness", "unit"]}
      extra={<><PayExtras entity={p.company ?? "all"} q={p.q} placeholder="Customer" />
        <ParamSelect name="person" label="Salesperson" value={person || "all"} options={[{ value: "all", label: "Everyone" }, ...d.people.map((v) => ({ value: v, label: v }))]} /></>}>
      <p className="-mt-3 mb-4 text-[0.88rem] text-muted">
        Orders each customer placed, month by month, in <span className="font-semibold text-ink">{periodLabel(p.f)}</span>. Archived orders are counted too. Click a number to see those orders.
        {d.earlier > 0 && ` Only the latest ${MONTHS_SHOWN} months are shown; choose a shorter period to see earlier ones.`}
      </p>

      {picked && (
        <div id="picked" className="mb-5 scroll-mt-24">
          <Card title={`${picked.name}: ${month ? monthName(month) : "all months shown"}`} aside={<Link href={link({ c: undefined, m: undefined })} aria-label="Close" className="rounded p-1 text-muted hover:bg-surface hover:text-ink"><X className="h-4 w-4" /></Link>}>
            <ul className="divide-y divide-line">
              {orders.map((o) => (
                <li key={o.order_key} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-2.5 text-[0.9rem] sm:px-5">
                  <Link href={orderHref(o.order_no, o.order_key)} className="font-semibold text-brand hover:underline">Order {o.order_no}</Link>
                  <span>{day(o.order_date)}</span>
                  <span className="text-muted">{o.done_lines} of {o.lines} lines sent</span>
                  <Badge tone={o.status === "Complete" ? "ok" : o.status === "Open" ? "warning" : "neutral"}>{o.status}</Badge>
                  <span className="text-muted">{[o.salesperson, (o.company ?? "").replace("SAI", "Sai")].filter(Boolean).join(" · ")}</span>
                  {o.archived && <Badge tone="neutral">Archived</Badge>}
                </li>
              ))}
              {orders.length === 0 && <li className="px-5 py-3 text-[0.9rem] text-muted">No orders.</li>}
            </ul>
          </Card>
        </div>
      )}

      <Card title={`${d.rows.length.toLocaleString("en-IN")} customers, ${d.orders.toLocaleString("en-IN")} orders`}>
        {d.rows.length === 0 ? <p className="px-5 py-10 text-center text-muted">No orders in this period.</p> : (
          <>
            <table className="hidden w-full table-fixed text-[0.88rem] xl:table">
              <thead className="border-b border-line bg-surface/60 text-[0.72rem] uppercase tracking-wider text-muted">
                <tr>
                  <th className="w-[26%] px-5 py-2.5 text-left font-semibold">Customer</th>
                  {d.months.map((m) => <th key={m} className="px-1 py-2.5 text-center font-semibold">{monthName(m)}</th>)}
                  <th className="w-20 px-3 py-2.5 text-right font-semibold">Total</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {rows.map((r) => (
                  <tr key={r.key} className="hover:bg-surface/60">
                    <td className="truncate px-5 py-2 font-medium" title={r.name}>{r.name}</td>
                    {d.months.map((m) => <td key={m} className="num px-1 py-2 text-center">{r.byMonth[m] ? <Link href={open(r.key, m)} className={num}>{r.byMonth[m]}</Link> : <span className="text-muted/60">–</span>}</td>)}
                    <td className="num px-3 py-2 text-right"><Link href={open(r.key)} className={num}>{r.total}</Link></td>
                  </tr>
                ))}
              </tbody>
              <tfoot className="border-t-2 border-line font-semibold">
                <tr>
                  <td className="px-5 py-2">All customers</td>
                  {d.months.map((m) => <td key={m} className="num px-1 py-2 text-center">{d.totals[m] ?? "–"}</td>)}
                  <td className="num px-3 py-2 text-right">{d.orders}</td>
                </tr>
              </tfoot>
            </table>
            <ul className="divide-y divide-line xl:hidden">
              {rows.map((r) => (
                <li key={r.key} className="px-4 py-3 sm:px-5">
                  <p className="flex items-baseline justify-between gap-3"><span className="min-w-0 font-medium [overflow-wrap:anywhere]">{r.name}</span><Link href={open(r.key)} className="shrink-0 font-semibold text-brand">{r.total} order{r.total === 1 ? "" : "s"}</Link></p>
                  <p className="mt-1.5 flex flex-wrap gap-1.5">
                    {d.months.filter((m) => r.byMonth[m]).map((m) => <Link key={m} href={open(r.key, m)} className="rounded-full border border-line bg-field px-2.5 py-1 text-[0.82rem]">{monthName(m)} <b>{r.byMonth[m]}</b></Link>)}
                  </p>
                </li>
              ))}
            </ul>
          </>
        )}
        <ListFooter total={d.rows.length} page={page} pages={pages} size={CLIENTS_PAGE} hrefFor={(n) => link({ page: n, c: undefined, m: undefined })} format={(v) => v.toLocaleString("en-IN")} />
      </Card>
    </FilterShell>
  );
}
