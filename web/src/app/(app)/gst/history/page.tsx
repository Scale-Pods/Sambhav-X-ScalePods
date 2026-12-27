import { Suspense } from "react";
import Link from "next/link";
import { connection } from "next/server";
import { Lock } from "lucide-react";
import { canDecide, canExport, canSeeBusiness, currentStaff } from "@/lib/auth";
import { RemoveButton } from "@/components/RemoveButton";
import { inDates, parseFilter } from "@/lib/filters";
import { date } from "@/lib/format";
import { gstCompanies, gstFiles, monthName } from "@/lib/gst/data";
import { Card, PageHeader, Skeleton, Th, td } from "@/components/ui";
import { FilterShell, ParamSelect } from "@/components/FilterBar";
import { SectionTabs } from "@/components/SectionTabs";
import { GST_TABS } from "../tabs";

type SP = Promise<Record<string, string | undefined>>;

export default function GstHistoryPage({ searchParams }: { searchParams: SP }) {
  return (
    <>
      <PageHeader title="GST check: upload history" hint="Every GSTR-2B uploaded here, by month, with the original file. The period filters by the day it was uploaded." />
      <Suspense fallback={null}><SectionTabs tabs={GST_TABS} label="GST check" keep={["company", "p", "from", "to"]} /></Suspense>
      <Suspense fallback={<Card><Skeleton rows={8} /></Card>}><Body searchParams={searchParams} /></Suspense>
    </>
  );
}

async function Body({ searchParams }: { searchParams: SP }) {
  await connection();
  const sp = await searchParams;
  const me = await currentStaff();
  if (!canSeeBusiness(me?.role)) {
    return <Card><p className="flex items-center gap-2 px-5 py-10 text-[0.95rem] text-muted"><Lock className="h-4 w-4" /> The GST check is open to staff logins only.</p></Card>;
  }
  const companies = await gstCompanies();
  const company = companies.find((c) => c.code === sp.company) ?? companies.find((c) => c.files > 0) ?? companies[0];
  const all = company ? await gstFiles(company.id) : [];
  const f = parseFilter(sp, "all");
  // the day it was uploaded, in India time
  const uploadedOn = (at: string) => new Date(Date.parse(at) + 5.5 * 3_600_000).toISOString().slice(0, 10);
  const files = all.filter((x) => inDates(uploadedOn(x.uploadedAt), f));
  const download = canExport(me?.role), removable = canDecide(me?.role);

  return (
    <FilterShell grades={[]} hide={["book", "grade", "thickness", "unit"]}
      extra={<ParamSelect name="company" label="Company" value={company?.code ?? ""} options={companies.map((c) => ({ value: c.code, label: c.name }))} />}>
      <Card title={`Uploaded returns (${files.length})`}>
        {files.length === 0 ? (
          <p className="px-5 py-10 text-[0.95rem] text-muted">{all.length === 0 ? `No GSTR-2B has been uploaded for ${company?.name ?? "this company"} yet.` : "Nothing was uploaded in this period."}</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead className="border-b border-line"><tr><Th>Month</Th><Th right>Rows</Th><Th>Portal date</Th><Th>Uploaded</Th><Th>File</Th>{removable && <th />}</tr></thead>
              <tbody className="divide-y divide-line">
                {files.map((x) => (
                  <tr key={x.id}>
                    <td className={td}><Link className="font-semibold text-brand hover:underline" href={`/gst?company=${company!.code}&span=m:${x.period.slice(0, 7)}`}>{monthName(x.period)}</Link></td>
                    <td className={td + " num text-right"}>{x.invoices}</td>
                    <td className={td}>{x.generatedOn ? date(x.generatedOn) : "-"}</td>
                    <td className={td}>{date(uploadedOn(x.uploadedAt))}<span className="block text-[0.78rem] text-muted">{x.uploadedBy}</span></td>
                    <td className={td}>{download ? <a className="text-brand hover:underline" href={`/api/gst/file/${x.id}`}>{x.fileName}</a> : x.fileName}</td>
                    {removable && <td className={td + " text-right"}><RemoveButton kind="gst" id={x.id} icon label={`Remove the ${monthName(x.period)} upload`} question={`Remove the GSTR-2B for ${monthName(x.period)} (${x.invoices} rows) and its file?`} /></td>}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="border-t border-line px-5 py-3 text-[0.84rem] text-muted">Open a month to see its invoices and how they match Tally. Uploading a month again replaces the earlier file.</p>
      </Card>
    </FilterShell>
  );
}
