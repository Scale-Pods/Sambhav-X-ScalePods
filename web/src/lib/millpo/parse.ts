// Reads our own purchase orders to the mill (the SPF / Sai template). No database and no "server-only" here, so it can be run on its own.
// The input is the document as a list of pieces of text in reading order: one per paragraph, table cell or line.

export type PoLine = { grade: string; thickness_mm: number | null; width_mm: number | null; length_mm: number | null; tonnes: number | null; rate_per_t: number | null };
export type PoDraft = {
  po_no: string;
  po_date: string;            // yyyy-mm-dd, or ""
  company: "SPF" | "SAI" | "";
  mill: string;
  so_no: string;
  lines: PoLine[];
  warnings: string[];
};

const COMPANY_GSTIN: Record<string, "SPF" | "SAI"> = { "27ACOFS1064L1ZN": "SPF", "27ADLFS6197C1ZN": "SAI" };
const SIZE = /(?:size\s*[:\-]?\s*)?(\d+(?:\.\d+)?)\s*(?:mm)?\s*(?:thk\.?)?\s*[x×*]\s*(\d{3,5})\s*(?:mm)?\s*[x×*]\s*(\d{3,5})\s*(?:mm)?/i;
const GRADE = /plate|sa\s*-?\s*\d{3}|a\s?\d{3}|astm|\bgr\.?\s*\d|16\s*m[o0]\s*3|\be\s?\d{3}|\bs\s?\d{3}|hardox|rockstar|quard|chequer|corten|is\s*:?\s*2062|sailma/i;
const NUMBER = /^(?:rs\.?|₹)?\s*(\d[\d,]*(?:\.\d+)?)\s*(?:\/-)?\s*(?:mt|tons?|tonnes?)?$/i;

const num = (s: string) => Number(s.replace(/,/g, ""));
const tidy = (s: string) => s.replace(/\s+/g, " ").trim();

export function checkDraft(d: PoDraft, statedTotal?: number | null): string[] {
  const w: string[] = [];
  if (!d.po_no) w.push("The PO number was not found. Type it in.");
  if (!d.po_date) w.push("The PO date was not found.");
  if (!d.company) w.push("It is not clear which company placed the order. Choose SPF or Sai.");
  if (d.lines.length === 0) w.push("No size lines were found. Add them by hand, or try a clearer file.");
  else {
    if (d.lines.some((l) => !l.tonnes || !l.thickness_mm)) w.push("Some lines are missing a thickness or a quantity.");
    const sum = d.lines.reduce((a, l) => a + (l.tonnes ?? 0), 0);
    if (statedTotal && Math.abs(statedTotal - sum) > 0.01) w.push(`The lines add up to ${sum.toFixed(2)} MT but the document's total says ${statedTotal.toFixed(2)} MT. Check the quantities.`);
  }
  return w;
}

export function parsePo(tokens: string[]): PoDraft {
  const t = tokens.map((x) => x.replace(/ /g, " ").trim()).filter(Boolean);
  const all = t.join("\n");

  const po = all.match(/(?:reference|\bref\b\.?|\bp\.?\s?o\.?\s*(?:no|number)\b\.?)\s*[:\-#]?\s*([A-Z0-9][A-Z0-9/\-.]{1,40}[A-Z0-9])/i)?.[1] ?? "";
  const dm = all.match(/\bdated?\s*[:\-]?\s*(\d{1,2})\s*[.\-/]\s*(\d{1,2})\s*[.\-/]\s*(\d{4}|\d{2})\b/i);
  const po_date = dm && +dm[2] >= 1 && +dm[2] <= 12 && +dm[1] >= 1 && +dm[1] <= 31 ? `${dm[3].length === 2 ? "20" + dm[3] : dm[3]}-${dm[2].padStart(2, "0")}-${dm[1].padStart(2, "0")}` : "";

  // who it is addressed to: the line after "To,"
  const to = t.findIndex((x) => /^to\s*[,:]?$/i.test(x));
  const mill = tidy((to >= 0 ? (t[to + 1] ?? "") : (all.match(/m\/s\.?\s*(evonith[^\n,]*)/i)?.[1] ?? "")).replace(/^m\/s\.?\s*/i, "")).slice(0, 120);

  const gstin = Object.keys(COMPANY_GSTIN).find((g) => all.toUpperCase().includes(g));
  const company = gstin ? COMPANY_GSTIN[gstin]
    : /^SPF\b/i.test(po) ? "SPF" : /^(SSE|SAI)\b/i.test(po) ? "SAI"
    : /sambhav\s+pipes/i.test(all) ? "SPF" : /sai\s+steel/i.test(all) ? "SAI" : "";

  const lines: PoLine[] = [];
  let grade = "", lastUsed = -1;
  for (let i = 0; i < t.length; i++) {
    const size = t[i].match(SIZE);
    if (!size) {
      if (GRADE.test(t[i]) && t[i].length <= 90 && !NUMBER.test(t[i]) && !/description|certificate|mtc|terms/i.test(t[i])) grade = tidy(t[i]);
      continue;
    }
    const before = tidy(t[i].slice(0, size.index).replace(/^\d{1,3}[.)]?\s+/, ""));
    if (before && GRADE.test(before)) grade = before;
    // quantity then rate: the numbers after the size, in the same piece of text or in the cells that follow
    const found: { v: number; at: number }[] = [...t[i].slice((size.index ?? 0) + size[0].length).matchAll(/\d[\d,]*(?:\.\d+)?/g)].map((m) => ({ v: num(m[0]), at: i }));
    for (let j = i + 1; found.length < 2 && j < t.length; j++) {
      const n = t[j].match(NUMBER);
      if (!n) break;
      found.push({ v: num(n[1]), at: j });
    }
    const tonnes = found[0] && found[0].v > 0 && found[0].v < 5000 ? found[0] : undefined;
    const rate = found[1] && found[1].v >= 1000 ? found[1] : undefined; // a small second number is the next row's serial number
    lines.push({ grade, thickness_mm: num(size[1]), width_mm: num(size[2]), length_mm: num(size[3]), tonnes: tonnes?.v ?? null, rate_per_t: rate?.v ?? null });
    lastUsed = rate?.at ?? tonnes?.at ?? i;
  }

  // the total printed under the last line, to check the quantities against
  const max = Math.max(0, ...lines.map((l) => l.tonnes ?? 0));
  const total = lastUsed < 0 ? undefined : t.slice(lastUsed + 1, lastUsed + 5).map((x) => x.match(/^(?:total\s*[:\-]?\s*)?(\d[\d,]*(?:\.\d+)?)$/i)?.[1]).find((x) => x && num(x) >= max);

  const draft: PoDraft = { po_no: po.toUpperCase(), po_date, company, mill, so_no: "", lines, warnings: [] };
  draft.warnings = checkDraft(draft, total ? num(total) : null);
  return draft;
}
