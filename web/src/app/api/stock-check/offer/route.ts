import { NextResponse, type NextRequest } from "next/server";
import { has } from "@/lib/access";
import { canSeeBusiness, currentStaff } from "@/lib/auth";
import { userMessage } from "@/lib/db";
import { MAX_LINES, shareOut, toInput, type Wanted } from "@/lib/offer";
import { readEnquiry, type EnquiryFile } from "@/lib/offerRead";
import { stockFit } from "@/lib/stockfit";
import { PoFileError, kindOf } from "@/lib/millpo/read";

export const maxDuration = 60;
const MAX_BYTES = 4_000_000;
const fail = (error: string, status = 400) => NextResponse.json({ ok: false, error }, { status });

async function offer(lines: Wanted[]) {
  const items = [];
  for (const w of lines) { // one after the other: each line is a few questions to the database
    const input = toInput(w);
    items.push({ input, fit: await stockFit(input, true) });
  }
  return shareOut(items);
}

const clean = (x: unknown): Wanted => {
  const w = (x ?? {}) as Record<string, unknown>;
  const s = (k: string, n = 12) => String(w[k] ?? "").slice(0, n);
  return { grade: s("grade", 60), thk: s("thk"), width: s("width"), length: s("length"), qty: s("qty"), unit: w.unit === "kg" || w.unit === "mt" ? w.unit : "nos" };
};

/** A form with the enquiry (text or a file) is read and checked; a list of lines is only checked. Reads stock, reserves nothing. */
export async function POST(req: NextRequest) {
  const me = await currentStaff().catch(() => null);
  if (!me) return fail("Not signed in", 401);
  if (!canSeeBusiness(me.role) || !has(me, "stock")) return fail("Your login does not include Stock.", 403);
  try {
    if ((req.headers.get("content-type") ?? "").includes("application/json")) {
      const body = (await req.json().catch(() => null)) as { lines?: unknown } | null;
      if (!Array.isArray(body?.lines) || body.lines.length < 1 || body.lines.length > MAX_LINES) return fail(`Send between 1 and ${MAX_LINES} lines.`);
      const lines = body.lines.map(clean);
      return NextResponse.json({ ok: true, lines, offers: await offer(lines) });
    }
    const form = await req.formData();
    const text = String(form.get("text") ?? "").trim();
    const sent = form.get("file");
    let file: EnquiryFile | null = null;
    if (sent instanceof File && sent.size) {
      if (sent.size > MAX_BYTES) return fail("The file is over 4 MB.");
      const bytes = Buffer.from(await sent.arrayBuffer());
      file = { name: sent.name, mime: kindOf(bytes, sent.name).mime, bytes };
    }
    if (!file && text.length < 5) return fail("Paste the enquiry or choose a file.");
    const read = await readEnquiry({ text, file });
    if (!read.ok) return fail(read.error);
    return NextResponse.json({ ok: true, lines: read.lines, offers: await offer(read.lines) });
  } catch (e) {
    if (e instanceof PoFileError) return fail(e.message);
    return fail(userMessage(e), 500);
  }
}
