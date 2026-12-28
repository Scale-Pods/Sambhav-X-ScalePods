import "server-only";
import { q } from "@/lib/db";
import type { Store } from "./types";

export type LibraryRow = {
  id: string; store: Store; file_name: string; mime_type: string; read_status: "waiting" | "read" | "failed"; read_error: string | null;
  title: string | null; summary: string | null; details: Record<string, unknown>; added: string; by: string | null;
};

/** Every word typed must be found in the file's name, what the AI read, or the file's own text. Spaces and punctuation do not matter within a word. */
export function words(search: string, params: unknown[]): string {
  const parts = search.split(/\s+/).map((w) => w.replace(/[^A-Za-z0-9]+/g, "")).filter(Boolean).slice(0, 8);
  return parts.map((w) => { params.push(w.toUpperCase()); return `app.norm_text(f.search_text) like '%' || $${params.length} || '%'`; }).join(" and ") || "true";
}

const SHOWN = 200;

export async function libraryList(store: Store, search: string): Promise<{ rows: LibraryRow[]; total: number; counts: Record<Store, number> }> {
  const params: unknown[] = [store];
  const where = `f.store = $1 and ${words(search, params)}`;
  const [rows, [n], all] = await Promise.all([
    q<LibraryRow>(
      `select f.id, f.store, f.file_name, f.mime_type, f.read_status, f.read_error, f.title, f.summary, f.details,
              to_char(f.uploaded_at at time zone 'Asia/Kolkata', 'DD Mon YY') as added, s.full_name as by
         from public.v_library f left join public.staff s on s.id = f.uploaded_by where ${where} order by f.uploaded_at desc limit ${SHOWN}`, params),
    q<{ n: string }>(`select count(*) n from public.v_library f where ${where}`, params),
    q<{ store: Store; n: string }>(`select store, count(*) n from public.v_library group by store`),
  ]);
  return { rows, total: Number(n.n), counts: { mtc: Number(all.find((a) => a.store === "mtc")?.n ?? 0), other: Number(all.find((a) => a.store === "other")?.n ?? 0) } };
}
