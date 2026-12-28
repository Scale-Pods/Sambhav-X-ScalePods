import { NextResponse, type NextRequest } from "next/server";
import { canUploadDocs, currentStaff } from "@/lib/auth";
import { q } from "@/lib/db";
import { supabaseServer } from "@/lib/supabase";

/** Opens a stored file, or downloads it with ?download=1: a short-lived storage link, made only for a signed-in person who may see documents. */
export async function GET(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const me = await currentStaff().catch(() => null);
  if (!me) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  if (!canUploadDocs(me.role)) return NextResponse.json({ error: "Your login cannot open these files" }, { status: 403 });
  const { id } = await ctx.params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ error: "No such file" }, { status: 404 });
  const [f] = await q<{ file_name: string; mime_type: string; storage_path: string }>(`select file_name, mime_type, storage_path from public.library_files where id = $1`, [id]);
  if (!f) return NextResponse.json({ error: "No such file" }, { status: 404 });
  // PDFs and pictures open in the browser; everything else is always saved
  const inline = f.mime_type === "application/pdf" || /^image\/(jpeg|png|webp)$/.test(f.mime_type);
  const download = req.nextUrl.searchParams.get("download") === "1" || !inline;
  const supabase = await supabaseServer();
  const link = await supabase.storage.from("library").createSignedUrl(f.storage_path, 300, download ? { download: f.file_name } : undefined);
  if (link.error || !link.data) return NextResponse.json({ error: "The file could not be opened" }, { status: 500 });
  return NextResponse.redirect(link.data.signedUrl);
}
