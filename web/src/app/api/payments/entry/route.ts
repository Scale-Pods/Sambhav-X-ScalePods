import { NextResponse, type NextRequest } from "next/server";
import { canUploadDocs, currentStaff } from "@/lib/auth";
import { call, userMessage } from "@/lib/db";
import { PoFileError, kindOf } from "@/lib/millpo/read";
import { KINDS, type Kind } from "@/lib/pay/kinds";

const MAX_BYTES = 4_000_000;
const fail = (error: string, status = 400) => NextResponse.json({ ok: false, error }, { status });

/** Saves an entry as the person confirmed it, with its file if there is one. The database checks the role and the values. */
export async function POST(req: NextRequest) {
  const me = await currentStaff().catch(() => null);
  if (!me) return fail("Not signed in", 401);
  if (!canUploadDocs(me.role)) return fail("Your role cannot add entries.", 403);
  try {
    const form = await req.formData();
    const file = form.get("file");
    if (file instanceof File && file.size > MAX_BYTES) return fail("The file is over 4 MB.");
    const data = JSON.parse(String(form.get("data") ?? "")) as Record<string, string>;
    const def = KINDS[data.kind as Kind];
    if (!def) return fail("Nothing to save.");
    // only the fields this kind asks for, numbers without commas
    const entry: Record<string, string> = { kind: data.kind };
    for (const f of def.fields) {
      const v = String(data[f.key] ?? "").trim();
      const clean = f.type === "number" ? v.replace(/[,₹\s]/g, "") : v;
      if (f.required && !clean) return fail(`${f.label} is needed.`);
      if (f.type === "number" && clean && !Number.isFinite(Number(clean))) return fail(`${f.label} must be a number.`);
      if (f.type === "date" && clean && !/^\d{4}-\d{2}-\d{2}$/.test(clean)) return fail(`${f.label} must be a date.`);
      if (clean) entry[f.key] = f.key === "credit_days" ? String(Math.round(Number(clean))) : clean;
    }
    const attached = file instanceof File && file.size > 0 ? { name: file.name, bytes: Buffer.from(await file.arrayBuffer()) } : null;
    await call(`select public.add_pay_entry($1::jsonb, $2, $3, $4)`, [
      JSON.stringify(entry), attached?.name ?? null, attached ? kindOf(attached.bytes, attached.name).mime : null, attached ? attached.bytes.toString("base64") : null]);
    return NextResponse.json({ ok: true });
  } catch (e) {
    if (e instanceof PoFileError) return fail(e.message);
    return fail(userMessage(e), 500);
  }
}
