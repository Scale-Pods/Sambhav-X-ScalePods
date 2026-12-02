import { NextResponse, type NextRequest } from "next/server";
import { currentStaff } from "@/lib/auth";
import { q } from "@/lib/db";

export async function POST(req: NextRequest) {
  const me = await currentStaff().catch(() => null);
  if (!me) return NextResponse.json({ error: "Not signed in" }, { status: 401 });

  const body = (await req.json().catch(() => null)) as {
    fyQuarter?: string;
    company?: string;
    salesperson?: string;
    conservativeInr?: number;
    aggressiveInr?: number;
    newCustomersTarget?: number;
    debtorDaysTarget?: number;
  } | null;

  if (!body?.fyQuarter || !body?.salesperson || (body.company !== "SPF" && body.company !== "SAI")) {
    return NextResponse.json({ error: "fyQuarter, company (SPF/SAI), and salesperson are required." }, { status: 400 });
  }

  try {
    await q(
      `insert into public.sales_targets (fy_quarter, company, salesperson, conservative_inr, aggressive_inr, new_customers_target, debtor_days_target, updated_by, updated_at)
       values ($1, $2, $3, $4, $5, $6, $7, $8, now())
       on conflict (fy_quarter, company, salesperson)
       do update set
         conservative_inr = excluded.conservative_inr,
         aggressive_inr = excluded.aggressive_inr,
         new_customers_target = excluded.new_customers_target,
         debtor_days_target = excluded.debtor_days_target,
         updated_by = excluded.updated_by,
         updated_at = now()`,
      [
        body.fyQuarter,
        body.company,
        body.salesperson,
        Number(body.conservativeInr ?? 0),
        Number(body.aggressiveInr ?? 0),
        Number(body.newCustomersTarget ?? 3),
        Number(body.debtorDaysTarget ?? 45),
        me.email ?? "staff",
      ],
    );
    return NextResponse.json({ ok: true });
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : "Could not save target" }, { status: 500 });
  }
}
