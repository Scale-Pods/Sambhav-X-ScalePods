import { head, item, num, unitOf, type Line, type Unit } from "./model";

// Reads the items out of an enquiry's own table (the HTML of the mail: in the plain text the rows of a table are lost). Pure code: no AI, no cost.
// Also: the mail without the earlier mails copied under it, and the notes that decide whether we can supply (make, MTC, the client's own number).

const ENT: Record<string, string> = { nbsp: " ", amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", ndash: "–", mdash: "—", rsquo: "'", lsquo: "'", times: "x", deg: "°", Oslash: "Ø", oslash: "ø", plusmn: "±" };
const plain = (s: string) => s.replace(/<[^>]*>/g, " ").replace(/&#(\d+);/g, (_, n: string) => String.fromCodePoint(Math.min(Number(n), 0x10ffff))).replace(/&#x([0-9a-f]+);/gi, (_, n: string) => String.fromCodePoint(Math.min(parseInt(n, 16), 0x10ffff))).replace(/&(\w+);/g, (a, n: string) => ENT[n] ?? a).replace(/\s+/g, " ").trim();

const TRAIL = /<(?:div|blockquote)[^>]*class=["'][^"']*gmail_quote|<blockquote[^>]+type=["']?cite|<(?:div|hr)[^>]*id=["']?(?:divRplyFwdMsg|appendonsend)|<div[^>]*style=["'][^"']*border-top:\s*solid #(?:E1E1E1|B5C4DF)/i;
/** The mail's own part, and whether something was cut off under it. */
export function ownPart(html: string): string { const m = TRAIL.exec(html); return m ? html.slice(0, m.index) : html; }
export function ownText(html: string | null, text: string | null): string {
  const t = html ? ownPart(html).replace(/<(style|script|head)[\s\S]*?<\/\1>/gi, " ").replace(/\s+/g, " ").replace(/<t[dh]\b(?:(?!<t[dh]\b|<table)[\s\S])*?<\/t[dh]>/gi, (c) => c.replace(/<br[^>]*>|<\/(?:p|div|li)>/gi, " ")).replace(/<br[^>]*>|<\/(?:p|div|tr|li|h\d)>/gi, "\n").replace(/<\/t[dh]>/gi, " | ").split("\n").map(plain).filter(Boolean).join("\n") : text ?? "";
  return t.split(/^\s*>|\bOn .{5,120}\bwrote:|-{4,} ?(?:Original|Forwarded) message|^\*?From:\*? .{3,120}$/im)[0].trim();
}

type Role = "sn" | "desc" | "size" | "thk" | "wid" | "len" | "grade" | "qty" | "unit" | "rate" | "weight" | "code" | "other";
function roleOf(h: string): Role {
  const t = h.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  if (/^(s|sr|sl|item|line)?\s?(no|n|num|number)?$|^(serial|sr|sl|item) ?(no|number)?$|^sn$/.test(t)) return "sn";
  if (/\b(rate|price|amount|value)\b/.test(t)) return "rate";
  if (/\b(uom|unit|units)\b/.test(t) && !/\bweight\b/.test(t)) return "unit";
  if (/\b(qty|quantity|qnty|nos|reqd|required|pcs)\b/.test(t)) return "qty";
  if (/\b(weight|wt|kgs?|mt)\b/.test(t)) return "weight";
  if (/\b(moc|grade|spec|specification|material grade|quality|matl|gr|grd|std|standard|asme|astm)\b/.test(t)) return "grade";
  if (/\b(thk|thick|thickness)\b/.test(t)) return "thk";
  if (/\b(width)\b/.test(t)) return "wid";
  if (/\b(length|lg|len)\b/.test(t)) return "len";
  if (/\b(size|sizes|dimension|dimensions|dim)\b/.test(t)) return "size";
  if (/\b(material|item) (code|no|number)\b|\bcode\b/.test(t)) return "code";
  if (/\b(description|desc|item|material|particulars?|product|details)\b/.test(t)) return "desc";
  return "other"; // kept all the same: a column we do not know is written into the item, never dropped
}
const BLANK = /^[\s\-–—_.*]*$/;

/** The rows of a table with merged cells filled in. */
function grid(table: string): string[][] {
  const rows: string[][] = [], carry: Map<number, { left: number; v: string }> = new Map();
  for (const tr of table.match(/<tr[\s\S]*?(?=<tr|<\/table|$)/gi) ?? []) {
    const row: string[] = [];
    const down = () => { for (let c = carry.get(row.length); c && c.left > 0; c = carry.get(row.length)) { c.left--; row.push(c.v); } };
    for (const td of tr.match(/<t[dh]\b[\s\S]*?(?=<t[dh]\b|<\/tr|$)/gi) ?? []) {
      down();
      const v = plain(td), tag = /^<t[dh][^>]*>/i.exec(td)?.[0] ?? "", span = (k: string) => Math.min(Number(new RegExp(`${k}=["']?(\\d+)`, "i").exec(tag)?.[1] ?? 1) || 1, 60);
      const cs = Math.min(span("colspan"), 20), rs = span("rowspan");
      for (let i = 0; i < cs; i++) { if (rs > 1) carry.set(row.length, { left: rs - 1, v }); row.push(i === 0 ? v : ""); }
    }
    down();
    if (row.some(Boolean)) rows.push(row);
  }
  return rows;
}

/** "160", "160 MTR", "2 Nos." -> the number and, when it is written beside it, the unit. */
function qtyOf(s: string): { qty: string; unit: Unit | null } {
  const m = /^\s*([\d,]+(?:\.\d+)?)\s*([A-Za-z.²2\s]*)$/.exec(s);
  return m && num(m[1]) !== null ? { qty: String(num(m[1])), unit: unitOf(m[2]) } : { qty: "", unit: null };
}

export function itemsFromHtml(html: string): Line[] {
  let best: Line[] = [];
  for (const t of html.match(/<table(?:(?!<table)[\s\S])*?<\/table>/gi) ?? []) { const l = fromTable(grid(t)); if (l.length > best.length) best = l; }
  return best;
}
function fromTable(rows: string[][]): Line[] {
  const at = rows.findIndex((r) => { const k = r.map(roleOf); return r.filter(Boolean).length >= 2 && (k.includes("qty") || k.includes("weight")) && k.some((x) => ["desc", "size", "grade", "thk"].includes(x)); });
  if (at < 0) return [];
  const roles = rows[at].map(roleOf), first = (r: Role) => roles.indexOf(r);
  const qtyHead = rows[at][first("qty")] ?? "", weightHead = rows[at][first("weight")] ?? "";
  const got: { heading: string; text: string; qty: string; unit: Unit }[] = [];
  let sized = 0;
  for (const r of rows.slice(at + 1)) {
    const v = (k: Role) => { const i = first(k); return i < 0 ? "" : (r[i] ?? "").trim(); };
    const every = (k: Role) => roles.flatMap((x, i) => (x === k && r[i]?.trim() ? [r[i].trim()] : [])).join(" ");
    if (r.map(roleOf).filter((k, i) => k === roles[i] && k !== "other" && k !== "sn").length >= 3) continue; // the heading row again, further down
    let { qty, unit } = qtyOf(v("qty"));
    unit ??= unitOf(v("unit")) ?? (/kg/i.test(qtyHead) ? "KG" : /\bmt\b|ton/i.test(qtyHead) ? "TON" : /no|pc/i.test(qtyHead) ? "NOS" : /mtr|meter/i.test(qtyHead) ? "MTR" : null);
    if (!qty && first("weight") >= 0) { const w = qtyOf(v("weight")); qty = w.qty; unit = w.unit ?? (/\bmt\b|ton/i.test(weightHead) ? "TON" : "KG"); }
    const desc = every("desc"), grade = every("grade");
    if (r.some((c) => /^\s*(grand |sub |net )?total\b/i.test(c))) continue;
    const dims = [v("thk") && (/mm/i.test(v("thk")) ? v("thk") : `${v("thk")} MM THK`), v("wid"), v("len")].filter(Boolean).join(" X ");
    const size = every("size") || dims;
    // whatever else the client wrote on the line (schedule, ends, make, remarks), with its heading when it is only a number
    const more = roles.flatMap((x, i) => { const c = (r[i] ?? "").trim(), h = rows[at][i] ?? ""; return x === "other" && c && !BLANK.test(c) ? [/^[\d.,]+$/.test(c) && h ? `${h} ${c}` : c] : []; }).join(" ");
    if (!desc && !size && !grade) continue;
    if (!qty && !size) continue;
    if (size) sized++;
    got.push({ heading: size ? [desc, grade].filter(Boolean).join(" ") : "", text: [size || [desc, grade].filter(Boolean).join(" "), more].filter(Boolean).join(" "), qty, unit: unit ?? "NOS" });
  }
  // the same material over several sizes becomes a heading with its sizes below it, as the team writes it; all different: one full line each
  const kinds = new Set(got.map((g) => g.heading)).size;
  const grouped = sized === got.length && got.every((g) => g.heading) && kinds <= Math.max(1, got.length / 2);
  const out: Line[] = [];
  let now = "";
  for (const g of got) {
    if (grouped && g.heading !== now) { out.push(head(g.heading)); now = g.heading; }
    out.push(item(grouped ? `SIZE: ${g.text}` : [g.heading, g.text].filter(Boolean).join(" "), { qty: g.qty, unit: g.unit, per: g.unit }));
  }
  return out;
}

/** The loose conditions of an enquiry, in the client's own words and spelling (never corrected: their system searches for them). */
export function notesOf(text: string): string[] {
  const out: string[] = [];
  for (const raw of text.split(/\n/)) {
    const l = raw.replace(/\s*\|\s*/g, " ").replace(/\s+/g, " ").trim();
    if (l.length < 4 || l.length > 220) continue;
    if (/^(make|note|nb|approved (make|vendor)|remarks?)\s*[-:–]/i.test(l) || /\b(mtc|marking|test certificate|tpi|third party|inspection|ibr|nace|vendor list|delivery (at|required|by))\b/i.test(l)) out.push(l);
  }
  return [...new Set(out)].slice(0, 8);
}
export function clientRefOf(subject: string, text: string): string {
  const m = /\b(?:RFQ|PR|Enquiry|Enq|Inquiry|Tender|Proposal Support|Indent)\s*(?:No\.?|Number|Ref\.?)?\s*[-:_#.]*\s*#?([A-Z0-9][A-Z0-9/_-]*\d[A-Z0-9/_-]{2,})/i.exec(`${subject}\n${text.slice(0, 3000)}`);
  return m ? m[0].replace(/\s+/g, " ").trim().slice(0, 120) : "";
}
