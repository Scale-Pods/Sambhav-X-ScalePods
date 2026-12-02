import Link from "next/link";
import { CheckCircle2, Clock, AlertTriangle, Plug, ArrowRight } from "lucide-react";
import { Card, Badge, PageHeader } from "@/components/ui";
import { getConnectorsStatus } from "@/lib/connectors";

export const metadata = { title: "Connectors · Sambhav Stock" };

export default async function ConnectorsPage() {
  const connectors = await getConnectorsStatus();

  return (
    <>
      <PageHeader
        title="Connected Data & Connectors"
        hint="Live health of Tally, Gmail, Google Sheets, Stock Ledger, Voice AI, and Notification triggers powering the Digital Brain and Forecasting."
        actions={
          <div className="flex gap-2">
            <Link href="/forecasting" className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-card px-3.5 py-2 text-[0.88rem] font-medium hover:border-brand">
              Forecasting <ArrowRight className="h-4 w-4" />
            </Link>
            <Link href="/digital-brain" className="inline-flex items-center gap-1.5 rounded-lg bg-brand px-3.5 py-2 text-[0.88rem] font-medium text-white hover:bg-brand-dark">
              Open Digital Brain
            </Link>
          </div>
        }
      />

      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {connectors.map((c) => {
          const tone = c.status === "connected" ? "ok" : c.status === "warning" ? "warning" : "neutral";
          const Icon = c.status === "connected" ? CheckCircle2 : c.status === "warning" ? AlertTriangle : Clock;
          return (
            <Card key={c.id} className="flex flex-col justify-between p-5">
              <div>
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-2.5">
                    <span className="grid h-9 w-9 place-items-center rounded-lg bg-brand-soft text-brand">
                      <Plug className="h-4 w-4" />
                    </span>
                    <div>
                      <p className="text-[0.72rem] font-semibold uppercase tracking-wider text-muted">{c.category}</p>
                      <h2 className="font-display text-[1rem] font-bold text-ink">{c.name}</h2>
                    </div>
                  </div>
                  <Badge tone={tone}>
                    <Icon className="mr-1 h-3.5 w-3.5" />
                    {c.status === "connected" ? "Connected" : c.status === "warning" ? "Needs attention" : "Pending"}
                  </Badge>
                </div>
                <p className="mt-3 text-[0.88rem] leading-relaxed text-muted">{c.detail}</p>
              </div>
              <div className="mt-4 flex items-center justify-between border-t border-line pt-3 text-[0.8rem] text-muted">
                <span>{c.lastSync ? `Last sync: ${c.lastSync}` : "Real-time / On-demand"}</span>
                {c.href && (
                  <Link href={c.href} className="font-semibold text-brand hover:underline">
                    Open →
                  </Link>
                )}
              </div>
            </Card>
          );
        })}
      </div>
    </>
  );
}
