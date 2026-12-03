import { NextResponse, type NextRequest } from "next/server";
import { canUploadDocs, currentStaff } from "@/lib/auth";
import { previewPng, rtgsPdf, type RtgsPdf } from "@/lib/rtgsPdf";

const s = (v: unknown, n: number) => (typeof v === "string" ? v.replace(/[\r\n]+/g, " ").trim().slice(0, n) : "");

/** HDFC's RTGS / NEFT form, filled. ?as=png gives a picture of it for the check on screen. Everything is checked again here: nothing from the browser is trusted. */
export async function POST(req: NextRequest) {
  const me = await currentStaff().catch(() => null);
  if (!me || !canUploadDocs(me.role)) return NextResponse.json({ error: "Your login may not prepare payment forms." }, { status: 403 });
  const b = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!b) return NextResponse.json({ error: "Bad request" }, { status: 400 });
  const r = (b.remitter ?? {}) as Record<string, unknown>;
  const p: RtgsPdf = {
    mode: b.mode === "NEFT" ? "NEFT" : "RTGS", time: s(b.time, 10), chequeNo: s(b.chequeNo, 20),
    remitter: { name: s(r.name, 120), account: s(r.account, 30).replace(/\D/g, ""), mobile: s(r.mobile, 30), tel: s(r.tel, 40), email: s(r.email, 120), address: s(r.address, 240) },
    holder: s(b.holder, 120), benAddress: s(b.benAddress, 160), benContact: s(b.benContact, 30), account: s(b.account, 30).replace(/\D/g, ""),
    bank: s(b.bank, 80), branch: s(b.branch, 160), ifsc: s(b.ifsc, 11).toUpperCase(),
    acType: b.acType === "Non Resident" ? "Non Resident" : b.acType === "FCRA" ? "FCRA" : "Resident",
    purpose: s(b.purpose, 80), amount: Math.round(Number(b.amount) * 100) / 100, remarks: s(b.remarks, 140),
    verify: b.verify === "bank" ? "bank" : "self",
  };
  if (b.verify !== "bank" && b.verify !== "self") return NextResponse.json({ error: "Choose how the beneficiary's account name is verified (option 1 or 2)." }, { status: 400 });
  if (!p.holder || !/^\d{9,18}$/.test(p.account) || !/^[A-Z]{4}0[A-Z0-9]{6}$/.test(p.ifsc)) return NextResponse.json({ error: "The beneficiary name, account number and IFSC must be valid." }, { status: 400 });
  if (!(p.amount > 0) || p.amount > 1e10) return NextResponse.json({ error: "The amount is not valid." }, { status: 400 });
  if (p.remitter.account && !/^\d{9,18}$/.test(p.remitter.account)) return NextResponse.json({ error: "Our account number should be 9 to 18 digits." }, { status: 400 });

  const pdf = await rtgsPdf(p);
  if (req.nextUrl.searchParams.get("as") === "png") {
    return new NextResponse(new Uint8Array(previewPng(pdf)), { headers: { "content-type": "image/png", "cache-control": "no-store" } });
  }
  const name = `rtgs-${s(b.invoiceNo, 60) || p.holder}`.replace(/[^\w.-]+/g, "-").slice(0, 60);
  return new NextResponse(new Uint8Array(pdf), {
    headers: { "content-type": "application/pdf", "content-disposition": `attachment; filename="${name}.pdf"`, "cache-control": "no-store" },
  });
}
