import { NextResponse, type NextRequest } from "next/server";
import { canUploadDocs, currentStaff } from "@/lib/auth";
import { q } from "@/lib/db";
import { PoFileError, readPo } from "@/lib/millpo/read";

export const maxDuration = 120;
const MAX_BYTES = 4_000_000; // the host refuses a request over 4.5 MB
const used = new Map<string, number[]>(); // 60 readings an hour per person
const fail = (error: string, status = 400) => NextResponse.json({ ok: false, error }, { status });

/** Reads an uploaded purchase order and returns what it found. Nothing is saved: the person checks it first. */
export async function POST(req: NextRequest) {
  const me = await currentStaff().catch(() => null);
  if (!me) return fail("Not signed in", 401);
  if (!canUploadDocs(me.role)) return fail("Your role cannot upload purchase orders.", 403);
  const now = Date.now(), recent = (used.get(me.id) ?? []).filter((t) => now - t < 3_600_000);
  if (recent.length >= 60) return fail("That is the limit of 60 readings an hour. Try again later.", 429);
  used.set(me.id, [...recent, now]);
  try {
    const file = (await req.formData()).get("file");
    if (!(file instanceof File)) return fail("No file.");
    if (file.size < 1 || file.size > MAX_BYTES) return fail("The file must be under 4 MB.");
    const { draft, readBy } = await readPo(Buffer.from(await file.arrayBuffer()), file.name);
    const [have] = draft.po_no ? await q<{ n: number }>(`select count(*)::int n from public.mill_po_uploads where upper(po_no) = upper($1)`, [draft.po_no]) : [{ n: 0 }];
    return NextResponse.json({ ok: true, draft, readBy, exists: have.n > 0 });
  } catch (e) {
    if (e instanceof PoFileError) return fail(e.message);
    console.warn(`[mill-po] read failed: ${e instanceof Error ? e.message.slice(0, 200) : e}`);
    return fail("The file could not be read.", 500);
  }
}
