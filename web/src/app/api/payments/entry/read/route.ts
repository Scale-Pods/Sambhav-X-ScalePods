import { NextResponse, type NextRequest } from "next/server";
import { canUploadDocs, currentStaff } from "@/lib/auth";
import { PoFileError } from "@/lib/millpo/read";
import { KINDS, type Kind } from "@/lib/pay/kinds";
import { readBill } from "@/lib/pay/read";

export const maxDuration = 120;
const MAX_BYTES = 4_000_000;
const used = new Map<string, number[]>(); // 60 readings an hour per person
const fail = (error: string, status = 400) => NextResponse.json({ ok: false, error }, { status });

/** Reads an invoice or a bill and returns what it found. Nothing is saved: the person checks it first. */
export async function POST(req: NextRequest) {
  const me = await currentStaff().catch(() => null);
  if (!me) return fail("Not signed in", 401);
  if (!canUploadDocs(me.role)) return fail("Your role cannot upload invoices.", 403);
  const now = Date.now(), recent = (used.get(me.id) ?? []).filter((t) => now - t < 3_600_000);
  if (recent.length >= 60) return fail("That is the limit of 60 readings an hour. Try again later.", 429);
  used.set(me.id, [...recent, now]);
  try {
    const form = await req.formData();
    const file = form.get("file");
    const kind = String(form.get("kind")) as Kind;
    if (!KINDS[kind]?.reads) return fail("Nothing to read for this.");
    if (!(file instanceof File) || file.size < 1 || file.size > MAX_BYTES) return fail("The file must be under 4 MB.");
    return NextResponse.json({ ok: true, values: await readBill(kind, Buffer.from(await file.arrayBuffer()), file.name) });
  } catch (e) {
    if (e instanceof PoFileError) return fail(e.message);
    console.warn(`[pay] read failed: ${e instanceof Error ? e.message.slice(0, 200) : e}`);
    return fail("The file could not be read automatically.", 500);
  }
}
