import { NextResponse, type NextRequest } from "next/server";
import { has } from "@/lib/access";
import { canSeeBusiness, currentStaff } from "@/lib/auth";
import { picturesOf, quoteById } from "@/lib/quote/data";
import { cleanQuote, fileName, type Quote } from "@/lib/quote/model";
import { quotePdf } from "@/lib/quote/pdf";

async function answer(quote: Quote) {
  const pdf = quotePdf(quote, await picturesOf(quote.company)), name = fileName(quote);
  return new NextResponse(new Uint8Array(pdf), { headers: { "content-type": "application/pdf", "cache-control": "no-store", "content-disposition": `inline; filename="${name.replace(/[^\x20-\x7e]|"/g, "")}"; filename*=UTF-8''${encodeURIComponent(name)}` } });
}
const allowed = async () => { const me = await currentStaff().catch(() => null); return Boolean(me && canSeeBusiness(me.role) && has(me, "mail")); };
const no = (error: string, status: number) => NextResponse.json({ error }, { status });

/** The PDF of a saved quotation. */
export async function GET(req: NextRequest) {
  if (!(await allowed())) return no("Your login does not include Mail and leads.", 403);
  const s = await quoteById(req.nextUrl.searchParams.get("id") ?? "").catch(() => null);
  return s ? answer(s.quote) : no("There is no such quotation.", 404);
}
/** The PDF of what is on the screen, saved or not. */
export async function POST(req: NextRequest) {
  if (!(await allowed())) return no("Your login does not include Mail and leads.", 403);
  const body = await req.text();
  if (body.length > 200_000) return no("That is too much at once.", 413);
  try { return await answer(cleanQuote(JSON.parse(body))); } catch { return no("The PDF could not be made. Please try again.", 400); }
}
