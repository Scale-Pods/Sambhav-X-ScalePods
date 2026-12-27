import { NextResponse, type NextRequest } from "next/server";
import { revalidatePath } from "next/cache";
import { canUploadDocs, currentStaff } from "@/lib/auth";
import { call, userMessage } from "@/lib/db";
import { PoFileError, kindOf } from "@/lib/millpo/read";

const MAX_BYTES = 4_000_000;
const fail = (error: string, status = 400) => NextResponse.json({ ok: false, error }, { status });

/** Attaches a customer PO or an invoice to an order. The database checks the role and that the order exists. */
export async function POST(req: NextRequest) {
  const me = await currentStaff().catch(() => null);
  if (!me) return fail("Not signed in", 401);
  if (!canUploadDocs(me.role)) return fail("Your role cannot add files.", 403);
  try {
    const form = await req.formData();
    const file = form.get("file");
    if (!(file instanceof File) || !file.size) return fail("Choose a file.");
    if (file.size > MAX_BYTES) return fail("The file is over 4 MB.");
    const bytes = Buffer.from(await file.arrayBuffer());
    await call(`select public.add_order_file($1, $2, $3, $4, $5)`, [
      String(form.get("key") ?? ""), String(form.get("kind") ?? ""), file.name, kindOf(bytes, file.name).mime, bytes.toString("base64")]);
    revalidatePath("/orders", "layout");
    return NextResponse.json({ ok: true });
  } catch (e) {
    if (e instanceof PoFileError) return fail(e.message);
    return fail(userMessage(e), 500);
  }
}
