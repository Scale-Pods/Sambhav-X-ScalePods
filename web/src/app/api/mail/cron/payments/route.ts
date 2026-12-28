import { NextResponse, type NextRequest } from "next/server";
import { fromScheduler } from "@/lib/cronAuth";
import { findPayments } from "@/lib/pay/mails";

export const maxDuration = 120;

/** Every half hour: payments announced in the mail are read and put on the payment sheet as suggestions. */
export async function GET(req: NextRequest) {
  if (!fromScheduler(req)) return NextResponse.json({ error: "Not allowed" }, { status: 401 });
  return NextResponse.json({ ok: true, ...(await findPayments(Date.now() + 80_000)) });
}
