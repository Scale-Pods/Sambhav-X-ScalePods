"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { FileUp } from "lucide-react";
import { uploadToLibrary, type UploadState } from "@/lib/library/upload";
import type { Store } from "@/lib/library/types";

type Item = { key: string; name: string; state: UploadState | "waiting"; msg?: string };
const LABEL: Record<Item["state"], string> = {
  waiting: "Waiting", uploading: "Uploading…", reading: "The AI is reading it…", done: "Stored and read", already: "Already there", stored: "Stored, not read", error: "Failed",
};

/** Drop files here: they are stored in this store and the AI reads each one. */
export function DropBox({ store }: { store: Store }) {
  const router = useRouter();
  const [items, setItems] = useState<Item[]>([]);
  const [over, setOver] = useState(false);
  const pick = useRef<HTMLInputElement>(null);
  const patch = (key: string, p: Partial<Item>) => setItems((xs) => xs.map((x) => (x.key === key ? { ...x, ...p } : x)));

  async function add(list: FileList | null) {
    if (!list || list.length === 0) return;
    const files = Array.from(list).slice(0, 40);
    const fresh: Item[] = files.map((f, i) => ({ key: `${Date.now()}-${i}-${f.name}`, name: f.name, state: "waiting" }));
    setItems((xs) => [...fresh, ...xs]);
    if (pick.current) pick.current.value = "";
    let next = 0; // two at a time: the reading takes a while and the screen should stay calm
    const worker = async () => {
      while (next < files.length) {
        const i = next++;
        await uploadToLibrary(files[i], store, (state, msg) => patch(fresh[i].key, { state, msg }));
        router.refresh();
      }
    };
    await Promise.all([worker(), worker()]);
  }

  return (
    <div>
      <div onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={(e) => { e.preventDefault(); setOver(false); add(e.dataTransfer.files); }}
        className={"flex flex-col items-center gap-3 rounded-lg border-2 border-dashed px-6 py-7 text-center transition-colors " + (over ? "border-brand bg-info-soft" : "border-line bg-card")}>
        <p className="text-[0.97rem] font-semibold">{store === "mtc" ? "Drop mill test certificates here, or choose them" : "Drop any file here, or choose it"}</p>
        <p className="max-w-xl text-[0.88rem] text-muted">{store === "mtc" ? "PDF or photo. The AI reads the certificate number, mill, grade and heat numbers, so you can ask the Digital Brain for it by any of them." : "PDF, photo, Word, Excel, PowerPoint, CSV, text or any other file."} Up to 25 MB each.</p>
        <button type="button" onClick={() => pick.current?.click()} className="inline-flex items-center gap-2 rounded-lg bg-brand px-4 py-2 text-sm font-medium text-white hover:bg-brand-dark"><FileUp className="h-4 w-4" />Choose files</button>
        <input ref={pick} type="file" multiple className="hidden" onChange={(e) => add(e.target.files)} />
      </div>
      {items.length > 0 && (
        <ul className="mt-3 divide-y divide-line rounded-lg border border-line bg-card">
          {items.map((i) => (
            <li key={i.key} className="flex flex-wrap items-baseline gap-x-3 px-4 py-2 text-[0.88rem]">
              <span className="min-w-0 flex-1 font-medium [overflow-wrap:anywhere]">{i.name}</span>
              <span className={i.state === "error" ? "font-semibold text-bad" : i.state === "done" ? "font-semibold text-ok" : "text-muted"}>{LABEL[i.state]}</span>
              {i.msg && <span className="w-full text-[0.82rem] text-muted">{i.msg}</span>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
