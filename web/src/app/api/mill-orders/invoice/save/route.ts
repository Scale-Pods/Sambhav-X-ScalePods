import { NextResponse, type NextRequest } from "next/server";
import { canUploadDocs, currentStaff } from "@/lib/auth";
import { call, userMessage } from "@/lib/db";
import { PoFileError, kindOf } from "@/lib/millpo/read";

const MAX_BYTES = 4_000_000;
const UUID = /^[0-9a-f-]{36}$/i;
const fail = (error: string, status = 400) => NextResponse.json({ ok: false, error }, { status });

type Body = { po_no?: string; invoice_no?: string; invoice_date?: string; vehicle_no?: string; items?: { line_id?: string; kg?: number }[] };

/** Saves the invoice as the person confirmed it, with its file if there is one; its quantities are added to "received". */
export async function POST(req: NextRequest) {
  const me = await currentStaff().catch(() => null);
  if (!me) return fail("Not signed in", 401);
  if (!canUploadDocs(me.role)) return fail("Your role cannot upload invoices.", 403);
  try {
    const form = await req.formData();
    const file = form.get("file");
    if (file instanceof File && file.size > MAX_BYTES) return fail("The file is over 4 MB.");
    const d = JSON.parse(String(form.get("data") ?? "")) as Body;
    const items = (Array.isArray(d.items) ? d.items : [])
      .filter((i) => UUID.test(String(i.line_id)) && typeof i.kg === "number" && Number.isFinite(i.kg) && i.kg > 0)
      .map((i) => ({ line_id: i.line_id, kg: Math.round(i.kg! * 100) / 100 }));
    const attached = file instanceof File && file.size > 0 ? { name: file.name, bytes: Buffer.from(await file.arrayBuffer()) } : null;
    await call(`select public.save_mill_invoice($1, $2, $3, $4, $5, $6, $7, $8::jsonb)`, [
      String(d.po_no ?? ""), String(d.invoice_no ?? ""), /^\d{4}-\d{2}-\d{2}$/.test(d.invoice_date ?? "") ? d.invoice_date : null, String(d.vehicle_no ?? ""),
      attached?.name ?? null, attached ? kindOf(attached.bytes, attached.name).mime : null, attached ? attached.bytes.toString("base64") : null, JSON.stringify(items)]);
    return NextResponse.json({ ok: true });
  } catch (e) {
    if (e instanceof PoFileError) return fail(e.message);
    return fail(userMessage(e), 500);
  }
}
