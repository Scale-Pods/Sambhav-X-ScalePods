import { NextResponse, type NextRequest } from "next/server";
import Anthropic from "@anthropic-ai/sdk";
import { currentStaff } from "@/lib/auth";
import { getForecastingSnapshot, type CompanyFilter } from "@/lib/forecasting";

export async function POST(req: NextRequest) {
  const me = await currentStaff().catch(() => null);
  if (!me) return NextResponse.json({ error: "Not signed in" }, { status: 401 });

  const body = (await req.json().catch(() => null)) as {
    fyQuarter?: string;
    company?: string;
    mode?: string;
  } | null;

  const snap = await getForecastingSnapshot({
    fyQuarter: body?.fyQuarter,
    company: (body?.company?.toUpperCase() as CompanyFilter) ?? "BOTH",
    targetMode: body?.mode === "aggressive" ? "aggressive" : "conservative",
  });

  const redList = snap.stockCells.filter((c) => c.zone === "red").slice(0, 8);
  const excessList = snap.stockCells.filter((c) => c.zone === "excess").slice(0, 6);

  const summaryPayload = {
    quarter: snap.quarterBounds.label,
    company: snap.filter.company,
    mode: snap.filter.targetMode,
    pastSales: snap.pastSales,
    nextQuarterForecast: snap.nextQuarterForecast,
    stockSummary: snap.stockSummary,
    redStockTop: redList.map((c) => ({ grade: c.grade, mm: c.thicknessMm, coverMo: c.monthsOfCover, days: c.daysOfStock, leadDays: c.leadTimeDays, recOrderKg: c.recommendedOrderKg })),
    excessStockTop: excessList.map((c) => ({ grade: c.grade, mm: c.thicknessMm, coverMo: c.monthsOfCover, interestInrMo: c.monthlyInterestInr })),
    receivables: { totalOwedInr: snap.receivables.totalOwedInr, overdueInr: snap.receivables.overdueInr, avgDebtorDays: snap.receivables.avgDebtorDays, targetDebtorDays: snap.receivables.targetDebtorDays },
    deliveryHealth: { openOrders: snap.deliveryHealth.openOrders, pastDeliveryDate: snap.deliveryHealth.pastDeliveryDate, onTimePct: snap.deliveryHealth.onTimePct },
  };

  if (process.env.ANTHROPIC_API_KEY) {
    try {
      const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
      const msg = await client.messages.create({
        model: "claude-3-5-haiku-latest",
        max_tokens: 900,
        system: "You are the forward-looking AI Forecasting Brain for Sambhav Pipes & Fittings / Sai Steel. Give concise, actionable, forward-looking predictions in Indian Rupee (INR / Lakh / Crore) and kg/tonnes. Focus on: (1) Revenue trajectory vs target, (2) Urgent PO timing for RED stock, (3) Working capital & 1.5% interest reduction on excess stock, (4) Debtor days & overdue collection priorities.",
        messages: [{ role: "user", content: `Analyze this live snapshot and produce a forward-looking 90-day prediction & action plan:\n${JSON.stringify(summaryPayload)}` }],
      });
      const text = msg.content.map((b) => (b.type === "text" ? b.text : "")).join("\n").trim();
      return NextResponse.json({ provider: "anthropic", analysis: text, generatedAt: new Date().toISOString() });
    } catch {
      // fall through to deterministic analytical synthesis
    }
  }

  // Deterministic forward-looking synthesis when LLM key is absent or unavailable
  const lines: string[] = [
    `### Forward-Looking Prediction (${snap.quarterBounds.label} · ${snap.filter.company} · ${snap.filter.targetMode.toUpperCase()} mode)`,
    `- **Revenue Trajectory:** Confirmed (₹${(snap.nextQuarterForecast.confirmedInr / 100000).toFixed(1)}L) + Likely (₹${(snap.nextQuarterForecast.likelyInr / 100000).toFixed(1)}L) + Repeat (₹${(snap.nextQuarterForecast.expectedRepeatInr / 100000).toFixed(1)}L) = **₹${(snap.nextQuarterForecast.totalForecastInr / 100000).toFixed(1)}L** forecast.`,
    `- **Stock & PO Timing:** **${snap.stockSummary.redCount}** grade×size lines are in **RED** (<1 mo cover). ${redList[0] ? `Top urgent PO: **${redList[0].grade} ${redList[0].thicknessMm}mm** (${redList[0].daysOfStock}d left vs ${redList[0].leadTimeDays}d lead time — order ~${redList[0].recommendedOrderKg.toLocaleString("en-IN")} kg).` : "No immediate red stockouts."}`,
    `- **Working Capital & 1.5% Interest:** Total stock value **₹${(snap.stockSummary.totalValueInr / 10000000).toFixed(2)} Cr** accruing **₹${(snap.stockSummary.monthlyInterestInr / 100000).toFixed(2)}L/mo** interest. **${snap.stockSummary.excessCount}** excess lines (>6 mo cover) should be pitched to Dream 11 Grow accounts.`,
    `- **Debtor Days & Delivery:** Avg debtor days **${snap.receivables.avgDebtorDays}d** (target **${snap.receivables.targetDebtorDays}d**). ${snap.deliveryHealth.pastDeliveryDate} open orders are past delivery date.`,
  ];

  return NextResponse.json({ provider: "analytical-engine", analysis: lines.join("\n"), generatedAt: new Date().toISOString() });
}
