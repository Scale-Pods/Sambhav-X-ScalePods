import Link from "next/link";
import { canExport, currentStaff } from "@/lib/auth";
import { Card, Th, td } from "@/components/ui";
import { rupeesShort } from "@/lib/money";
import { marketDemand, type Demand } from "@/lib/market/data";

/** Demand in the market list, under the forecast. For the owner and administrators, who see the whole list. */
export async function MarketDemand() {
  const me = await currentStaff().catch(() => null);
  if (!canExport(me?.role)) return null;
  const { materials, states, prospects } = await marketDemand();
  if (materials.length === 0) return null;

  return (
    <section className="mt-8 space-y-4">
      <div>
        <h2 className="font-display text-[1.25rem] font-extrabold tracking-[-0.01em]">Market demand</h2>
        <p className="mt-1 max-w-2xl text-[0.9rem] text-muted">Who buys what, from the <Link href="/market" className="font-medium text-brand hover:underline">Market list</Link>. The list has no dates, so it shows where demand is, not how it moves, and it is not part of the figures above.</p>
      </div>
      <div className="grid gap-5 xl:grid-cols-2">
        <Table title="By material" head="Material" rows={materials} href={(n) => `/market?material=${encodeURIComponent(n)}`} help="A company that buys several materials is counted under each, with its whole buying value." />
        <Table title="Top states" head="State" rows={states} href={(n) => `/market?state=${encodeURIComponent(n)}`} />
      </div>
      <Card title="Largest tier A companies we have no record of selling to">
        <div className="overflow-x-auto">
          <table className="w-full">
            <thead className="border-b border-line"><tr><Th>Company</Th><Th>Town</Th><Th>Buys</Th><Th right>Buying value</Th></tr></thead>
            <tbody className="divide-y divide-line">
              {prospects.map((p) => (
                <tr key={p.id} className="align-top">
                  <td className={td}><Link href={`/market/${p.id}`} className="font-semibold hover:text-brand hover:underline">{p.name}</Link></td>
                  <td className={td}>{[p.city, p.state].filter(Boolean).join(", ")}</td>
                  <td className={td}>{p.groups.slice(0, 3).join(", ") || "-"}</td>
                  <td className={td + " num whitespace-nowrap text-right"}>{rupeesShort(p.value)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </section>
  );
}

function Table({ title, head, rows, href, help }: { title: string; head: string; rows: Demand[]; href: (name: string) => string; help?: string }) {
  return (
    <Card title={title} help={help}>
      <div className="max-h-[26rem] overflow-auto">
        <table className="w-full">
          <thead className="sticky top-0 border-b border-line bg-card"><tr><Th>{head}</Th><Th right>Companies</Th><Th right>Our customers</Th><Th right>Buying value</Th></tr></thead>
          <tbody className="divide-y divide-line">
            {rows.map((r) => (
              <tr key={r.name}>
                <td className={td}><Link href={href(r.name)} className="font-semibold hover:text-brand hover:underline">{r.name}</Link></td>
                <td className={td + " num text-right"}>{r.companies.toLocaleString("en-IN")}</td>
                <td className={td + " num text-right"}>{r.customers.toLocaleString("en-IN")}</td>
                <td className={td + " num whitespace-nowrap text-right"}>{rupeesShort(r.value)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}
