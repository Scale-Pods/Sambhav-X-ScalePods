"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Upload } from "lucide-react";

type Done = { ok: boolean; error?: string; company?: string; period?: string; month?: string; rows?: number; notRead?: string[] };

export function UploadBox() {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ good: boolean; text: string } | null>(null);

  async function send(file: File) {
    setBusy(true);
    setMsg(null);
    try {
      const body = new FormData();
      body.set("file", file);
      const r = (await (await fetch("/api/gst/upload", { method: "POST", body })).json()) as Done;
      if (!r.ok) return setMsg({ good: false, text: r.error ?? "The file could not be read." });
      const skipped = r.notRead?.length ? ` The ${r.notRead.join(", ")} tab has entries that are not shown yet.` : "";
      setMsg({ good: true, text: `${r.month} saved: ${r.rows} invoices and notes.${skipped}` });
      router.replace(`/gst?company=${r.company}&span=m:${r.period}`);
      router.refresh();
    } catch {
      setMsg({ good: false, text: "The upload did not reach the server. Please try again." });
    } finally {
      setBusy(false);
      if (input.current) input.current.value = "";
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-4 sm:px-5">
      <input ref={input} type="file" accept=".xlsx,.xls" className="sr-only" id="gst-file" disabled={busy} onChange={(e) => e.target.files?.[0] && send(e.target.files[0])} />
      <label htmlFor="gst-file" className={"inline-flex cursor-pointer items-center gap-2 rounded-md bg-brand px-4 py-2 text-[0.9rem] font-semibold text-white hover:bg-brand-dark " + (busy ? "pointer-events-none opacity-60" : "")}>
        <Upload className="h-4 w-4" /> {busy ? "Reading the file…" : "Upload GSTR-2B (Excel)"}
      </label>
      <p className="text-[0.85rem] text-muted">The month and company are read from the file. Uploading a month again replaces it.</p>
      {msg && <p role="status" className={"w-full text-[0.9rem] font-medium " + (msg.good ? "text-ok" : "text-bad")}>{msg.text}</p>}
    </div>
  );
}
