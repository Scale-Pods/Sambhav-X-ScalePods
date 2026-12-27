import { NextResponse, type NextRequest } from "next/server";
import { canUploadDocs, currentStaff } from "@/lib/auth";
import { call, userMessage } from "@/lib/db";
import { PoFileError, kindOf } from "@/lib/millpo/read";
import type { PoDraft } from "@/lib/millpo/parse";

const MAX_BYTES = 4_000_000;
const fail = (error: string, status = 400) => NextResponse.json({ ok: false, error }, { status });
const positive = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v > 0 ? v : null);

/** Saves the purchase order as the person confirmed it, together with the original file. The database checks the role and the values. */
export async function POST(req: NextRequest) {
  const me = await currentStaff().catch(() => null);
  if (!me) return fail("Not signed in", 401);
  if (!canUploadDocs(me.role)) return fail("Your role cannot upload purchase orders.", 403);
  try {
    const form = await req.formData();
    const file = form.get("file");
    const body = JSON.parse(String(form.get("data") ?? "")) as { draft: PoDraft; readBy?: string };
    const d = body.draft;
    const typed = body.readBy === "manual"; // an order entered by hand has no file
    if (!typed && (!(file instanceof File) || file.size < 1 || file.size > MAX_BYTES)) return fail("The file is missing or over 4 MB.");
    const lines = (Array.isArray(d?.lines) ? d.lines : []).map((l) => ({
      grade: String(l.grade ?? ""), thickness_mm: positive(l.thickness_mm), width_mm: positive(l.width_mm), length_mm: positive(l.length_mm),
      ordered_kg: positive(l.tonnes) ? Math.round(l.tonnes! * 1000 * 100) / 100 : null, rate_per_t: positive(l.rate_per_t),
    }));
    const attached = !typed && file instanceof File ? { name: file.name, bytes: Buffer.from(await file.arrayBuffer()) } : null;
    await call(`select public.save_mill_po($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::jsonb)`, [
      String(d.po_no ?? ""), String(d.company ?? ""), String(d.mill ?? ""), /^\d{4}-\d{2}-\d{2}$/.test(d.po_date ?? "") ? d.po_date : null, String(d.so_no ?? ""),
      attached?.name ?? null, attached ? kindOf(attached.bytes, attached.name).mime : null, attached ? attached.bytes.toString("base64") : null,
      typed ? "manual" : body.readBy === "ai" ? "ai" : "rules", JSON.stringify(lines)]);
    return NextResponse.json({ ok: true });
  } catch (e) {
    if (e instanceof PoFileError) return fail(e.message);
    return fail(userMessage(e), 500);
  }
}
