"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

/** For a file the AI has not read, or read badly. */
export function ReadAgain({ id, label }: { id: string; label: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  return (
    <span className="inline-flex flex-col items-start">
      <button type="button" disabled={busy} className="whitespace-nowrap text-[0.82rem] font-medium text-muted hover:text-ink hover:underline disabled:opacity-60"
        onClick={async () => {
          setBusy(true); setError("");
          const r = (await fetch(`/api/library/${id}/read`, { method: "POST" }).then((x) => x.json()).catch(() => ({ ok: false, error: "It did not reach the server." }))) as { ok: boolean; error?: string };
          if (!r.ok) setError(r.error ?? "It could not be read.");
          setBusy(false);
          router.refresh();
        }}>
        {busy ? "Reading…" : label}
      </button>
      {error && <span role="status" className="max-w-[14rem] text-[0.76rem] text-bad">{error}</span>}
    </span>
  );
}
