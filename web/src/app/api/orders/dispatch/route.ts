import { NextResponse, type NextRequest } from "next/server";
import { revalidatePath } from "next/cache";
import { canUploadDocs, currentStaff } from "@/lib/auth";
import { call, userMessage } from "@/lib/db";
import { PoFileError, kindOf } from "@/lib/millpo/read";

const MAX_BYTES = 4_000_000;
const fail = (error: string, status = 400) => NextResponse.json({ ok: false, error }, { status });

/** Records what was dispatched against an order, with a screenshot if there is one. The database checks the role and the order. */
export async function POST(req: NextRequest) {
  const me = await currentStaff().catch(() => null);
  if (!me) return fail("Not signed in", 401);
  if (!canUploadDocs(me.role)) return fail("Your role cannot add dispatch details.", 403);
  try {
    const form = await req.formData();
    const text = (k: string) => String(form.get(k) ?? "").trim();
    const sent = form.get("file");
    const file = sent instanceof File && sent.size ? sent : null;
    if (file && file.size > MAX_BYTES) return fail("The file is over 4 MB.");
    const bytes = file ? Buffer.from(await file.arrayBuffer()) : null;
    const details = { dispatch_date: text("dispatch_date"), vehicle_no: text("vehicle_no"), transporter: text("transporter"), lr_no: text("lr_no"), note: text("note") };
    await call(`select public.save_order_dispatch($1, $2::jsonb, $3, $4, $5)`, [
      text("key"), JSON.stringify(details), file?.name ?? null, file && bytes ? kindOf(bytes, file.name).mime : null, bytes?.toString("base64") ?? null]);
    revalidatePath("/orders", "layout");
    return NextResponse.json({ ok: true });
  } catch (e) {
    if (e instanceof PoFileError) return fail(e.message);
    return fail(userMessage(e), 500);
  }
}
