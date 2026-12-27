import { NextResponse } from "next/server";
import { canSeeBusiness, currentStaff } from "@/lib/auth";
import { call, userMessage } from "@/lib/db";
import { notices } from "@/lib/notifications";

export async function GET() {
  const me = await currentStaff().catch(() => null);
  if (!me || !canSeeBusiness(me.role)) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  return NextResponse.json(await notices(), { headers: { "Cache-Control": "no-store" } });
}

/** The person has opened the list: what is in it now is no longer new. */
export async function POST() {
  const me = await currentStaff().catch(() => null);
  if (!me || !canSeeBusiness(me.role)) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  try {
    await call(`select public.see_notifications()`);
    return NextResponse.json({ ok: true });
  } catch (e) {
    return NextResponse.json({ ok: false, error: userMessage(e) }, { status: 500 });
  }
}
