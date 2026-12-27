import { Suspense } from "react";
import Link from "next/link";
import { connection } from "next/server";
import { q } from "@/lib/db";
import { date } from "@/lib/format";
import { canDecide, canExport, currentStaff } from "@/lib/auth";
import { RemoveButton } from "@/components/RemoveButton";
import { inDates, parseFilter } from "@/lib/filters";
import { Card, PageHeader, Skeleton, Th, td } from "@/components/ui";
import { FilterShell } from "@/components/FilterBar";
import { SectionTabs } from "@/components/SectionTabs";
import { MILL_TABS } from "../tabs";

type SP = Promise<Record<string, string | undefined>>;
type Row = { id: string; po_no: string; entity_code: string; mill_name: string | null; po_date: string | null; file_name: string | null; uploaded_on: string; uploaded_by: string; lines: number; ordered: number; received: number };

type Inv = { id: string; po_no: string; invoice_no: string; invoice_date: string | null; total_kg: number; file_name: string | null; uploaded_on: string; uploaded_by: string };

const mt = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 3 });

export default function MillOrderHistoryPage({ searchParams }: { searchParams: SP }) {
  return (
    <>
      <PageHeader title="Mill orders: upload history" hint="Every purchase order uploaded here, newest first, with the original file. The period filters by the day it was uploaded." />
      <Suspense fallback={null}><SectionTabs tabs={MILL_TABS} label="Mill orders" /></Suspense>
      <Suspense fallback={<Card><Skeleton rows={8} /></Card>}><Body searchParams={searchParams} /></Suspense>
    </>
  );
}

async function Body({ searchParams }: { searchParams: SP }) {
  await connection();
  const f = parseFilter(await searchParams, "all");
  const [me, all, invoices] = await Promise.all([
    currentStaff(),
    q<Row>(`select u.id, u.po_no, u.entity_code, u.mill_name, u.po_date::text as po_date, u.file_name,
                   (u.uploaded_at at time zone 'Asia/Kolkata')::date::text as uploaded_on, coalesce(s.full_name, '') as uploaded_by,
                   count(l.id)::int as lines, coalesce(sum(l.ordered_kg), 0)::float as ordered, coalesce(sum(l.received_kg), 0)::float as received
              from public.mill_po_uploads u
              left join public.mill_po_lines l on l.upload_id = u.id
              left join public.staff s on s.id = u.uploaded_by
             group by u.id, s.full_name order by u.uploaded_at desc`),
    q<Inv>(`select i.id, i.po_no, i.invoice_no, i.invoice_date::text as invoice_date, i.total_kg::float as total_kg, i.file_name,
                   (i.uploaded_at at time zone 'Asia/Kolkata')::date::text as uploaded_on, coalesce(s.full_name, '') as uploaded_by
              from public.mill_invoices i left join public.staff s on s.id = i.uploaded_by order by i.uploaded_at desc`),
  ]);
  const rows = all.filter((r) => inDates(r.uploaded_on, f));
  const download = canExport(me?.role), removable = canDecide(me?.role);
  const bills = invoices.filter((r) => inDates(r.uploaded_on, f));

  return (
    <FilterShell grades={[]} hide={["book", "grade", "thickness", "unit"]}>
      <Card title={`Uploaded purchase orders (${rows.length})`}>
        {rows.length === 0 ? (
          <p className="px-5 py-10 text-[0.95rem] text-muted">{all.length === 0 ? "Nothing has been uploaded yet." : "Nothing was uploaded in this period."} <Link href="/mill-orders" className="text-brand hover:underline">Upload a purchase order</Link></p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead className="border-b border-line"><tr><Th>Uploaded</Th><Th>PO</Th><Th>Company</Th><Th right>Ordered (MT)</Th><Th right>Received (MT)</Th><Th>File</Th>{removable && <th />}</tr></thead>
              <tbody className="divide-y divide-line">
                {rows.map((r) => (
                  <tr key={r.id}>
                    <td className={td}>{date(r.uploaded_on)}<span className="block text-[0.78rem] text-muted">{r.uploaded_by}</span></td>
                    <td className={td}>{r.po_no}<span className="block text-[0.78rem] text-muted">{r.po_date ? `dated ${date(r.po_date)}` : "no date"}{r.mill_name ? ` · ${r.mill_name}` : ""}</span></td>
                    <td className={td}>{r.entity_code === "SAI" ? "Sai" : r.entity_code}</td>
                    <td className={td + " num whitespace-nowrap text-right"}>{mt.format(r.ordered / 1000)}<span className="block text-[0.78rem] text-muted">{r.lines} size{r.lines === 1 ? "" : "s"}</span></td>
                    <td className={td + " num whitespace-nowrap text-right"}>{mt.format(r.received / 1000)}</td>
                    <td className={td}>{!r.file_name ? <span className="text-muted">Added by hand</span> : download ? <a className="text-brand hover:underline" href={`/api/mill-orders/file/${r.id}`}>{r.file_name}</a> : r.file_name}</td>
                    {removable && <td className={td + " text-right"}><RemoveButton kind="mill_po" id={r.po_no} icon label={`Remove PO ${r.po_no}`} question={`Remove PO ${r.po_no} with its sizes, its file and any invoices entered against it?`} /></td>}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="border-t border-line px-5 py-3 text-[0.84rem] text-muted">Uploading the same PO again replaces the earlier copy, and a removed order no longer appears here.</p>
      </Card>
      <Card title={`Mill invoices (${bills.length})`} className="mt-5">
        {bills.length === 0 ? (
          <p className="px-5 py-8 text-[0.95rem] text-muted">{invoices.length === 0 ? "No invoice has been entered yet." : "No invoice was entered in this period."}</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead className="border-b border-line"><tr><Th>Entered</Th><Th>Invoice</Th><Th>PO</Th><Th right>Quantity (MT)</Th><Th>File</Th>{removable && <th />}</tr></thead>
              <tbody className="divide-y divide-line">
                {bills.map((r) => (
                  <tr key={r.id}>
                    <td className={td}>{date(r.uploaded_on)}<span className="block text-[0.78rem] text-muted">{r.uploaded_by}</span></td>
                    <td className={td}>{r.invoice_no}<span className="block text-[0.78rem] text-muted">{r.invoice_date ? `dated ${date(r.invoice_date)}` : "no date"}</span></td>
                    <td className={td}>{r.po_no}</td>
                    <td className={td + " num text-right"}>{mt.format(r.total_kg / 1000)}</td>
                    <td className={td}>{!r.file_name ? <span className="text-muted">No file</span> : download ? <a className="text-brand hover:underline" href={`/api/mill-orders/invoice/file/${r.id}`}>{r.file_name}</a> : r.file_name}</td>
                    {removable && <td className={td + " text-right"}><RemoveButton kind="mill_invoice" id={r.id} icon label={`Remove invoice ${r.invoice_no}`} question={`Remove invoice ${r.invoice_no}? Its quantity comes off the received quantity.`} /></td>}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </FilterShell>
  );
}
