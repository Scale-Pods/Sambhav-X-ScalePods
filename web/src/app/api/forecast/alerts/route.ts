import { NextResponse, type NextRequest } from "next/server";
import { currentStaff } from "@/lib/auth";
import { q } from "@/lib/db";

export async function POST(req: NextRequest) {
  const me = await currentStaff().catch(() => null);
  if (!me) return NextResponse.json({ error: "Not signed in" }, { status: 401 });

  const body = (await req.json().catch(() => null)) as {
    code?: string;
    enabled?: boolean;
    promptTemplate?: string;
    thresholdValue?: number;
  } | null;

  if (!body?.code) return NextResponse.json({ error: "Alert rule code is required." }, { status: 400 });

  try {
    await q(
      `update public.alert_trigger_rules
       set enabled = coalesce($2, enabled),
           prompt_template = coalesce($3, prompt_template),
           threshold_value = coalesce($4, threshold_value),
           updated_at = now()
       where code = $1`,
      [body.code, body.enabled ?? null, body.promptTemplate ?? null, body.thresholdValue ?? null],
    );
    return NextResponse.json({ ok: true });
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : "Could not update alert rule" }, { status: 500 });
  }
}
