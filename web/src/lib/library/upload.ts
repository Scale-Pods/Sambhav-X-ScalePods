import { createClient } from "@supabase/supabase-js";
import type { Store } from "./types";

// From the browser: the file goes straight to storage through a one-time link, the app registers it, and then the AI reads it.

export type UploadState = "uploading" | "reading" | "done" | "already" | "stored" | "error";

export async function uploadToLibrary(file: File, store: Store, onState: (s: UploadState, message?: string) => void): Promise<void> {
  const post = async (url: string, body?: unknown) => {
    const r = await fetch(url, { method: "POST", headers: body ? { "Content-Type": "application/json" } : undefined, body: body ? JSON.stringify(body) : undefined });
    return { ok: r.ok, data: (await r.json().catch(() => ({}))) as Record<string, unknown> };
  };
  try {
    onState("uploading");
    const start = await post("/api/library/upload/start", { name: file.name, size: file.size });
    if (!start.ok) return onState("error", String(start.data.error ?? "Upload failed"));
    const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, { auth: { persistSession: false, autoRefreshToken: false } });
    const put = await db.storage.from("library").uploadToSignedUrl(String(start.data.path), String(start.data.token), file, { contentType: file.type || "application/octet-stream" });
    if (put.error) return onState("error", "The file could not be sent. Try again.");
    const done = await post("/api/library/upload/finish", { path: start.data.path, name: file.name, store });
    if (!done.ok) return onState("error", String(done.data.error ?? "Upload failed"));
    if (done.data.already) return onState("already", "This exact file is already in this store.");
    onState("reading");
    const read = await post(`/api/library/${String(done.data.id)}/read`);
    if (read.ok && read.data.ok) return onState("done");
    onState("stored", String(read.data.error ?? "Stored, but not read yet. Press Read again."));
  } catch {
    onState("error", "The connection dropped. Try again.");
  }
}
