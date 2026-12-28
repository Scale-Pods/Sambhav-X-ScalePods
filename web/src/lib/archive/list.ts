import "server-only";
import { q } from "@/lib/db";
import type { ArchiveKind, Section } from "./types";

export const SECTION_KINDS: Record<Section, ArchiveKind[]> = {
  orders: ["order", "trip"],
  payments: ["sales", "purchase", "expense", "receivable", "payable", "gpay", "petty", "brokerage"],
  mill: ["mill_po"],
  documents: ["document"],
  library: ["library"],
};

export type ArchivedRow = { id: string; kind: ArchiveKind; row_key: string; label: string | null; detail: string | null; by: string | null; at: string };
export const ARCHIVE_PAGE = 100;

/** What has been archived in one part of the app, newest first. */
export async function archivedRows(section: Section, search: string, page: number, all = false): Promise<{ rows: ArchivedRow[]; total: number; page: number; pages: number }> {
  const params: unknown[] = [SECTION_KINDS[section]];
  let where = "h.kind = any($1)";
  if (search) {
    params.push(`%${search.replace(/[\\%_]/g, (m) => "\\" + m)}%`);
    where += " and (h.label ilike $2 or h.detail ilike $2)";
  }
  const [{ n }] = await q<{ n: string }>(`select count(*) n from public.pay_hidden h where ${where}`, params);
  const total = Number(n);
  const size = all ? 50000 : ARCHIVE_PAGE;
  const pages = Math.max(1, Math.ceil(total / size));
  const at = all ? 1 : Math.min(page, pages);
  const rows = await q<ArchivedRow>(
    `select h.id, h.kind, h.row_key, h.label, h.detail, s.full_name as by, to_char(h.created_at at time zone 'Asia/Kolkata', 'DD Mon YY, HH12:MI AM') as at
       from public.pay_hidden h left join public.staff s on s.id = h.created_by
      where ${where} order by h.created_at desc, h.label limit ${size} offset ${(at - 1) * size}`, params);
  return { rows, total, page: at, pages };
}
