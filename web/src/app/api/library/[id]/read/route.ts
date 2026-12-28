import { NextResponse, type NextRequest } from "next/server";
import { revalidatePath } from "next/cache";
import { canUploadDocs, currentStaff } from "@/lib/auth";
import { readLibraryFile } from "@/lib/library/read";

export const maxDuration = 300; // a certificate that needs the second, stronger read takes a while

export async function POST(_req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ ok: false, error: "Bad id" }, { status: 400 });
  const me = await currentStaff().catch(() => null);
  if (!me) return NextResponse.json({ ok: false, error: "Not signed in" }, { status: 401 });
  if (!canUploadDocs(me.role)) return NextResponse.json({ ok: false, error: "Your role cannot read files" }, { status: 403 });
  const r = await readLibraryFile(id);
  revalidatePath("/library", "layout");
  return NextResponse.json(r);
}
