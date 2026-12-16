import { NextResponse, type NextRequest } from "next/server";
import { currentStaff } from "@/lib/auth";
import { call, userMessage } from "@/lib/db";
import { canUploadGst, gstCompanies, monthName } from "@/lib/gst/data";
import { GstFileError, parseGstr2b } from "@/lib/gst/parse2b";
import { readWorkbook } from "@/lib/gst/workbook";

export const maxDuration = 60;
const MAX_BYTES = 4_000_000; // the host refuses a request over 4.5 MB
const fail = (error: string, status = 400) => NextResponse.json({ ok: false, error }, { status });
const plain = (s: string) => s.toUpperCase().replace(/&/g, "AND").replace(/[^A-Z0-9]/g, "");

/** Takes a GSTR-2B Excel file from the GST portal, reads which company and month it is for, and saves it (replacing that month). */
export async function POST(req: NextRequest) {
  const me = await currentStaff().catch(() => null);
  if (!me) return fail("Not signed in", 401);
  if (!canUploadGst(me.role)) return fail("Only the owner, an administrator, an approver or accounts can upload a GST return.", 403);
  try {
    const file = (await req.formData()).get("file");
    if (!(file instanceof File)) return fail("No file.");
    if (file.size < 1 || file.size > MAX_BYTES) return fail("The file must be under 4 MB.");
    const bytes = Buffer.from(await file.arrayBuffer());
    const g = parseGstr2b(await readWorkbook(bytes));
    const companies = await gstCompanies();
    const company = companies.find((c) => c.gstin === g.gstin) ?? companies.find((c) => !c.gstin && plain(g.legalName).startsWith(plain(c.name).slice(0, 10)));
    if (!company) return fail(`This file is for ${g.legalName} (GSTIN ${g.gstin}), which is not set up here.`);
    await call(`select public.save_gst_return($1, $2, $3, $4, $5, $6, $7, $8::jsonb)`,
      [company.id, g.period, g.periodTo, g.gstin, file.name, bytes.toString("base64"), g.generatedOn, JSON.stringify(g.lines)]);
    return NextResponse.json({ ok: true, company: company.code, period: g.period.slice(0, 7), month: monthName(g.period), rows: g.lines.length, notRead: g.notRead });
  } catch (e) {
    if (e instanceof GstFileError) return fail(e.message);
    return fail(userMessage(e), 500);
  }
}
