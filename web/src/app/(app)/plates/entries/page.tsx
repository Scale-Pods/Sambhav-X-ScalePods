import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";
import { Badge, Card, PageHeader, Skeleton, td, Th } from "@/components/ui";
import { RemoveButton } from "@/components/RemoveButton";
import { canDecide, canUploadDocs, currentStaff } from "@/lib/auth";
import { date, kg } from "@/lib/format";
import { entryDetails, stockEntries } from "@/lib/stockEntry";

export const metadata = { title: "Stock added by hand · Sambhav Stock" };
type SP = Promise<Record<string, string | undefined>>;
const at = (v: string) => new Date(v).toLocaleString("en-GB", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Kolkata" });

export default function EntriesPage({ searchParams }: { searchParams: SP }) {
  return (
    <>
      <PageHeader title="Stock added by hand" hint="Every plate bought or sold that someone typed in, newest first, with who did it and when. A removed entry stays here, crossed out." />
      <Suspense fallback={<Card><Skeleton rows={8} /></Card>}><Body searchParams={searchParams} /></Suspense>
    </>
  );
}

async function Body({ searchParams }: { searchParams: SP }) {
  await connection();
  const sp = await searchParams;
  const page = Math.max(1, Math.trunc(Number(sp.page)) || 1);
  const [me, { rows, total, pages }] = await Promise.all([currentStaff(), stockEntries(page)]);
  const adder = canUploadDocs(me?.role);
  if (total === 0) return <Card><p className="px-5 py-10 text-center text-muted">Nothing has been added by hand yet. {adder && <Link href="/plates/add" className="font-semibold text-brand hover:underline">Add stock</Link>}</p></Card>;
  return (
    <Card>
      <table className="whole-words w-full">
        <thead className="border-b border-line bg-surface/60"><tr><Th>Added by</Th><Th>What</Th><Th>Plate</Th><Th right>Pcs</Th><Th right>Kg</Th><Th>Details</Th><Th>{""}</Th></tr></thead>
        <tbody className="divide-y divide-line">
          {rows.map((r) => {
            const gone = r.removed_at != null, cross = gone ? " text-muted line-through" : "";
            return (
              <tr key={r.id}>
                <td className={td}><span className="font-semibold">{r.by_name ?? "-"}</span><span className="block text-[0.8rem] text-muted">{at(r.created_at)}</span></td>
                <td className={td}><Badge tone={gone ? "neutral" : r.kind === "sale" ? "warning" : "ok"}>{r.kind === "sale" ? "Sold" : "Bought"}</Badge><span className="block text-[0.8rem] text-muted">{date(r.on)}</span></td>
                <td className={td + cross}><Link href={`/plates/${r.lot_no}`} className="font-semibold text-brand hover:underline">{r.ident}</Link><span className="block text-[0.8rem] text-muted">{r.grade} · {r.size} mm · {r.book}</span></td>
                <td className={td + " num text-right" + cross}>{r.pcs}</td>
                <td className={td + " num text-right font-semibold" + cross}>{kg(r.kg)}</td>
                <td className={td + " text-[0.86rem]"}>{entryDetails(r.note) || "-"}{gone && <span className="block font-medium text-bad">Removed by {r.removed_by ?? "-"}, {at(r.removed_at!)}</span>}</td>
                <td className={td + " text-right"}>{!gone && adder && (canDecide(me?.role) || (r.mine && r.fresh)) &&
                  <RemoveButton kind="stock_entry" id={r.id} done="Entry removed" question={r.kind === "sale" ? `Remove this sale? ${r.pcs} pcs of ${r.ident} go back into stock.` : `Remove this purchase? ${r.ident} leaves the stock.`} />}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {pages > 1 && (
        <div className="flex items-center justify-between border-t border-line px-5 py-3 text-sm text-muted">
          <span>{total} entries · page {page} of {pages}</span>
          <span className="flex gap-2">{page > 1 && <Link href={`/plates/entries?page=${page - 1}`} className="rounded-md border border-line px-3 py-1.5 font-medium hover:bg-surface">Previous</Link>}{page < pages && <Link href={`/plates/entries?page=${page + 1}`} className="rounded-md border border-line px-3 py-1.5 font-medium hover:bg-surface">Next</Link>}</span>
        </div>
      )}
    </Card>
  );
}
