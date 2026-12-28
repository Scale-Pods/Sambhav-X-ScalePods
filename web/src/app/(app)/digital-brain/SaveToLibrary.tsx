"use client";

import { useState } from "react";
import Link from "next/link";
import { FolderArchive } from "lucide-react";
import { uploadToLibrary, type UploadState } from "@/lib/library/upload";
import type { Store } from "@/lib/library/types";

const LABEL: Record<UploadState, string> = { uploading: "uploading…", reading: "the AI is reading it…", done: "stored and read", already: "already there", stored: "stored, not read", error: "failed" };

/** Keeps the files attached to a chat in the dumping ground, so they can be asked about and handed back later. */
export function SaveToLibrary({ files }: { files: File[] }) {
  const [status, setStatus] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  async function save(store: Store) {
    setBusy(true);
    for (const f of files) {
      await uploadToLibrary(f, store, (s, msg) => setStatus((all) => ({ ...all, [f.name]: LABEL[s] + (msg && s !== "done" ? ` (${msg})` : "") })));
    }
    setBusy(false);
  }

  const button = "rounded-md border border-line bg-card px-2 py-0.5 font-semibold text-ink hover:bg-surface disabled:opacity-60";
  return (
    <div className="flex flex-wrap items-center gap-2 px-1 pb-1 text-[0.78rem] text-muted">
      <span className="inline-flex items-center gap-1"><FolderArchive className="h-3.5 w-3.5" /> Keep in the dumping ground:</span>
      <button type="button" disabled={busy} className={button} onClick={() => save("mtc")}>as MTC</button>
      <button type="button" disabled={busy} className={button} onClick={() => save("other")}>as other file</button>
      {files.map((f) => status[f.name] && <span key={f.name} role="status" className="w-full">{f.name}: {status[f.name]}</span>)}
      {Object.keys(status).length > 0 && !busy && <Link href="/library" className="font-semibold text-brand hover:underline">Open the dumping ground</Link>}
    </div>
  );
}
