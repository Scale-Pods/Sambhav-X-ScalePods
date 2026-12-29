import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";
import { Plus } from "lucide-react";
import { canDecide, canUploadDocs, currentStaff } from "@/lib/auth";
import { ArchiveOne } from "@/components/archive/Buttons";
import { Selection } from "@/components/archive/Selection";
import { orderItem } from "@/lib/archive/items";
import { orderHref } from "@/lib/archive/types";
import { Badge, Card, Skeleton } from "@/components/ui";
import { FilterShell, ParamSelect } from "@/components/FilterBar";
import { PayExtras } from "@/components/PayBar";
import { ListFooter, PayTable, day, linker, type Col } from "@/components/PayList";
import { isoDay } from "@/lib/money";
import { orderFiles, ordersList, readOrderParams, type OrderRow } from "@/lib/orders";
import { AddFile } from "../Attach";
import { StatusSelect } from "../StatusSelect";
import { PAGE_SIZE } from "@/lib/payments";
import { todayIST } from "@/lib/filters";

type SP = Promise<Record<string, string | undefined>>;
const FILE_NAMES = { po: "PO", invoice: "Invoice", dispatch: "Dispatch", other: "File" } as const;

export default function OrdersListPage({ searchParams }: { searchParams: SP }) {
  return <Suspense fallback={<Card><Skeleton rows={12} /></Card>}><Body searchParams={searchParams} /></Suspense>;
}

async function Body({ searchParams }: { searchParams: SP }) {
  await connection();
  const sp = await searchParams;
  const p = readOrderParams(sp);
  const [d, me] = await Promise.all([ordersList(p), currentStaff()]);
  const today = todayIST();
  const archive = canDecide(me?.role), add = canUploadDocs(me?.role);
  const files = await orderFiles(d.rows.map((r) => r.order_key));
  const link = linker("/orders/list", sp);
  const cols: Col<OrderRow>[] = [
    { key: "order_no", label: "Order", nowrap: true, cell: (r) => <span className="inline-flex items-center gap-1.5 whitespace-nowrap"><Link href={orderHref(r.order_no, r.order_key)} className="font-semibold text-brand hover:underline">{r.order_no}</Link>{r.app_order_id && <Badge info="Typed into the app, not through the Google order form.">App</Badge>}</span> },
    { key: "order_date", kind: "date", label: "Date", under: "Order", cell: (r) => day(r.order_date) },
    { key: "client", label: "Customer", cell: (r) => <>{r.client}<span className="block text-[0.76rem] text-muted">{(r.company ?? "").replace("SAI", "Sai")}</span></>, nowrap: false },
    { key: "salesperson", label: "Salesperson", under: "Customer", tag: "Sales", cell: (r) => r.salesperson },
    { key: "po_no", label: "PO no.", info: "The customer's PO number, with the files of the order. To attach one, choose what it is and press Add.", cell: (r) => {
      const mine = files.filter((f) => f.order_key === r.order_key);
      const link = "font-medium text-brand hover:underline";
      return (
        <span className="block space-y-1">
          <span className="block">{r.po_no}</span>
          <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
            {r.po_url && /^(https?:\/\/|\/api\/orders\/file\/)/i.test(r.po_url) && <a href={r.po_url} target="_blank" rel="noreferrer" className={link}>PO</a>}
            {mine.map((f) => <a key={f.id} href={`/api/orders/attachment/${f.id}`} target="_blank" rel="noreferrer" title={f.file_name} className={link}>{FILE_NAMES[f.kind]}</a>)}
            {add && <AddFile orderKey={r.order_key} orderNo={r.order_no} compact />}
          </span>
        </span>
      );
    } },
    { key: "status", label: "Status", nowrap: true, info: "Follows the sent ticks until you choose a status here; choose Auto to follow them again. Closed means nothing more will be sent.", cell: (r) => (
      <>
        {add ? <StatusSelect orderKey={r.order_key} orderNo={r.order_no} status={r.status} byHand={r.status_by_hand} />
          : <Badge tone={r.status === "Complete" ? "ok" : r.status === "Open" ? "warning" : "neutral"}>{r.status}</Badge>}
        <span className="block text-[0.76rem] text-muted">{r.done_lines} of {r.lines} sent</span>
        {r.status_by_hand && <span className="block text-[0.76rem] text-muted">set by hand</span>}
      </>
    ) },
    { key: "etd", kind: "date", label: "Due", under: "Status", tag: "Due", info: "The promised delivery date (ETD). Red means the order is still open and that date has passed.", cell: (r) => { const late = r.status === "Open" && r.etd && isoDay(r.etd) < today; return <span className={late ? "font-semibold text-bad" : ""}>{day(r.etd)}</span>; } },
    { key: "material", label: "Material", cell: (r) => r.material },
    { key: "grades", label: "Grades", under: "Material", cell: (r) => r.grades, nowrap: false },
    { key: "transporters", label: "Transporter", cell: (r) => <>{r.transporters}{add && <Link href={`${orderHref(r.order_no, r.order_key)}#dispatch`} className="block whitespace-nowrap text-[0.8rem] font-medium text-brand hover:underline">+ Dispatch</Link>}</> },
    ...(archive ? [{ label: "Actions", cell: (r: OrderRow) => <ArchiveOne kind="order" item={orderItem(r)} /> }] : []),
  ];
  return (
    <FilterShell grades={[]} hide={["book", "grade", "thickness", "unit"]}
      extra={<><PayExtras entity={p.company ?? "all"} q={p.q} placeholder="Order, customer, PO, grade, vehicle" />
        <ParamSelect name="show" label="Show" value={p.show} options={[{ value: "all", label: "All orders" }, { value: "open", label: "Open" }, { value: "late", label: "Open and late" }, { value: "complete", label: "Complete" }, { value: "closed", label: "Closed" }]} /></>}>
      <Card title="Orders" aside={canUploadDocs(me?.role) && <Link href="/orders/new" className="inline-flex items-center gap-1.5 rounded-md bg-brand px-3 py-1.5 text-[0.85rem] font-semibold text-white hover:bg-brand-dark"><Plus className="h-4 w-4" /> Add order</Link>}>
        <Selection kind="order" page={archive ? d.rows.map(orderItem) : []} total={d.total} list="orders" noun="orders">
          <PayTable list="orders" cols={cols} rows={d.rows} pick={archive ? orderItem : undefined} wholeWords late />
        </Selection>
        <ListFooter total={d.total} sum={d.sum} sumLabel="Lines" page={d.page} pages={d.pages} size={PAGE_SIZE} hrefFor={(n) => link({ page: n })} format={(v) => v.toLocaleString("en-IN")} />
      </Card>
    </FilterShell>
  );
}
