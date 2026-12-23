import { Suspense } from "react";
import { connection } from "next/server";
import Link from "next/link";
import { Sparkles, Plug } from "lucide-react";
import { Card, PageHeader, Skeleton } from "@/components/ui";
import { canExport, canSeeBusiness, currentStaff } from "@/lib/auth";
import { getForecastingSnapshot, type CompanyFilter } from "@/lib/forecasting";
import { ForecastingClient } from "./ForecastingClient";
import { MarketDemand } from "./MarketDemand";

export const metadata = { title: "Forecasting & 12 Parameters · Sambhav Stock" };

type SP = Promise<Record<string, string | string[] | undefined>>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

export default function ForecastingPage({ searchParams }: { searchParams: SP }) {
  return (
    <>
      <PageHeader
        title="Forecasting & 12-Parameter Brain"
        hint="Stock cover and ordering, the sales forecast against targets, customers, money owed, suppliers and delivery. Every figure comes from your records; where they cannot give one, it says so."
        actions={
          <div className="flex gap-2">
            <Link href="/connectors" className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-card px-3.5 py-2 text-[0.88rem] font-medium hover:border-brand">
              <Plug className="h-4 w-4" /> Connectors
            </Link>
            <Link href="/digital-brain" className="inline-flex items-center gap-1.5 rounded-lg bg-brand px-3.5 py-2 text-[0.88rem] font-medium text-white hover:bg-brand-dark">
              <Sparkles className="h-4 w-4" /> Ask Digital Brain
            </Link>
          </div>
        }
      />
      <Suspense fallback={<Card><Skeleton rows={10} /></Card>}>
        <Body searchParams={searchParams} />
      </Suspense>
      <Suspense fallback={null}>
        <MarketDemand />
      </Suspense>
    </>
  );
}

async function Body({ searchParams }: { searchParams: SP }) {
  await connection();
  const me = await currentStaff().catch(() => null);
  if (!canSeeBusiness(me?.role)) return <Card className="p-6 text-muted">Your login may not see these figures.</Card>;
  const sp = await searchParams;
  const tRaw = one(sp.thickness);
  const initial = await getForecastingSnapshot({
    fyQuarter: one(sp.q),
    company: one(sp.company)?.toUpperCase() as CompanyFilter | undefined,
    salesperson: one(sp.salesperson) || null,
    grade: one(sp.grade) || null,
    thicknessMm: tRaw && Number.isFinite(Number(tRaw)) ? Number(tRaw) : null,
    customer: one(sp.customer) || null,
    targetMode: one(sp.mode) === "aggressive" ? "aggressive" : "conservative",
  });
  return <ForecastingClient initial={initial} canEdit={canExport(me?.role)} />;
}
