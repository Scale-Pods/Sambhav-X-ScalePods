"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { PencilLine, Upload } from "lucide-react";
import { KINDS, type Kind } from "@/lib/pay/kinds";

const box = "w-full rounded-md border border-line bg-field px-2 py-1.5 text-[0.88rem] text-ink";

/** "Upload an invoice" and "Add by hand" above a list on Invoices and payments. */
export function PayAdd({ kind }: { kind: Kind }) {
  const def = KINDS[kind];
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState<"" | "read" | "save">("");
  const [msg, setMsg] = useState<{ good: boolean; text: string } | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [values, setValues] = useState<Record<string, string> | null>(null);
  const [note, setNote] = useState("");

  const close = () => { setValues(null); setFile(null); setNote(""); if (input.current) input.current.value = ""; };

  async function pick(picked: File) {
    setMsg(null); setNote(""); setFile(picked); setValues(null);
    if (!def.reads) return setValues({});
    setBusy("read");
    try {
      const body = new FormData();
      body.set("file", picked);
      body.set("kind", kind);
      const r = (await (await fetch("/api/payments/entry/read", { method: "POST", body })).json()) as { ok: boolean; error?: string; values?: Record<string, string> };
      setValues(r.values ?? {});
      setNote(r.ok ? "Read by AI, so compare every figure with the file." : `${r.error ?? "The file could not be read."} Type the figures in; the file is kept with it.`);
    } catch {
      setValues({}); setNote("The file could not be read just now. Type the figures in; the file is kept with it.");
    } finally {
      setBusy("");
    }
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!values) return;
    setBusy("save"); setMsg(null);
    try {
      const body = new FormData();
      if (file) body.set("file", file);
      body.set("data", JSON.stringify({ ...values, kind }));
      const r = (await (await fetch("/api/payments/entry", { method: "POST", body })).json()) as { ok: boolean; error?: string };
      if (!r.ok) return setMsg({ good: false, text: r.error ?? "It could not be saved." });
      setMsg({ good: true, text: `The ${def.title} is saved. It is in the list below (choose a period that includes its date).` });
      close();
      router.refresh();
    } catch {
      setMsg({ good: false, text: "The save did not reach the server. Please try again." });
    } finally {
      setBusy("");
    }
  }

  const id = `pay-file-${kind}`;
  return (
    <div className="mb-5 rounded-lg border border-line bg-card">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3 sm:px-5">
        <input ref={input} id={id} type="file" className="sr-only" disabled={!!busy} accept=".docx,.xlsx,.pdf,image/jpeg,image/png,image/webp" onChange={(e) => e.target.files?.[0] && pick(e.target.files[0])} />
        <label htmlFor={id} className={"inline-flex cursor-pointer items-center gap-2 rounded-md bg-brand px-4 py-2 text-[0.9rem] font-semibold text-white hover:bg-brand-dark " + (busy ? "pointer-events-none opacity-60" : "")}>
          <Upload className="h-4 w-4" /> {busy === "read" ? "Reading the file…" : def.upload}
        </label>
        <button type="button" disabled={!!busy} className="inline-flex items-center gap-2 rounded-md border border-line px-4 py-2 text-[0.9rem] font-semibold text-ink hover:bg-surface disabled:opacity-60"
          onClick={() => { setMsg(null); setNote(""); setFile(null); setValues({}); }}>
          <PencilLine className="h-4 w-4" /> Add by hand
        </button>
        {msg && <p role="status" className={"w-full text-[0.9rem] font-medium " + (msg.good ? "text-ok" : "text-bad")}>{msg.text}</p>}
      </div>

      {values && (
        <form onSubmit={save} className="border-t border-line px-4 py-4 sm:px-5">
          <p className="mb-3 text-[0.92rem] font-semibold">New {def.title}{file ? ` · ${file.name}` : ""}</p>
          {note && <p className="mb-3 rounded-md bg-warn-soft px-3 py-2 text-[0.86rem] text-warn">{note}</p>}
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
            {def.fields.map((f) => (
              <label key={f.key} className="text-[0.8rem] text-muted">{f.label}{f.required ? " *" : ""}
                {f.type === "company" ? (
                  <select className={box} required={f.required} value={values[f.key] ?? ""} onChange={(e) => setValues({ ...values, [f.key]: e.target.value })}>
                    <option value="">Choose</option><option value="SPF">Sambhav Pipes &amp; Fittings</option><option value="SAI">Sai Steel &amp; Engineering</option>
                  </select>
                ) : (
                  <input className={box} type={f.type === "date" ? "date" : "text"} inputMode={f.type === "number" ? "decimal" : undefined} required={f.required} value={values[f.key] ?? ""} onChange={(e) => setValues({ ...values, [f.key]: e.target.value })} />
                )}
              </label>
            ))}
          </div>
          <div className="mt-3 flex justify-end gap-2">
            <button type="button" className="rounded-md border border-line px-4 py-2 text-[0.9rem] font-medium text-ink hover:bg-surface" onClick={close} disabled={!!busy}>Cancel</button>
            <button type="submit" className="rounded-md bg-brand px-4 py-2 text-[0.9rem] font-semibold text-white hover:bg-brand-dark disabled:opacity-60" disabled={!!busy}>{busy === "save" ? "Saving…" : "Save"}</button>
          </div>
        </form>
      )}
    </div>
  );
}
