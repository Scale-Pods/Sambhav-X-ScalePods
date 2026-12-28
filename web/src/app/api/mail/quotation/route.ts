import { has } from "@/lib/access";
import ExcelJS from "exceljs";
import { NextResponse, type NextRequest } from "next/server";
import { canUploadDocs, currentStaff } from "@/lib/auth";
import { serviceQuery } from "@/lib/db";
import { EXCLUDED_ADDRESSES } from "@/lib/mail/scope";

type Item = { item?: string; grade?: string; size?: string; qty?: string; unit?: string };

/** A quotation sheet for one conversation, with the items read from it. The rates are left empty: the team fills them in and sends the file themselves.
 *  A plain layout until the SPF and Sai templates are supplied. */
export async function GET(req: NextRequest) {
  const me = await currentStaff().catch(() => null);
  if (!me || !canUploadDocs(me.role) || !has(me, "mail")) return NextResponse.json({ error: "Your login cannot make quotations." }, { status: 403 });
  const id = req.nextUrl.searchParams.get("thread") ?? "";
  if (!/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ error: "Bad request" }, { status: 400 });
  const [t] = await serviceQuery<{ subject: string | null; company: string | null; client: string | null; materials: Item[] | null }>(
    `select t.subject, e.name company, p.name client, c.materials from public.mail_threads t
       join public.mailboxes mb on mb.id = t.mailbox_id left join public.entities e on e.id = mb.entity_id
       left join public.parties p on p.id = t.party_id left join public.thread_classification c on c.thread_id = t.id
      where t.id = $1 and lower(mb.address) <> all($2::text[])`, [id, EXCLUDED_ADDRESSES]);
  if (!t) return NextResponse.json({ error: "No such conversation" }, { status: 404 });

  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Quotation");
  ws.columns = [{ width: 8 }, { width: 34 }, { width: 18 }, { width: 22 }, { width: 10 }, { width: 8 }, { width: 14 }, { width: 16 }];
  ws.addRow([t.company ?? ""]).font = { bold: true, size: 14 };
  ws.addRow(["QUOTATION"]).font = { bold: true };
  ws.addRow(["To", t.client ?? ""]);
  ws.addRow(["Subject", t.subject ?? ""]);
  ws.addRow(["Date", new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Kolkata" }).format(new Date())]);
  ws.addRow([]);
  ws.addRow(["No.", "Item", "Grade", "Size", "Qty", "Unit", "Rate", "Amount"]).font = { bold: true };
  const items: Item[] = Array.isArray(t.materials) && t.materials.length ? t.materials : Array.from({ length: 5 }, () => ({}));
  const first = ws.rowCount + 1;
  for (const [i, m] of items.entries()) {
    const n = ws.rowCount + 1;
    const qty = Number(String(m.qty ?? "").replace(/,/g, ""));
    ws.addRow([i + 1, m.item ?? "", m.grade ?? "", m.size ?? "", m.qty && Number.isFinite(qty) ? qty : (m.qty ?? ""), m.unit ?? "", null,
      { formula: `IF(AND(ISNUMBER(E${n}),ISNUMBER(G${n})),E${n}*G${n},"")` }]);
  }
  const last = ws.rowCount;
  ws.addRow(["", "", "", "", "", "", "Total", { formula: `SUM(H${first}:H${last})` }]).font = { bold: true };

  const file = await wb.xlsx.writeBuffer();
  return new NextResponse(new Uint8Array(file as ArrayBuffer), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="quotation-${id.slice(0, 8)}.xlsx"`,
      "Cache-Control": "no-store",
    },
  });
}
