import { NextResponse, type NextRequest } from "next/server";
import { canSeeBusiness, currentStaff } from "@/lib/auth";
import { getForecastingSnapshot, type CompanyFilter } from "@/lib/forecasting";
import { complete } from "@/lib/mail/assist";

export const maxDuration = 60;
const used = new Map<string, number[]>(); // 20 readings an hour per person

const SYSTEM = `You advise the owner of a steel plate and pipe dealer in Mumbai. You are given totals from their records, as JSON.
Write a short action plan for the coming quarter: at most 8 bullet points, each starting with "- ", plain English, rupees in lakh or crore, weights in kg or tonnes.
Use only the numbers given. Never invent or estimate a number that is not there; where a figure is null say it is not available. Name the most urgent action first.`;

export async function POST(req: NextRequest) {
  const me = await currentStaff().catch(() => null);
  if (!me) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  if (!canSeeBusiness(me.role)) return NextResponse.json({ error: "Your login may not see these figures." }, { status: 403 });
  const now = Date.now(), recent = (used.get(me.id) ?? []).filter((t) => now - t < 3_600_000);
  if (recent.length >= 20) return NextResponse.json({ error: "That is the limit of 20 AI readings an hour. Try again later." }, { status: 429 });
  used.set(me.id, [...recent, now]);

  const body = (await req.json().catch(() => null)) as { fyQuarter?: string; company?: string; mode?: string } | null;
  const snap = await getForecastingSnapshot({
    fyQuarter: body?.fyQuarter,
    company: body?.company?.toUpperCase() as CompanyFilter | undefined,
    targetMode: body?.mode === "aggressive" ? "aggressive" : "conservative",
  });
  const line = (c: (typeof snap.stockCells)[number]) => ({ grade: c.grade, mm: c.thicknessMm, coverMonths: c.monthsOfCover, stockKg: c.stockKg, fromMillKg: c.incomingMillKg, soldPerMonthKg: c.avgMonthlySoldKg, orderKg: c.recommendedOrderKg });
  // totals and stock lines only: no mail and no contact details are sent
  const payload = {
    quarter: snap.quarterBounds.label, company: snap.filter.company, forecast: snap.nextQuarterForecast, lastQuarter: { label: snap.pastSales.label, salesInr: snap.pastSales.salesInr, grossProfitInr: snap.pastSales.grossProfitInr, tonnes: snap.pastSales.tonnage },
    stock: snap.stockSummary,
    lowStock: snap.stockCells.filter((c) => c.zone === "red").sort((a, b) => b.avgMonthlySoldKg - a.avgMonthlySoldKg).slice(0, 8).map(line),
    slowStock: snap.stockCells.filter((c) => c.zone === "excess" || c.zone === "idle").sort((a, b) => b.stockKg - a.stockKg).slice(0, 6).map(line),
    owedByCustomers: { total: snap.receivables.totalOwedInr, overdue: snap.receivables.overdueInr, ageBuckets: snap.receivables.buckets },
    orders: { open: snap.deliveryHealth.openOrders, pastDeliveryDate: snap.deliveryHealth.pastDeliveryDate },
  };
  try {
    const r = await complete(SYSTEM, JSON.stringify(payload), 900);
    return NextResponse.json({ provider: r.model, analysis: r.text, generatedAt: new Date().toISOString() });
  } catch (e) {
    console.error(`[forecast] AI reading failed: ${e instanceof Error ? e.message.slice(0, 200) : "failed"}`);
    return NextResponse.json({ error: "The AI could not answer just now. The figures on the page are unaffected." }, { status: 502 });
  }
}
