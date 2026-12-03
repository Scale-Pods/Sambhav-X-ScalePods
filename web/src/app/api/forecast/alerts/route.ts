import { NextResponse, type NextRequest } from "next/server";
import { canExport, currentStaff } from "@/lib/auth";
import { call, userMessage } from "@/lib/db";

/** Switch an alert rule on or off, or change its wording. Owner and administrators only; the database function checks the role again. */
export async function POST(req: NextRequest) {
  const me = await currentStaff().catch(() => null);
  if (!me) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  if (!canExport(me.role)) return NextResponse.json({ error: "Only the owner or an administrator can change alert rules." }, { status: 403 });

  const b = (await req.json().catch(() => null)) as { code?: string; enabled?: boolean; promptTemplate?: string } | null;
  if (!b?.code) return NextResponse.json({ error: "Which rule is missing." }, { status: 400 });
  try {
    await call(`select public.save_alert_rule($1, $2, $3)`, [b.code.slice(0, 60), typeof b.enabled === "boolean" ? b.enabled : null, typeof b.promptTemplate === "string" ? b.promptTemplate.slice(0, 2000) : null]);
    return NextResponse.json({ ok: true });
  } catch (e) {
    return NextResponse.json({ error: userMessage(e) }, { status: 500 });
  }
}
