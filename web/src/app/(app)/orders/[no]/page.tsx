import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { connection } from "next/server";
import { ArrowLeft, ExternalLink } from "lucide-react";
import { Badge, Card, Skeleton } from "@/components/ui";
import { PayTable, day, type Col } from "@/components/PayList";
import { ArchiveOne, RestoreOne } from "@/components/archive/Buttons";
import { orderItem } from "@/lib/archive/items";
import { orderHref } from "@/lib/archive/types";
import { canDecide, canUploadDocs, currentStaff } from "@/lib/auth";
import { todayIST } from "@/lib/filters";
import { appOrderBy, orderDetail, orderDispatches, orderFiles, orderStatusBy } from "@/lib/orders";
import { RemoveButton } from "@/components/RemoveButton";
import { AddFile } from "../Attach";
import { StatusSelect } from "../StatusSelect";
import { DispatchForm } from "./Dispatch";
import { SentButton } from "./Manual";

type P = Promise<{ no: string }>;
type SP = Promise<Record<string, string | undefined>>;
type Line = Record<string, string | boolean | null>;
const s = (v: string | boolean | null | undefined) => (v == null || v === "" || v === false ? "" : String(v));
const FILE_NAMES = { po: "PO", invoice: "Invoice", dispatch: "Dispatch screenshot", other: "Other file" } as const;
const na = (v: string | boolean | null | undefined) => { const t = s(v); return /^(na|n\/a|no|nil|-)$/i.test(t.trim()) ? "" : t; };

export default function OrderPage({ params, searchParams }: { params: P; searchParams: SP }) {
  return <Suspense fallback={<Card><Skeleton rows={10} /></Card>}><Body params={params} searchParams={searchParams} /></Suspense>;
}

async function Body({ params, searchParams }: { params: P; searchParams: SP }) {
  await connection();
  const { no } = await params;
  if (!/^[0-9A-Za-z\-\/ ]{1,20}$/.test(no)) notFound();
  const { c } = await searchParams;
  const { order, others, lines, archivedId } = await orderDetail(decodeURIComponent(no), c);
  if (!order) {
    if (!others.length) notFound();
    return (
      <Card title={`Order number ${others[0].order_no} belongs to ${others.length} customers`}>
        <ul className="divide-y divide-line">
          {others.map((o) => <li key={o.order_key} className="px-5 py-3"><Link href={orderHref(o.order_no, o.order_key)} className="font-semibold text-brand hover:underline">{o.client ?? "(no name)"}</Link><span className="ml-2 text-[0.88rem] text-muted">{day(o.order_date)} · {o.done_lines} of {o.lines} lines sent</span></li>)}
        </ul>
      </Card>
    );
  }
  const appId = order.app_order_id;
  const [me, by, files, dispatches, statusBy] = await Promise.all([currentStaff(), appId ? appOrderBy(appId) : null, orderFiles([order.order_key]), orderDispatches(order.order_key), orderStatusBy(order.order_key)]);
  const canChange = canUploadDocs(me?.role);
  const first = lines[0] ?? {};
  const facts: [string, string][] = [
    ["Customer", s(order.client)], ["Company", (order.company ?? "").replace("SAI", "Sai")], ["Salesperson", s(order.salesperson)], ["PO no.", s(order.po_no)],
    ["Order date", day(order.order_date)], ["Promised delivery", day(order.etd)], ["Delivery to", s(order.delivery_location)],
    ["Transporter", na(order.transporters)], ["Vehicle", na(order.vehicles)], ["Transport terms", na(first.transport_terms)],
    ["Documents needed", na(first.documents)], ["People needed at loading", na(first.people_needed)], ["Weighing", na(first.weighing)],
    ["Packing and forwarding", na(first.packing)], ["Loading charges", na(first.loading)], ["Freight", na(first.freight)], ["Extra charges", na(first.extra_charges)],
    ["Tests", na(first.tests)], ["Lab", na(first.lab)], ["Inspection", na(first.inspection)], ["Third-party testing", na(first.third_party_testing)], ["Sample cutting", na(first.sample_cutting)],
  ];
  const cols: Col<Line>[] = [
    { label: "Sr", cell: (r) => s(r.sr_no) },
    { label: "Grade", cell: (r) => <span className="font-semibold">{s(r.grade)}</span>, nowrap: false },
    { label: "Size", cell: (r) => s(r.size), nowrap: false },
    { label: "Qty", right: true, cell: (r) => `${s(r.qty)} ${s(r.unit)}`.trim() },
    { label: "Rate", right: true, cell: (r) => s(r.rate) },
    { label: "From", cell: (r) => s(r.material) },
    { label: "Plot", cell: (r) => s(r.plot) },
    { label: "Done", cell: (r) => (
      <span className="inline-flex flex-wrap items-center gap-2">
        {r.done ? <Badge tone="ok" info="This line has gone out.">Sent</Badge> : <Badge tone="warning" info="This line has not been sent yet.">To send</Badge>}
        {appId && canChange && <SentButton lineId={s(r.app_line_id)} sent={r.done === true} label={`Item ${s(r.sr_no)}`} />}
      </span>
    ) },
    { label: "Note", info: "The special instructions typed on the order line.", cell: (r) => s(r.instructions), nowrap: false },
  ];
  const notes = lines.map((l) => s(l.ongoing_message) || s(l.completed_note)).filter(Boolean);

  return (
    <div className="space-y-6">
      <div>
        <Link href="/orders/list" className="mb-2 inline-flex items-center gap-1 text-[0.85rem] font-medium text-muted hover:text-ink"><ArrowLeft className="h-3.5 w-3.5" /> All orders</Link>
        <div className="flex flex-wrap items-center gap-3">
          <h2 className="font-display text-[1.7rem] font-extrabold tracking-[-0.02em]">Order {order.order_no}</h2>
          {canChange ? <StatusSelect orderKey={order.order_key} orderNo={order.order_no} status={order.status} byHand={order.status_by_hand} />
            : <Badge tone={order.status === "Complete" ? "ok" : order.status === "Open" ? "warning" : "neutral"}>{order.status}</Badge>}
          <span className="text-[0.9rem] text-muted">{order.done_lines} of {order.lines} lines sent</span>
          {statusBy && <span className="text-[0.82rem] text-muted">Status set by hand{statusBy.full_name ? ` by ${statusBy.full_name}` : ""} on {statusBy.at}</span>}
          {appId && <Badge info="Typed into the app, not through the Google order form.">{`Added in the app${by?.full_name ? " by " + by.full_name : ""}${by ? " on " + by.created_at : ""}`}</Badge>}
          {order.po_url && /^(https?:\/\/|\/api\/orders\/file\/)/i.test(order.po_url) && (
            <a href={order.po_url} target="_blank" rel="noreferrer" className="flex items-center gap-1.5 rounded-md border border-line bg-field px-3 py-1.5 text-[0.85rem] font-medium text-muted hover:text-ink"><ExternalLink className="h-4 w-4" /> Open the customer PO</a>
          )}
          {archivedId && <Badge tone="warning" info="Left out of the order lists and counts. Restore puts it back.">Archived</Badge>}
          {canDecide(me?.role) && <span className="ml-auto">{archivedId ? <RestoreOne id={archivedId} what={`order ${order.order_no}`} /> : <ArchiveOne kind="order" item={orderItem(order)} label="Archive order" />}</span>}
        </div>
        {others.length > 0 && (
          <p className="mt-2 text-[0.85rem] text-muted">The same number was also given to {others.map((o, i) => <span key={o.order_key}>{i > 0 && ", "}<Link href={orderHref(o.order_no, o.order_key)} className="font-medium text-brand hover:underline">{o.client ?? "(no name)"}</Link></span>)}.</p>
        )}
      </div>

      <Card title="Order details">
        <dl className="grid gap-x-8 gap-y-3 px-5 py-4 sm:grid-cols-2 xl:grid-cols-3">
          {facts.filter(([, v]) => v).map(([k, v]) => (
            <div key={k}><dt className="text-[0.72rem] font-semibold uppercase tracking-wider text-muted">{k}</dt><dd className="mt-0.5 text-[0.93rem]">{v}</dd></div>
          ))}
        </dl>
      </Card>

      <Card title={`Lines (${lines.length})`}>
        <PayTable cols={cols} rows={lines} />
      </Card>

      <div id="dispatch" className="scroll-mt-24">
        <Card title="Dispatch">
          <ul className="divide-y divide-line">
            {dispatches.map((d) => (
              <li key={d.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-5 py-2.5 text-[0.9rem]">
                <span className="font-semibold">{day(d.dispatch_date)}</span>
                <span className="min-w-0 [overflow-wrap:anywhere]">{[d.vehicle_no, d.transporter, d.lr_no && `LR ${d.lr_no}`, d.note].filter(Boolean).join(" · ")}</span>
                {files.filter((f) => f.dispatch_id === d.id).map((f) => <a key={f.id} href={`/api/orders/attachment/${f.id}`} target="_blank" rel="noreferrer" title={f.file_name} className="font-medium text-brand hover:underline">Screenshot</a>)}
                {d.by && <span className="text-[0.82rem] text-muted">{d.by}</span>}
                {canDecide(me?.role) && <span className="ml-auto"><RemoveButton kind="order_dispatch" id={d.id} icon label={`Remove the dispatch of ${day(d.dispatch_date)}`} done="Dispatch details removed" question={`Remove the dispatch details of ${day(d.dispatch_date)}, with its screenshot?`} /></span>}
              </li>
            ))}
            {dispatches.length === 0 && <li className="px-5 py-3 text-[0.9rem] text-muted">No dispatch details yet.</li>}
          </ul>
          {canChange && <DispatchForm orderKey={order.order_key} orderNo={order.order_no} today={todayIST()} />}
        </Card>
      </div>

      <Card title="Files">
        <ul className="divide-y divide-line">
          {files.map((f) => (
            <li key={f.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-5 py-2.5 text-[0.9rem]">
              <Badge tone="info">{FILE_NAMES[f.kind]}</Badge>
              <a href={`/api/orders/attachment/${f.id}`} target="_blank" rel="noreferrer" className="min-w-0 font-medium text-brand hover:underline [overflow-wrap:anywhere]">{f.file_name}</a>
              <span className="text-[0.82rem] text-muted">{[f.by, f.at].filter(Boolean).join(" · ")}</span>
              {canDecide(me?.role) && <span className="ml-auto"><RemoveButton kind="order_file" id={f.id} icon label={`Remove ${f.file_name}`} done={`Removed ${f.file_name}`} question={`Remove ${f.file_name} from this order?`} /></span>}
            </li>
          ))}
          {files.length === 0 && <li className="px-5 py-3 text-[0.9rem] text-muted">Nothing attached yet{order.po_url ? " (the PO from the order form opens with the button at the top)" : ""}.</li>}
        </ul>
        {canChange && <div className="border-t border-line px-5 py-3"><AddFile orderKey={order.order_key} orderNo={order.order_no} /></div>}
      </Card>

      {notes.length > 0 && (
        <Card title="Notes from the sheet">
          <ul className="divide-y divide-line">{[...new Set(notes)].map((n, i) => <li key={i} className="px-5 py-3 text-[0.9rem]">{n}</li>)}</ul>
        </Card>
      )}
    </div>
  );
}
