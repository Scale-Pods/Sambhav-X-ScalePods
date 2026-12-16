import { NextResponse, type NextRequest } from "next/server";
import { canExport, currentStaff } from "@/lib/auth";
import { q } from "@/lib/db";

/** The GSTR-2B file exactly as it was uploaded. Downloads are for the owner and administrators, like every export. */
export async function GET(_req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const me = await currentStaff().catch(() => null);
  if (!me) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  if (!canExport(me.role)) return NextResponse.json({ error: "Only the owner or an administrator can download data" }, { status: 403 });
  const { id } = await ctx.params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ error: "No such file" }, { status: 404 });
  const [f] = await q<{ file_name: string; file_bytes: Buffer }>(`select file_name, file_bytes from public.gst_return_files where id = $1`, [id]);
  if (!f?.file_bytes) return NextResponse.json({ error: "No such file" }, { status: 404 });
  const name = f.file_name.replace(/[^A-Za-z0-9._ ()-]+/g, "_");
  return new NextResponse(new Uint8Array(f.file_bytes), {
    headers: { "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "Content-Disposition": `attachment; filename="${name}"`, "Cache-Control": "no-store" },
  });
}
