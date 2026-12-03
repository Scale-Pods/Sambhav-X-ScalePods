import { NextResponse, type NextRequest } from "next/server";
import { currentStaff } from "@/lib/auth";
import { call, userMessage } from "@/lib/db";

const canSaveRemitter = (role?: string) => ["owner", "admin", "approver", "accounts"].includes(role ?? "");

/** Save our own details for the RTGS form, for one company, for everyone. The database function checks the role again. */
export async function POST(req: NextRequest) {
  const me = await currentStaff().catch(() => null);
  if (!me) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  if (!canSaveRemitter(me.role)) return NextResponse.json({ error: "Only the owner, an administrator, an approver or accounts can change the company bank details." }, { status: 403 });
  const b = (await req.json().catch(() => null)) as { entity?: string; details?: Record<string, unknown> } | null;
  if (!b || (b.entity !== "SPF" && b.entity !== "SAI") || typeof b.details !== "object") return NextResponse.json({ error: "Bad request" }, { status: 400 });
  try {
    await call(`select public.save_rtgs_remitter($1, $2::jsonb)`, [b.entity, JSON.stringify(b.details)]);
    return NextResponse.json({ ok: true });
  } catch (e) {
    return NextResponse.json({ error: userMessage(e) }, { status: 400 });
  }
}
