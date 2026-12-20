import "server-only";
import { q, qTx } from "../db";
import { inDates } from "../filters";
import { match, notInReturn, type Line, type Result, type Voucher } from "./match";

export const canUploadGst = (role?: string) => role === "owner" || role === "admin" || role === "approver" || role === "accounts";

export type GstCompany = { id: string; code: string; name: string; gstin: string | null; tally: boolean; files: number };
export type GstFile = { id: string; period: string; periodTo: string; fileName: string; invoices: number; uploadedAt: string; uploadedBy: string; generatedOn: string | null };
export type GstRow = Line & Result & { section: string; period: string; igst: number; cgst: number; sgst: number; reason: string };

/** The companies that file GST here: SPF and Sai. `tally` says whether the Tally copy holds that company's books. */
export function gstCompanies() {
  return q<GstCompany>(
    `select e.id, e.code, e.name, e.gstin,
            exists (select 1 from public.tally_companies t where t.entity_id = e.id) as tally,
            (select count(*)::int from public.gst_return_files f where f.entity_id = e.id) as files
       from public.entities e where e.code in ('SPF', 'SAI') order by e.code desc`);
}

const MONTH = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
export const monthName = (iso: string) => `${MONTH[Number(iso.slice(5, 7)) - 1]} ${iso.slice(0, 4)}`;
/** The financial year (April to March) a month belongs to, and its quarter. */
const fyOf = (iso: string) => Number(iso.slice(0, 4)) - (Number(iso.slice(5, 7)) < 4 ? 1 : 0);
const quarterOf = (iso: string) => Math.floor(((Number(iso.slice(5, 7)) + 8) % 12) / 3) + 1;
const fyName = (y: number) => `FY ${y}-${String((y + 1) % 100).padStart(2, "0")}`;
const QUARTER = ["Apr–Jun", "Jul–Sep", "Oct–Dec", "Jan–Mar"];
const inSpan = (span: string, iso: string) => {
  if (span === "all") return true;
  const [kind, value] = [span.slice(0, 1), span.slice(2)];
  if (kind === "m") return iso.startsWith(value);
  if (kind === "q") return `${fyOf(iso)}-${quarterOf(iso)}` === value;
  return String(fyOf(iso)) === value;
};

/** "All months", then month, quarter and financial-year choices for the months that have been uploaded, newest month first. */
export function periodOptions(files: GstFile[]): { value: string; label: string }[] {
  const months = files.map((f) => ({ value: `m:${f.period.slice(0, 7)}`, label: monthName(f.period) }));
  const quarters = new Map(files.map((f) => [`q:${fyOf(f.period)}-${quarterOf(f.period)}`, `${QUARTER[quarterOf(f.period) - 1]}, ${fyName(fyOf(f.period))}`]));
  const years = new Map(files.map((f) => [`y:${fyOf(f.period)}`, `Whole ${fyName(fyOf(f.period))}`]));
  return [{ value: "all", label: "All months" }, ...months, ...[...quarters, ...years].map(([value, label]) => ({ value, label }))];
}

export function gstFiles(entityId: string) {
  return q<GstFile>(
    `select f.id, f.period::text, coalesce(f.period_to, f.period)::text as "periodTo", f.file_name as "fileName", f.invoice_count as invoices,
            f.uploaded_at::text as "uploadedAt", coalesce(s.full_name, '') as "uploadedBy", f.generated_on::text as "generatedOn"
       from public.gst_return_files f left join public.staff s on s.id = f.uploaded_by
      where f.entity_id = $1 and f.return_type = 'GSTR-2B' order by f.period desc`, [entityId]);
}

/** The lines of the chosen months with what Tally says about each, plus what Tally has that the return does not. */
export async function gstCheck(entityId: string, span: string, files: GstFile[], dates: { from: string | null; to: string | null } = { from: null, to: null }) {
  const { lines, vouchers } = await qTx(async (run) => ({
    // every month is matched together, so one Tally voucher is never counted for two months
    lines: await run<{ id: string; fileId: string; section: string; gstin: string; name: string; no: string; date: string | null; value: number; taxable: number; igst: number; cgst: number; sgst: number; docType: Line["docType"]; reverseCharge: boolean; itcAvailable: boolean; reason: string }>(
      `select l.id, l.file_id as "fileId", l.section, l.counterparty_gstin as gstin, l.counterparty_name as name, l.invoice_no as no, l.invoice_date::text as date,
              coalesce(l.invoice_value, 0)::float as value, coalesce(l.taxable_value, 0)::float as taxable, coalesce(l.igst, 0)::float as igst,
              coalesce(l.cgst, 0)::float as cgst, coalesce(l.sgst, 0)::float as sgst, l.doc_type as "docType", coalesce(l.reverse_charge, false) as "reverseCharge",
              coalesce(l.itc_available, true) as "itcAvailable", coalesce(l.reason, '') as reason
         from public.gst_return_lines l join public.gst_return_files f on f.id = l.file_id
        where f.entity_id = $1 and f.return_type = 'GSTR-2B' order by f.period, l.invoice_date, l.counterparty_name, l.invoice_no`, [entityId]),
    // purchases, expenses and notes; a payment only when it carries GST (an expense paid directly)
    vouchers: await run<Voucher>(
      `with g as (
         select distinct on (x.company_id, x.name) x.company_id, x.name, upper(btrim(x.gstin)) as gstin
           from public.tally_ledgers x where x.deleted_at is null and length(btrim(coalesce(x.gstin, ''))) = 15
       ), v as (
         select v.id, v.company_id, v.voucher_type as type, coalesce(v.voucher_no, '') as no, coalesce(v.reference, '') as ref, v.voucher_date::text as date,
                coalesce(v.party_ledger, '') as party, abs(coalesce(v.amount, 0))::float as amount,
                coalesce((select sum(abs((e->>'amount')::numeric)) from jsonb_array_elements(case when jsonb_typeof(v.entries) = 'array' then v.entries else '[]'::jsonb end) e
                           where e->>'ledger' ~* '(c|s|i)gst'), 0)::float as tax
           from public.tally_vouchers v join public.tally_companies c on c.id = v.company_id
          where c.entity_id = $1 and v.deleted_at is null and not coalesce(v.is_cancelled, false)
            and v.voucher_type not in ('Sales', 'Receipt', 'Contra', 'Stock Journal')
            and v.voucher_date >= (select coalesce(min(period), current_date) - interval '14 months' from public.gst_return_files where entity_id = $1)
       )
       select v.id, v.type, v.no, v.ref, v.date, v.party, g.gstin, v.amount, v.tax
         from v left join g on g.company_id = v.company_id and g.name = v.party
        where v.type <> 'Payment' or v.tax > 0`, [entityId]),
  }));
  const all: Line[] = lines.map((l) => ({ ...l, tax: l.igst + l.cgst + l.sgst }));
  const results = match(all, vouchers);
  const month = new Map(files.map((f) => [f.id, f.period]));
  const rows: GstRow[] = lines
    .map((l) => ({ ...l, tax: l.igst + l.cgst + l.sgst, period: month.get(l.fileId) ?? "", ...results.get(l.id)! }))
    .filter((r) => r.period && inSpan(span, r.period) && inDates(r.date, dates)); // the date filter goes by invoice date
  // only months that have been uploaded are compared, otherwise every other month's purchases would read as missing
  const extra = notInReturn(vouchers, results, files.filter((f) => inSpan(span, f.period)).map((f) => ({ from: f.period, to: f.periodTo })))
    .filter((v) => inDates(v.date, dates));
  return { rows, extra };
}

export const STATUS_LABEL = { matched: "Matched", different: "Different", check: "Please check", missing: "Not in Tally" } as const;
