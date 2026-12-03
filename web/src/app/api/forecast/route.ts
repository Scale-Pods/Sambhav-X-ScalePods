import { NextResponse, type NextRequest } from "next/server";
import { canSeeBusiness, currentStaff } from "@/lib/auth";
import { getForecastingSnapshot, type CompanyFilter } from "@/lib/forecasting";

export async function GET(req: NextRequest) {
  const me = await currentStaff().catch(() => null);
  if (!me) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  if (!canSeeBusiness(me.role)) return NextResponse.json({ error: "Your login may not see these figures." }, { status: 403 });

  const sp = req.nextUrl.searchParams;
  const tRaw = sp.get("thickness");
  const snap = await getForecastingSnapshot({
    fyQuarter: sp.get("q")?.slice(0, 20),
    company: sp.get("company")?.toUpperCase() as CompanyFilter | undefined,
    salesperson: sp.get("salesperson")?.slice(0, 40) || null,
    grade: sp.get("grade")?.slice(0, 60) || null,
    thicknessMm: tRaw && Number.isFinite(Number(tRaw)) ? Number(tRaw) : null,
    customer: sp.get("customer")?.slice(0, 80) || null,
    targetMode: sp.get("mode") === "aggressive" ? "aggressive" : "conservative",
  });
  return NextResponse.json(snap);
}
