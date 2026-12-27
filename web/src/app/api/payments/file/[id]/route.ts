import { NextResponse, type NextRequest } from "next/server";
import { canSeeBusiness, currentStaff } from "@/lib/auth";
import { q } from "@/lib/db";

/** The bill attached to an entry, shown in the browser. Staff logins, like the bill links that come from the sheets. */
export async function GET(_req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const me = await currentStaff().catch(() => null);
  if (!me) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  if (!canSeeBusiness(me.role)) return NextResponse.json({ error: "Staff logins only" }, { status: 403 });
  const { id } = await ctx.params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ error: "No such file" }, { status: 404 });
  const [f] = await q<{ file_name: string | null; file_mime: string; file_bytes: Buffer }>(`select file_name, file_mime, file_bytes from public.pay_entries where id = $1`, [id]);
  if (!f?.file_name) return NextResponse.json({ error: "No such file" }, { status: 404 });
  const name = f.file_name.replace(/[^A-Za-z0-9._ ()-]+/g, "_");
  // PDFs and pictures open in the browser; Word and Excel are saved
  const inline = f.file_mime === "application/pdf" || f.file_mime.startsWith("image/");
  return new NextResponse(new Uint8Array(f.file_bytes), {
    headers: { "Content-Type": f.file_mime, "Content-Disposition": `${inline ? "inline" : "attachment"}; filename="${name}"`, "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" },
  });
}
