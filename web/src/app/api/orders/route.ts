import { NextResponse, type NextRequest } from "next/server";
import { revalidatePath } from "next/cache";
import { canUploadDocs, currentStaff } from "@/lib/auth";
import { call, userMessage } from "@/lib/db";
import { PoFileError, kindOf } from "@/lib/millpo/read";

const MAX_BYTES = 4_000_000;
const fail = (error: string, status = 400) => NextResponse.json({ ok: false, error }, { status });
const plain = (v: unknown) => String(v ?? "").trim();
const amount = (v: unknown) => plain(v).replace(/[,₹\s]/g, "");

/** Saves a customer order typed into the app, with the customer's PO if one is attached. The database checks the role and the values. */
export async function POST(req: NextRequest) {
  const me = await currentStaff().catch(() => null);
  if (!me) return fail("Not signed in", 401);
  if (!canUploadDocs(me.role)) return fail("Your role cannot add orders.", 403);
  try {
    const form = await req.formData();
    const file = form.get("file");
    if (file instanceof File && file.size > MAX_BYTES) return fail("The file is over 4 MB.");
    const data = JSON.parse(String(form.get("data") ?? "")) as Record<string, unknown>;
    const items = Array.isArray(data.lines) ? (data.lines as Record<string, unknown>[]) : [];
    const lines = items.map((l, i) => {
      const qty = amount(l.qty);
      const rate = amount(l.rate);
      if (!Number.isFinite(Number(qty || "x"))) throw new PoFileError(`Item ${i + 1}: the quantity must be a number.`);
      if (rate && !Number.isFinite(Number(rate))) throw new PoFileError(`Item ${i + 1}: the rate must be a number.`);
      return { grade: plain(l.grade), size: plain(l.size), qty, unit: plain(l.unit), rate, material: plain(l.material), plot: plain(l.plot), instructions: plain(l.instructions) };
    });
    const attached = file instanceof File && file.size > 0 ? { name: file.name, bytes: Buffer.from(await file.arrayBuffer()) } : null;
    const [row] = await call<{ no: string }>(`select public.save_app_order($1::jsonb, $2, $3, $4) as no`, [
      JSON.stringify({ ...data, lines }), attached?.name ?? null, attached ? kindOf(attached.bytes, attached.name).mime : null, attached ? attached.bytes.toString("base64") : null]);
    revalidatePath("/orders", "layout");
    return NextResponse.json({ ok: true, no: row.no });
  } catch (e) {
    if (e instanceof PoFileError) return fail(e.message);
    return fail(userMessage(e), 500);
  }
}
