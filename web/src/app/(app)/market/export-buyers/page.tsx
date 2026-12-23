import { Suspense } from "react";
import { connection } from "next/server";
import { canExport, currentStaff } from "@/lib/auth";
import { Card, PageHeader, Skeleton, Th, td } from "@/components/ui";
import { ParamSearch } from "@/components/FilterBar";
import { SectionTabs } from "@/components/SectionTabs";
import { rupeesShort } from "@/lib/money";
import { exportBuyers } from "@/lib/market/data";
import { Locked } from "../parts";
import { MARKET_TABS } from "../tabs";

export const metadata = { title: "Export buyers · Sambhav Stock" };

type SP = Promise<Record<string, string | undefined>>;

export default function ExportBuyersPage({ searchParams }: { searchParams: SP }) {
  return (
    <>
      <PageHeader title="Market" hint="Overseas buyers in the shared file: what they bought, how many shipments, and from whom." />
      <Suspense fallback={<Card><Skeleton rows={10} /></Card>}><Body searchParams={searchParams} /></Suspense>
    </>
  );
}

async function Body({ searchParams }: { searchParams: SP }) {
  await connection();
  const sp = await searchParams;
  const me = await currentStaff().catch(() => null);
  if (!canExport(me?.role)) return <Locked>Export buyers are open to the owner and administrators only.</Locked>;
  const find = (sp.q ?? "").trim().slice(0, 100);
  const rows = await exportBuyers(find);

  return (
    <>
      <SectionTabs tabs={MARKET_TABS} label="Market" keep={[]} />
      <div className="mb-4"><ParamSearch placeholder="Buyer, country or material" value={find} /></div>
      <Card title={`Export buyers (${rows.length})`}>
        {rows.length === 0 ? <p className="px-5 py-10 text-[0.95rem] text-muted">No buyer matches.</p> : (
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead className="border-b border-line"><tr><Th>Buyer</Th><Th>Country</Th><Th right>Value</Th><Th right>Shipments</Th><Th>Materials</Th><Th>Supplied by</Th></tr></thead>
              <tbody className="divide-y divide-line">
                {rows.map((b) => (
                  <tr key={b.code} className="align-top">
                    <td className={td + " font-semibold"}>{b.name}</td>
                    <td className={td}>{b.country ?? "-"}</td>
                    <td className={td + " num whitespace-nowrap text-right"}>{rupeesShort(b.value)}</td>
                    <td className={td + " num text-right"}>{b.shipments}</td>
                    <td className={td}>{b.materials.slice(0, 4).join(", ")}{b.materials.length > 4 && <span className="text-muted" title={b.materials.join(", ")}> +{b.materials.length - 4} more</span>}</td>
                    <td className={td}>{b.suppliers.join(", ") || "-"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </>
  );
}
