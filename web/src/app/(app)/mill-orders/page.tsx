import { Suspense } from "react";
import { connection } from "next/server";
import { q } from "@/lib/db";
import { canDecide, canExport, canUploadDocs, currentStaff } from "@/lib/auth";
import { RemoveButton } from "@/components/RemoveButton";
import { ArchiveOne } from "@/components/archive/Buttons";
import { MoreMenu } from "@/components/archive/MoreMenu";
import { Selection, Tick } from "@/components/archive/Selection";
import { UploadInvoice, type InvoiceOrder } from "./UploadInvoice";
import { date, kg } from "@/lib/format";
import { isoDay } from "@/lib/money";
import { Badge, Card, PageHeader, Skeleton, Stat, td, th, Th } from "@/components/ui";
import { UploadPo } from "./UploadPo";
import { AddSize, MarkReceived, PendingInput, ReceivedInput, SoInput } from "./Edit";
import { FilterShell } from "@/components/FilterBar";
import { SectionTabs } from "@/components/SectionTabs";
import { inDates, parseFilter, rangeLabel } from "@/lib/filters";
import { MILL_TABS } from "./tabs";

type Line = {
  id: string; po_no: string; so_no: string | null; grade_raw: string | null; po_date_text: string | null; so_date_text: string | null; size_mm: string; ordered_kg: string | null; received_kg: string | null; pending_kg: string | null;
  upload_id: string | null; width_mm: string | null; length_mm: string | null; rate_per_t: string | null; entity_code: string | null; mill_name: string | null; po_date: string | null; file_name: string | null;
};
type Invoice = { id: string; po_no: string; invoice_no: string; invoice_date: string | null; vehicle_no: string | null; total_kg: string; file_name: string | null; source: string };
type Weight = { id: string; weigh_date: string | null; vehicle_no: string | null; weight_kg: string | null; photo_url: string | null };

const poItem = (h: Line) => ({ ref: h.po_no, label: `PO ${h.po_no}`, detail: [h.grade_raw, h.so_no ? `SO ${h.so_no}` : null, h.po_date ? date(h.po_date) : h.po_date_text].filter(Boolean).join(" · ") });
const COMPANY: Record<string, string> = { SPF: "Sambhav Pipes & Fittings", SAI: "Sai Steel & Engineering" };
const rupee = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 2 });

type SP = Promise<Record<string, string | undefined>>;

export default function MillOrdersPage({ searchParams }: { searchParams: SP }) {
  return (
    <>
      <PageHeader title="Mill orders and vehicle weights" hint="Upload a purchase order or add one by hand, then upload the mill's invoices or mark what has been received. Mill orders track what was ordered from the mill against what has arrived. These are records, not stock: they do not change any plate balance." />
      <Suspense fallback={null}><SectionTabs tabs={MILL_TABS} label="Mill orders" /></Suspense>
      <Suspense fallback={<Card><Skeleton rows={10} /></Card>}>
        <Body searchParams={searchParams} />
      </Suspense>
    </>
  );
}

async function Body({ searchParams }: { searchParams: SP }) {
  await connection();
  const f = parseFilter(await searchParams, "all");
  const [me, allLines, allWeights, invoices] = await Promise.all([
    currentStaff(),
    // uploaded orders first, newest on top, then the sheet's lines in the order they were typed
    q<Line>(`select l.id, l.po_no, l.so_no, l.grade_raw, l.po_date_text, l.so_date_text, l.size_mm, l.ordered_kg, l.received_kg, l.pending_kg,
                    l.upload_id, l.width_mm, l.length_mm, l.rate_per_t, u.entity_code, u.mill_name, u.po_date::text as po_date, u.file_name
               from public.v_mill_po_lines l left join public.mill_po_uploads u on u.id = l.upload_id
              order by (l.upload_id is null), u.uploaded_at desc, l.source_row`),
    q<Weight>(`select id, weigh_date, vehicle_no, weight_kg, photo_url from public.vehicle_weight_log order by weigh_date, source_row`),
    q<Invoice>(`select id, po_no, invoice_no, invoice_date::text as invoice_date, vehicle_no, total_kg, file_name, source from public.mill_invoices order by invoice_date nulls last, uploaded_at`),
  ]);
  const edit = canUploadDocs(me?.role), remove = canDecide(me?.role), download = canExport(me?.role);
  const dated = Boolean(f.from || f.to);
  // uploaded orders carry a full date; the sheet's carry only day and month, so a date range cannot place them
  const lines = allLines.filter((l) => inDates(l.po_date, f));
  const weights = allWeights.filter((w) => inDates(w.weigh_date == null ? null : isoDay(w.weigh_date), f));
  const undated = new Set(allLines.filter((l) => !l.upload_id).map((l) => l.po_no)).size;

  const pos = new Map<string, Line[]>();
  for (const l of lines) pos.set(l.upload_id ?? l.po_no, [...(pos.get(l.upload_id ?? l.po_no) ?? []), l]);
  const ordered = lines.reduce((a, l) => a + Number(l.ordered_kg ?? 0), 0);
  const received = lines.reduce((a, l) => a + Number(l.received_kg ?? 0), 0);
  const open = lines.filter((l) => Number(l.pending_kg ?? 0) > 0).reduce((a, l) => a + Number(l.pending_kg), 0);

  const sizeOf = (l: Line) => (l.width_mm && l.length_mm ? `${Number(l.size_mm)} × ${Number(l.width_mm)} × ${Number(l.length_mm)} mm` : `${Number(l.size_mm)} mm`);
  // every order, whatever the date filter shows, so an invoice can be entered against any of them
  const orders = new Map<string, InvoiceOrder>();
  for (const l of allLines) {
    const o = orders.get(l.po_no) ?? { po: l.po_no, lines: [] };
    o.lines.push({ id: l.id, size: sizeOf(l), grade: l.grade_raw ?? "", t: Number(l.size_mm), w: Number(l.width_mm ?? 0), l: Number(l.length_mm ?? 0), ordered: Number(l.ordered_kg ?? 0), pending: Number(l.pending_kg ?? 0) });
    orders.set(l.po_no, o);
  }

  return (
    <FilterShell grades={[]} hide={["book", "grade", "thickness", "unit"]}>
    <div className="space-y-6">
      {edit && (
        <Card>
          <UploadPo />
          {orders.size > 0 && <div className="border-t border-line"><UploadInvoice orders={[...orders.values()]} /></div>}
        </Card>
      )}
      {dated && undated > 0 && (
        <p className="rounded-md bg-warn-soft px-4 py-2.5 text-[0.88rem] text-warn">
          Showing {rangeLabel(f)} by PO date. {undated} orders from the sheet have no year, so they are left out. Choose All time to see them.
        </p>
      )}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Stat label="Purchase orders" value={String(pos.size)} sub={`${lines.length} size lines`} />
        <Stat label="Ordered" value={kg(ordered)} unit="kg" />
        <Stat label="Received" value={kg(received)} unit="kg" />
        <Stat label="Still to arrive" value={kg(open)} unit="kg" sub="lines not yet fully received" tone="accent" />
      </div>

      <Card title="Mill purchase orders" aside={remove && <MoreMenu items={[["/mill-orders/archived", "Archived mill orders"]]} />}>
        <Selection kind="mill_po" page={remove ? [...pos.values()].map((ls) => poItem(ls[0])) : []} total={pos.size} noun="mill orders">
        <p className="border-b border-line px-5 py-3 text-[0.88rem] text-muted">
          When the mill&apos;s dispatch mail arrives, matching sizes are marked received by themselves. You can also upload the mill&apos;s invoice, type the received or pending kilograms, or press Mark received. Orders from the WB1 sheet show day and month only, with no company or mill.
        </p>
        {pos.size === 0 && <p className="px-5 py-8 text-[0.95rem] text-muted">No purchase order is dated in this period.</p>}
        <div className="divide-y divide-line">
          {[...pos.entries()].map(([key, ls]) => {
            const h = ls[0], up = h.upload_id;
            const grades = new Set(ls.map((l) => l.grade_raw ?? "-"));
            return (
              <div key={key} className="px-5 py-4">
                <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                  {up ? (
                    <>
                      <p className="font-display font-bold">
                        {remove && <Tick item={poItem(h)} />}PO {h.po_no} <span className="font-sans text-sm font-normal text-muted">· {grades.size === 1 ? h.grade_raw ?? "-" : `${grades.size} grades`} · PO dated {date(h.po_date)} · {COMPANY[h.entity_code ?? ""] ?? h.entity_code}{h.mill_name ? ` to ${h.mill_name}` : ""}</span>
                      </p>
                      <span className="text-sm text-muted">SO {edit ? <SoInput uploadId={up} so={h.so_no ?? ""} /> : h.so_no ?? "-"}</span>
                    </>
                  ) : (
                    <p className="font-display font-bold">
                      {remove && <Tick item={poItem(h)} />}PO {h.po_no} <span className="font-sans text-sm font-normal text-muted">· SO {h.so_no ?? "-"} · {h.grade_raw ?? "-"} · PO dated {h.po_date_text ?? "-"} · SO dated {h.so_date_text ?? "-"}</span>
                    </p>
                  )}
                  <span className="ml-auto flex items-baseline gap-3 text-[0.84rem]">
                    {up && (h.file_name ? (download ? <a className="font-medium text-brand hover:underline" href={`/api/mill-orders/file/${up}`}>{h.file_name}</a> : <span className="text-muted">{h.file_name}</span>) : <span className="text-muted">Added by hand</span>)}
                    {remove && <ArchiveOne kind="mill_po" item={poItem(h)} label="Archive" />}
                    {remove && <RemoveButton kind="mill_po" id={h.po_no} label="Remove order" question={`Remove PO ${h.po_no} with its sizes${up && h.file_name ? ", its file" : ""} and any invoices entered against it?`} />}
                  </span>
                </div>
                <div className="mt-2">
                  <table className="w-full">
                    <thead className="border-b border-line">
                      <tr><Th>Size</Th><Th right>Ordered (kg)</Th><Th right>Received (kg)</Th><Th right>Pending (kg)</Th><th className={th}></th>{(edit || remove) && <th className={th}></th>}</tr>
                    </thead>
                    <tbody className="divide-y divide-line">
                      {ls.map((l) => {
                        const p = Number(l.pending_kg ?? 0);
                        const size = sizeOf(l);
                        return (
                          <tr key={l.id}>
                            <td className={td}>
                              {size}
                              {up && (grades.size > 1 || l.rate_per_t) && <span className="block text-[0.78rem] text-muted">{[grades.size > 1 ? l.grade_raw : null, l.rate_per_t ? `₹${rupee.format(Number(l.rate_per_t))} per MT` : null].filter(Boolean).join(" · ")}</span>}
                            </td>
                            <td className={td + " num text-right"}>{kg(l.ordered_kg)}</td>
                            <td className={td + " num text-right"}>
                              {edit ? <ReceivedInput key={l.received_kg ?? ""} lineId={l.id} kg={l.received_kg == null ? "" : String(Number(l.received_kg))} label={`Received kg for ${size}`} /> : l.received_kg == null ? "-" : kg(l.received_kg)}
                            </td>
                            <td className={td + " num text-right font-medium"}>
                              {edit ? <PendingInput key={l.pending_kg ?? ""} lineId={l.id} ordered={Number(l.ordered_kg ?? 0)} pending={p} label={`Pending kg for ${size}`} /> : kg(Math.abs(p))}
                            </td>
                            <td className={td}>{p < 0 ? <Badge tone="warning" info="More has been received than was ordered.">Over by</Badge> : p > 0 ? <Badge tone="info" info="Ordered, not fully received yet.">To arrive</Badge> : <Badge tone="ok" info="Everything ordered for this size has been received.">Complete</Badge>}</td>
                            {(edit || remove) && (
                              <td className={td + " whitespace-nowrap text-right"}>
                                <span className="inline-flex items-center justify-end gap-2">
                                  {edit && p > 0 && <MarkReceived lineId={l.id} ordered={Number(l.ordered_kg ?? 0)} before={l.received_kg == null ? null : Number(l.received_kg)} size={size} />}
                                  {remove && <RemoveButton kind="mill_line" id={l.id} icon label={`Remove ${size}`} question={`Remove ${size} from PO ${h.po_no}?${ls.length === 1 ? " It is the only size, so the order goes too." : ""}`} />}
                                </span>
                              </td>
                            )}
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                  {edit && <AddSize poNo={h.po_no} />}
                  {invoices.filter((i) => i.po_no === h.po_no).map((i) => (
                    <div key={i.id} className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-md bg-surface px-3 py-2 text-[0.86rem]">
                      <span className="font-semibold">Invoice {i.invoice_no}</span>
                      {i.source === "mail" && <Badge tone="info" info="Marked received by itself when the mill's dispatch mail arrived.">from mill mail</Badge>}
                      <span className="text-muted">{[i.invoice_date ? date(i.invoice_date) : null, i.vehicle_no, `${kg(i.total_kg)} kg`].filter(Boolean).join(" · ")}</span>
                      <span className="ml-auto flex items-center gap-3">
                        {i.file_name && (download ? <a className="font-medium text-brand hover:underline" href={`/api/mill-orders/invoice/file/${i.id}`}>{i.file_name}</a> : <span className="text-muted">{i.file_name}</span>)}
                        {remove && <RemoveButton kind="mill_invoice" id={i.id} question={`Remove invoice ${i.invoice_no}? Its ${kg(i.total_kg)} kg comes off the received quantity.`} />}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
        </Selection>
      </Card>

      {allWeights.length > 0 && (
      <Card title="Vehicle weights (Corten tab, June 2025)">
        <div>
          <table className="w-full">
            <thead className="border-b border-line bg-surface/60">
              <tr><Th>Date</Th><Th>Vehicle</Th><Th right>Weight (kg)</Th><Th>Photo</Th>{remove && <th className={th}></th>}</tr>
            </thead>
            <tbody className="divide-y divide-line">
              {weights.map((w) => (
                <tr key={w.id}>
                  <td className={td}>{date(w.weigh_date)}</td>
                  <td className={td + " font-medium"}>{w.vehicle_no ?? "-"}</td>
                  <td className={td + " num text-right"}>{kg(w.weight_kg)}</td>
                  <td className={td}>{w.photo_url && /^https?:\/\//.test(w.photo_url) ? <a href={w.photo_url} target="_blank" rel="noreferrer" className="font-medium text-brand hover:underline">Open</a> : "-"}</td>
                  {remove && <td className={td + " text-right"}><RemoveButton kind="weight" id={w.id} icon label="Remove this weight" question={`Remove the weight of ${w.vehicle_no ?? "this vehicle"} on ${date(w.weigh_date)}?`} /></td>}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="border-t border-line px-5 py-3 text-sm text-muted">The sheet's own note under this log reads: "total material as on 03.07.2025 · 235 tons x 1.5 · 352000".</p>
      </Card>
      )}
    </div>
    </FilterShell>
  );
}
