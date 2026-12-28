import { randomUUID } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { canUploadDocs, currentStaff } from "@/lib/auth";
import { supabaseServer } from "@/lib/supabase";
import { LIBRARY_MAX } from "@/lib/library/types";

/** Step 1 of putting a file in the dumping ground: a one-time link, so the file goes straight to storage. Step 2 is /finish. */
export async function POST(req: NextRequest) {
  const me = await currentStaff().catch(() => null);
  if (!me) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  if (!canUploadDocs(me.role)) return NextResponse.json({ error: "Your role cannot add files" }, { status: 403 });
  const body = (await req.json().catch(() => null)) as { name?: unknown; size?: unknown } | null;
  const name = typeof body?.name === "string" ? body.name : "";
  const size = typeof body?.size === "number" ? body.size : 0;
  if (!name) return NextResponse.json({ error: "No file was named" }, { status: 400 });
  if (!Number.isFinite(size) || size < 1 || size > LIBRARY_MAX) return NextResponse.json({ error: "The file must be between 1 byte and 25 MB" }, { status: 400 });
  const path = `${new Date().toISOString().slice(0, 7)}/${randomUUID()}-${name.replace(/[^A-Za-z0-9._-]+/g, "_").slice(-80)}`;
  const supabase = await supabaseServer();
  const r = await supabase.storage.from("library").createSignedUploadUrl(path);
  if (r.error || !r.data) return NextResponse.json({ error: "The upload could not be started" }, { status: 500 });
  return NextResponse.json({ path, token: r.data.token });
}
