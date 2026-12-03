import { NextResponse, type NextRequest } from "next/server";
import { canExport, currentStaff } from "@/lib/auth";
import { call, userMessage } from "@/lib/db";

/** Save one person's targets for a quarter. Owner and administrators only; the database function checks the role again. */
export async function POST(req: NextRequest) {
  const me = await currentStaff().catch(() => null);
  if (!me) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  if (!canExport(me.role)) return NextResponse.json({ error: "Only the owner or an administrator can change targets." }, { status: 403 });

  const b = (await req.json().catch(() => null)) as { fyQuarter?: string; company?: string; salesperson?: string; conservativeInr?: number; aggressiveInr?: number; newCustomersTarget?: number; debtorDaysTarget?: number } | null;
  const num = (v: unknown) => (Number.isFinite(Number(v)) && Number(v) >= 0 ? Number(v) : 0);
  if (!b?.fyQuarter || !/^FY\d{2}-\d{2} Q[1-4]$/.test(b.fyQuarter) || !b.salesperson || (b.company !== "SPF" && b.company !== "SAI")) {
    return NextResponse.json({ error: "Quarter, company and salesperson are needed." }, { status: 400 });
  }
  try {
    await call(`select public.save_sales_target($1, $2, $3, $4, $5, $6, $7)`,
      [b.fyQuarter, b.company, b.salesperson.slice(0, 40), num(b.conservativeInr), num(b.aggressiveInr), Math.round(num(b.newCustomersTarget)), Math.round(num(b.debtorDaysTarget))]);
    return NextResponse.json({ ok: true });
  } catch (e) {
    return NextResponse.json({ error: userMessage(e) }, { status: 500 });
  }
}
