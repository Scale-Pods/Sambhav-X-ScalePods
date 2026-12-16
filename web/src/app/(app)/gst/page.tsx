import { Suspense } from "react";
import { connection } from "next/server";
import { Download, Lock } from "lucide-react";
import { canExport, canSeeBusiness, currentStaff } from "@/lib/auth";
import { Badge, Card, PageHeader, Skeleton, Stat, Th, td } from "@/components/ui";
import { ParamSearch, ParamSelect } from "@/components/FilterBar";
import { amount2, rupees } from "@/lib/money";
import { canUploadGst, gstCheck, gstCompanies, gstFiles, monthName, periodOptions, STATUS_LABEL, type GstRow } from "@/lib/gst/data";
import { UploadBox } from "./UploadBox";

type SP = Promise<Record<string, string | undefined>>;

const TONE = { matched: "ok", different: "warning", check: "info", missing: "error" } as const;
const ORDER = { missing: 0, different: 1, check: 2, matched: 3 } as const;
const day = (iso: string | null) => (iso ? `${iso.slice(8, 10)}-${iso.slice(5, 7)}-${iso.slice(0, 4)}` : "-");
const tax = (rows: { tax: number; docType: string }[]) => rows.reduce((a, r) => a + (r.docType === "credit_note" ? -r.tax : r.tax), 0);
// credit notes reduce the tax, so a group made mostly of them comes out below zero: say so instead of showing "₹-43,291"
const gst = (v: number) => (v < 0 ? `GST -${rupees(-v)} (credit notes)` : `GST ${rupees(v)}`);

export default function GstPage({ searchParams }: { searchParams: SP }) {
  return (
    <>
      <PageHeader
        title="GST check"
        hint="Upload the month's GSTR-2B from the GST portal. Each supplier invoice in it is set against the purchases and expenses in Tally."
        help="The comparison is made when you open the page, against the last Tally sync. So an invoice entered in Tally later shows as matched after the next sync, with nothing to upload again. Nothing is written to Tally or to the GST portal."
      />
      <Suspense fallback={<Card><Skeleton rows={10} /></Card>}><Body searchParams={searchParams} /></Suspense>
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
  const files = company ? await gstFiles(company.id) : [];
  const upload = canUploadGst(me?.role) ? <Card className="mb-5"><UploadBox /></Card> : null;
  const companyPick = <ParamSelect name="company" label="Company" value={company?.code ?? ""} options={companies.map((c) => ({ value: c.code, label: c.name }))} />;

  if (!company || files.length === 0) {
    return (
      <>
        {upload}
        <div className="mb-4 flex flex-wrap items-center gap-4">{companyPick}</div>
        <Card><p className="px-5 py-10 text-[0.95rem] text-muted">No GSTR-2B has been uploaded for {company?.name ?? "this company"} yet.</p></Card>
      </>
    );
  }

  const options = periodOptions(files);
  const span = options.some((o) => o.value === sp.span) ? sp.span! : options[0].value;
  const { rows, extra } = await gstCheck(company.id, span, files);
  const status = sp.status && sp.status in ORDER ? (sp.status as keyof typeof ORDER) : "all";
  const find = (sp.q ?? "").trim().toLowerCase();
  const shown = rows
    .filter((r) => (status === "all" || r.status === status) && (!find || [r.name, r.gstin, r.no, r.voucher?.party, r.voucher?.ref, r.voucher?.no].some((v) => v?.toLowerCase().includes(find))))
    .sort((a, b) => ORDER[a.status] - ORDER[b.status] || b.tax - a.tax);
  const by = (s: keyof typeof ORDER) => rows.filter((r) => r.status === s);
  const needs = [...by("different"), ...by("check")];
  const exporter = canExport(me?.role);

  return (
    <>
      {upload}
      <div className="mb-4 flex flex-wrap items-center gap-x-5 gap-y-2">
        {companyPick}
        <ParamSelect name="span" label="Period" value={span} options={options} />
        <ParamSelect name="status" label="Show" value={status} options={[{ value: "all", label: "All invoices" }, ...(Object.keys(ORDER) as (keyof typeof ORDER)[]).map((s) => ({ value: s, label: STATUS_LABEL[s] }))]} />
        <ParamSearch placeholder="Supplier, GSTIN or invoice no" value={sp.q ?? ""} />
        {exporter && (
          <a href={`/api/export/gst?company=${company.code}&span=${encodeURIComponent(span)}`} className="ml-auto inline-flex items-center gap-1.5 rounded-md border border-line px-3 py-1.5 text-[0.85rem] font-medium text-ink hover:bg-surface">
            <Download className="h-4 w-4" /> Download results
          </a>
        )}
      </div>
      {!company.tally && <Card className="mb-4"><p className="px-5 py-4 text-[0.92rem] text-warn">Tally does not hold {company.name} yet, so these invoices cannot be matched.</p></Card>}

      <div className="mb-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
        <Stat label="In GSTR-2B" value={String(rows.length)} sub={gst(tax(rows))} />
        <Stat label="Matched" value={String(by("matched").length)} sub={gst(tax(by("matched")))} />
        <Stat label="Different or to check" value={String(needs.length)} sub={gst(tax(needs))} />
        <Stat label="Not in Tally" value={String(by("missing").length)} sub={gst(tax(by("missing")))} />
        <Stat label="In Tally, not in GSTR-2B" value={String(extra.length)} sub={`GST ${rupees(extra.reduce((a, v) => a + v.tax, 0))}`} />
      </div>

      <Card title={`Supplier invoices in GSTR-2B (${shown.length})`} className="mb-5">
        {shown.length === 0 ? <p className="px-5 py-8 text-[0.95rem] text-muted">Nothing matches this choice.</p> : (
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead className="border-b border-line"><tr>
                <Th>Supplier</Th><Th>Invoice</Th><Th right>Invoice value (₹)</Th><Th right>GST (₹)</Th><Th>In Tally</Th><Th>Result</Th>
              </tr></thead>
              <tbody className="divide-y divide-line">{shown.map((r) => <Row key={r.id} r={r} />)}</tbody>
            </table>
          </div>
        )}
      </Card>

      <Card title={`In Tally, not in GSTR-2B (${extra.length})`} className="mb-5"
        help="Purchases and expenses booked with GST in the chosen months that no uploaded GSTR-2B accounts for. The supplier may not have filed yet, or may file under a later month.">
        {extra.length === 0 ? <p className="px-5 py-8 text-[0.95rem] text-muted">Every purchase with GST in these months appears in GSTR-2B.</p> : (
          <div className="max-h-[28rem] overflow-auto">
            <table className="w-full">
              <thead className="sticky top-0 border-b border-line bg-card"><tr><Th>Supplier</Th><Th>Voucher</Th><Th>Date</Th><Th right>Amount (₹)</Th><Th right>GST (₹)</Th></tr></thead>
              <tbody className="divide-y divide-line">
                {extra.map((v) => (
                  <tr key={v.id}>
                    <td className={td}>{v.party}<span className="block text-[0.78rem] text-muted">{v.gstin ?? "No GSTIN in Tally"}</span></td>
                    <td className={td}>{v.ref || v.no}<span className="block text-[0.78rem] text-muted">{v.type}</span></td>
                    <td className={td + " whitespace-nowrap"}>{day(v.date)}</td>
                    <td className={td + " num whitespace-nowrap text-right"}>{amount2(v.amount)}</td>
                    <td className={td + " num whitespace-nowrap text-right"}>{amount2(v.tax)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Card title="Uploaded months">
        <div className="overflow-x-auto">
          <table className="w-full">
            <thead className="border-b border-line"><tr><Th>Month</Th><Th right>Rows</Th><Th>Portal date</Th><Th>Uploaded</Th><Th>File</Th></tr></thead>
            <tbody className="divide-y divide-line">
              {files.map((f) => (
                <tr key={f.id}>
                  <td className={td + " font-medium"}>{monthName(f.period)}</td>
                  <td className={td + " num text-right"}>{f.invoices}</td>
                  <td className={td}>{day(f.generatedOn)}</td>
                  <td className={td}>{day(f.uploadedAt.slice(0, 10))}{f.uploadedBy ? ` by ${f.uploadedBy}` : ""}</td>
                  <td className={td}>{exporter ? <a className="text-brand hover:underline" href={`/api/gst/file/${f.id}`}>{f.fileName}</a> : f.fileName}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </>
  );
}

function Row({ r }: { r: GstRow }) {
  return (
    <tr>
      <td className={td}>{r.name}<span className="block text-[0.78rem] text-muted">{r.gstin}</span></td>
      <td className={td + " min-w-[8.5rem]"}>
        {r.no}
        <span className="block text-[0.78rem] text-muted">
          {day(r.date)}{r.docType !== "invoice" ? `, ${r.docType === "credit_note" ? "credit note" : "debit note"}` : ""}{r.reverseCharge ? ", reverse charge" : ""}
        </span>
      </td>
      <td className={td + " num whitespace-nowrap text-right"}>{amount2(r.value)}</td>
      <td className={td + " num whitespace-nowrap text-right"}>{amount2(r.tax)}{!r.itcAvailable && <span className="block text-[0.78rem] text-bad">Credit not available</span>}</td>
      <td className={td}>
        {r.voucher ? <>{r.voucher.ref || r.voucher.no}<span className="block text-[0.78rem] text-muted">{r.voucher.type}, {day(r.voucher.date)}, ₹{amount2(r.voucher.amount)}</span></> : <span className="text-muted">-</span>}
      </td>
      <td className={td}>
        <Badge tone={TONE[r.status]}>{STATUS_LABEL[r.status]}</Badge>
        {r.note && <span className="mt-1 block text-[0.78rem] text-muted">{r.note}</span>}
      </td>
    </tr>
  );
}
