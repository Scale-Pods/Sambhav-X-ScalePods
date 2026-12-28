// The dumping ground: two stores of files. Safe to import anywhere.

export type Store = "mtc" | "other";
export const STORES: [Store, string][] = [["mtc", "Mill test certificates (MTC)"], ["other", "Other files"]];
export const LIBRARY_MAX = 25 * 1024 * 1024;

export const fileHref = (id: string, download = false) => `/api/library/file/${id}${download ? "?download=1" : ""}`;

/** A certificate's grade as people say it: the standard and the grade together ("SA 516 GR 70"), without saying either twice. */
export function gradeOf(d: Record<string, unknown>): string {
  const spec = typeof d.specification === "string" ? d.specification.trim() : "", grade = typeof d.grade === "string" ? d.grade.trim() : "";
  const bare = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (!spec || !grade) return spec || grade;
  if (bare(spec).includes(bare(grade))) return spec;
  return bare(grade).includes(bare(spec)) ? grade : `${spec} ${grade}`;
}
