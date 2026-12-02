import { NextResponse, type NextRequest } from "next/server";
import { currentStaff } from "@/lib/auth";
import { getForecastingSnapshot, type CompanyFilter, type TargetMode } from "@/lib/forecasting";

export async function GET(req: NextRequest) {
  const me = await currentStaff().catch(() => null);
  if (!me) return NextResponse.json({ error: "Not signed in" }, { status: 401 });

  const sp = req.nextUrl.searchParams;
  const tRaw = sp.get("thickness");
  const snap = await getForecastingSnapshot({
    fyQuarter: sp.get("q") ?? undefined,
    company: (sp.get("company")?.toUpperCase() as CompanyFilter) ?? "BOTH",
    salesperson: sp.get("salesperson") || null,
    grade: sp.get("grade") || null,
    thicknessMm: tRaw && Number.isFinite(Number(tRaw)) ? Number(tRaw) : null,
    customer: sp.get("customer") || null,
    targetMode: sp.get("mode") === "aggressive" ? "aggressive" : "conservative",
  });
  return NextResponse.json(snap);
}
