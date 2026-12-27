import { NextResponse, type NextRequest } from "next/server";
import { canUploadDocs, currentStaff } from "@/lib/auth";
import { readInvoice } from "@/lib/millpo/invoice";
import { PoFileError } from "@/lib/millpo/read";

export const maxDuration = 120;
const MAX_BYTES = 4_000_000;
const used = new Map<string, number[]>(); // 60 readings an hour per person
const fail = (error: string, status = 400) => NextResponse.json({ ok: false, error }, { status });

/** Reads the mill's invoice and returns what it found. Nothing is saved: the person checks it first. */
export async function POST(req: NextRequest) {
  const me = await currentStaff().catch(() => null);
  if (!me) return fail("Not signed in", 401);
  if (!canUploadDocs(me.role)) return fail("Your role cannot upload invoices.", 403);
  const now = Date.now(), recent = (used.get(me.id) ?? []).filter((t) => now - t < 3_600_000);
  if (recent.length >= 60) return fail("That is the limit of 60 readings an hour. Try again later.", 429);
  used.set(me.id, [...recent, now]);
  try {
    const file = (await req.formData()).get("file");
    if (!(file instanceof File) || file.size < 1 || file.size > MAX_BYTES) return fail("The file must be under 4 MB.");
    return NextResponse.json({ ok: true, draft: await readInvoice(Buffer.from(await file.arrayBuffer()), file.name) });
  } catch (e) {
    if (e instanceof PoFileError) return fail(e.message);
    console.warn(`[mill-invoice] read failed: ${e instanceof Error ? e.message.slice(0, 200) : e}`);
    return fail("The invoice could not be read automatically.", 500);
  }
}
