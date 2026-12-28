import "server-only";
import { q } from "../db";
import { fileHref } from "../library/types";
import { words } from "../library/list";
import { appRef, type ToolCtx } from "./refs";

// The Digital Brain's lookups into the dumping ground (mill test certificates and other stored files). Read-only, as the signed-in person.

const str = (v: unknown, max = 120) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const list = (v: unknown, n: number) => (Array.isArray(v) ? v.slice(0, n).join(", ") : typeof v === "string" ? v : "");

type Found = { id: string; store: string; file_name: string; title: string | null; summary: string | null; read_status: string; details: Record<string, unknown>; added: string };

export async function librarySearch(i: Record<string, unknown>, ctx: ToolCtx) {
  const text = str(i.text);
  const store = i.store === "mtc" || i.store === "other" ? i.store : null;
  const size = Math.max(1, Math.min(12, Number(i.limit) || 8));
  const params: unknown[] = [];
  let where = words(text, params);
  if (store) { params.push(store); where += ` and f.store = $${params.length}`; }
  const docParams: unknown[] = [];
  const inDoc = text.split(/\s+/).map((w) => w.replace(/[^A-Za-z0-9]+/g, "")).filter(Boolean).slice(0, 8)
    .map((w) => { docParams.push(w.toUpperCase()); return `app.norm_text(d.original_filename || ' ' || d.extracted::text) like '%' || $${docParams.length} || '%'`; }).join(" and ") || "true";

  const [rows, counts, reviewed] = await Promise.all([
    q<Found>(`select f.id, f.store, f.file_name, f.title, f.summary, f.read_status, f.details, to_char(f.uploaded_at at time zone 'Asia/Kolkata', 'DD Mon YYYY') as added
                from public.v_library f where ${where} order by f.uploaded_at desc limit ${size}`, params),
    q<{ store: string; n: string }>(`select store, count(*) n from public.v_library group by store`),
    // certificates that were put through Documents rather than the dumping ground
    store === "other" ? Promise.resolve([]) : q<{ id: string; file: string; certificate_no: string | null; mill: string | null; grade: string | null }>(
      `select d.id, d.original_filename as file, d.extracted->>'certificate_no' as certificate_no, d.extracted->>'mill_name' as mill, d.extracted->>'grade' as grade
         from public.documents d where d.extracted->>'family' = 'mtc' and ${inDoc} order by d.created_at desc limit 4`, docParams),
  ]);
  return {
    stored: { mill_test_certificates: Number(counts.find((c) => c.store === "mtc")?.n ?? 0), other_files: Number(counts.find((c) => c.store === "other")?.n ?? 0) },
    files: rows.map((r) => ({
      id: r.id, ref: appRef(ctx, r.file_name, fileHref(r.id)), file: r.file_name, store: r.store === "mtc" ? "mill test certificates" : "other files",
      title: r.title, about: r.summary?.slice(0, 280), added: r.added,
      ...(r.store === "mtc" ? { certificate_no: r.details.certificate_no, mill: r.details.mill_name, grade: r.details.grade || r.details.specification, heat_numbers: list(r.details.heats, 12) } : {}),
      ...(r.read_status === "read" ? {} : { note: "The AI has not read this file, so only its name is known." }),
    })),
    certificates_in_documents: reviewed.map((d) => ({ ref: appRef(ctx, `Certificate ${d.file}`, `/documents/${d.id}`), file: d.file, certificate_no: d.certificate_no, mill: d.mill, grade: d.grade })),
  };
}

export async function libraryFile(i: Record<string, unknown>, ctx: ToolCtx) {
  const id = str(i.id, 40);
  if (!/^[0-9a-f-]{36}$/i.test(id)) return { error: "Give the id of a file from library_search." };
  const [f] = await q<{ id: string; file_name: string; title: string | null; summary: string | null; details: Record<string, unknown>; checks: { message?: string }[]; search_text: string }>(
    `select f.id, f.file_name, f.title, f.summary, f.details, f.checks, f.search_text from public.v_library f where f.id = $1::uuid`, [id]);
  if (!f) return { error: "No such file" };
  // handed over as one piece of text: the item rows of a certificate are longer than a normal lookup result keeps
  return {
    raw: JSON.stringify({
      ref: appRef(ctx, f.file_name, fileHref(f.id)), file: f.file_name, title: f.title, about: f.summary, read_from_the_file: f.details,
      doubts: f.checks.map((c) => c.message).filter(Boolean), start_of_the_files_text: f.search_text.slice(0, 4000),
    }),
  };
}
