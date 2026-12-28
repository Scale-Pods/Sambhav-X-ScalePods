// The dumping ground: two stores of files. Safe to import anywhere.

export type Store = "mtc" | "other";
export const STORES: [Store, string][] = [["mtc", "Mill test certificates (MTC)"], ["other", "Other files"]];
export const LIBRARY_MAX = 25 * 1024 * 1024;

export const fileHref = (id: string, download = false) => `/api/library/file/${id}${download ? "?download=1" : ""}`;
