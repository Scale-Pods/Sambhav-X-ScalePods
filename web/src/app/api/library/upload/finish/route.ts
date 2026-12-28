import { createHash } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { revalidatePath } from "next/cache";
import { canUploadDocs, currentStaff } from "@/lib/auth";
import { call, userMessage } from "@/lib/db";
import { supabaseServer } from "@/lib/supabase";
import { sniffType } from "@/lib/docreader/sniff";
import { DOC_PATH } from "@/lib/docupload";
import { LIBRARY_MAX } from "@/lib/library/types";

// the type is worked out here, never taken from the browser: from the first bytes for PDFs and pictures, else from the ending of the name
const BY_NAME: Record<string, string> = {
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", xls: "application/vnd.ms-excel", csv: "text/csv", txt: "text/plain",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", doc: "application/msword",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation", zip: "application/zip", eml: "message/rfc822",
};

/** Step 2: the file is in storage. Check it, spot a copy, and register it in its store. */
export async function POST(req: NextRequest) {
  const me = await currentStaff().catch(() => null);
  if (!me) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  if (!canUploadDocs(me.role)) return NextResponse.json({ error: "Your role cannot add files" }, { status: 403 });
  const body = (await req.json().catch(() => null)) as { path?: unknown; name?: unknown; store?: unknown } | null;
  const path = typeof body?.path === "string" ? body.path : "";
  const name = typeof body?.name === "string" && body.name ? body.name : "file";
  const store = body?.store === "mtc" ? "mtc" : body?.store === "other" ? "other" : null;
  if (!store || !DOC_PATH.test(path)) return NextResponse.json({ error: "Unexpected request" }, { status: 400 });

  const supabase = await supabaseServer();
  const drop = async () => { await supabase.storage.from("library").remove([path]).catch(() => {}); };
  try {
    const dl = await supabase.storage.from("library").download(path);
    if (dl.error || !dl.data) return NextResponse.json({ error: "The file did not arrive. Please try again." }, { status: 400 });
    const bytes = Buffer.from(await dl.data.arrayBuffer());
    if (bytes.length < 1 || bytes.length > LIBRARY_MAX) { await drop(); return NextResponse.json({ error: "The file must be between 1 byte and 25 MB" }, { status: 400 }); }
    const mime = sniffType(bytes) ?? BY_NAME[name.split(".").pop()?.toLowerCase() ?? ""] ?? "application/octet-stream";
    const sha = createHash("sha256").update(bytes).digest("hex");
    const [r] = await call<{ id: string; already: boolean }>(`select * from public.add_library_file($1, $2, $3, $4, $5, $6)`, [store, name, mime, bytes.length, sha, path]);
    if (r.already) await drop();
    revalidatePath("/library", "layout");
    return NextResponse.json({ id: r.id, already: r.already });
  } catch (e) {
    await drop();
    return NextResponse.json({ error: userMessage(e) }, { status: 500 });
  }
}
