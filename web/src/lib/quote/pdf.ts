import "server-only";
import * as mupdf from "mupdf";
import { COMPANY, PER, PLURAL, amountOf, cleanNo, dmy, money, num, qtyText, refOf, totalIsWhole, totalOf, type Line, type Quote } from "./model";

// The quotation as a PDF, drawn from the same data as the screen, in the layout each company sends today: the letterhead, the reference line, the customer,
// the table, the terms, the stamp and the footer in one frame. A long list goes on annexure pages behind a one-page letter, as the team does by hand.

/** The letterhead pictures of a company (kept in the database, not in the code: the repository is public and the stamp is not). */
export type Pictures = { header: Buffer | null; footer: Buffer | null; stamp: Buffer | null };

const W = 595, H = 842, L = 40, R = 555, TOP = 30, BOTTOM = 812;
type Rgb = [number, number, number];
const BLACK: Rgb = [0, 0, 0], RED: Rgb = [0.9, 0.05, 0.05], BLUE: Rgb = [0.12, 0.3, 0.55], TEAL: Rgb = [0.05, 0.45, 0.5];
const f = (n: number) => Number(n.toFixed(2)).toString();

class Pen {
  private doc = new mupdf.PDFDocument();
  private fonts = [new mupdf.Font("Helvetica"), new mupdf.Font("Helvetica-Bold")];
  private refs = this.fonts.map((x) => this.doc.addFont(x));
  private pics = new Map<Buffer, { name: string; ref: mupdf.PDFObject }>();
  private out: string[] = [];
  private pages = 0;

  private glyphs(s: string, bold: boolean): { gid: number; w: number; rupee: boolean }[] {
    const font = this.fonts[bold ? 1 : 0];
    return [...s].map((ch) => {
      if (ch === "₹") return { gid: 0, w: 0.6, rupee: true };
      let g = font.encodeCharacter(ch.codePointAt(0)!);
      if (!g) g = font.encodeCharacter(({ "≥": ">", "≤": "<", "\u00a0": " ", "\u2011": "-" } as Record<string, string>)[ch]?.codePointAt(0) ?? ch.normalize("NFKD").codePointAt(0)!);
      if (!g) g = font.encodeCharacter(63);
      return { gid: g, w: font.advanceGlyph(g), rupee: false };
    });
  }
  width(s: string, size: number, bold = false) { return this.glyphs(s, bold).reduce((a, g) => a + g.w, 0) * size; }
  /** y is the baseline, measured from the top of the page. */
  text(s: string, x: number, y: number, size: number, o: { bold?: boolean; color?: Rgb; align?: "left" | "center" | "right"; to?: number; underline?: boolean } = {}) {
    const bold = o.bold ?? false, gs = this.glyphs(s, bold), w = gs.reduce((a, g) => a + g.w, 0) * size, c = (o.color ?? BLACK).map(f).join(" ");
    let at = o.align === "right" ? (o.to ?? x) - w : o.align === "center" ? (x + (o.to ?? x) - w) / 2 : x;
    if (o.underline) this.line(at, y + 1.6, at + w, y + 1.6, 0.7, o.color);
    let run = "", from = at;
    const flush = () => { if (run) this.out.push(`BT ${c} rg /F${bold ? 1 : 0} ${f(size)} Tf ${f(from)} ${f(H - y)} Td <${run}> Tj ET`); run = ""; };
    for (const g of gs) {
      if (g.rupee) { // the font has no rupee sign: two bars, the bowl and the leg
        flush();
        const X = (u: number) => f(at + u * size), Y = (v: number) => f(H - y + v * size);
        this.out.push(`q ${c} RG ${f(size * (bold ? 0.09 : 0.06))} w ${X(0.05)} ${Y(0.69)} m ${X(0.52)} ${Y(0.69)} l S ${X(0.05)} ${Y(0.52)} m ${X(0.52)} ${Y(0.52)} l S ${X(0.05)} ${Y(0.69)} m ${X(0.2)} ${Y(0.69)} l ${X(0.42)} ${Y(0.69)} ${X(0.42)} ${Y(0.35)} ${X(0.2)} ${Y(0.35)} c ${X(0.05)} ${Y(0.35)} l ${X(0.38)} ${Y(0)} l S Q`);
        at += g.w * size; from = at; continue;
      }
      if (!run) from = at;
      run += g.gid.toString(16).padStart(4, "0"); at += g.w * size;
    }
    flush();
  }
  line(x1: number, y1: number, x2: number, y2: number, w = 0.9, color: Rgb = BLACK) { this.out.push(`q ${color.map(f).join(" ")} RG ${f(w)} w ${f(x1)} ${f(H - y1)} m ${f(x2)} ${f(H - y2)} l S Q`); }
  fill(x: number, y: number, w: number, h: number, c: Rgb) { this.out.push(`q ${c.map(f).join(" ")} rg ${f(x)} ${f(H - y - h)} ${f(w)} ${f(h)} re f Q`); }
  picture(b: Buffer, x: number, y: number, w: number, h: number) {
    let p = this.pics.get(b);
    if (!p) { p = { name: `P${this.pics.size}`, ref: this.doc.addImage(new mupdf.Image(b)) }; this.pics.set(b, p); }
    this.out.push(`q ${f(w)} 0 0 ${f(h)} ${f(x)} ${f(H - y - h)} cm /${p.name} Do Q`);
  }
  /** Words onto lines no wider than w; a word longer than the line is cut. */
  wrap(s: string, w: number, size: number, bold = false): string[] {
    const out: string[] = [];
    let cur = "";
    for (let word of s.split(/\s+/).filter(Boolean)) {
      if (cur && this.width(`${cur} ${word}`, size, bold) <= w) { cur += ` ${word}`; continue; }
      if (cur) { out.push(cur); cur = ""; }
      while (this.width(word, size, bold) > w && word.length > 1) { let n = word.length; while (n > 1 && this.width(word.slice(0, n), size, bold) > w) n--; out.push(word.slice(0, n)); word = word.slice(n); }
      cur = word;
    }
    if (cur) out.push(cur);
    return out.length ? out : [""];
  }
  endPage() {
    const d = this.doc, res = d.newDictionary(), fonts = d.newDictionary(), xo = d.newDictionary();
    this.refs.forEach((r, i) => fonts.put(`F${i}`, r));
    for (const p of this.pics.values()) xo.put(p.name, p.ref);
    res.put("Font", fonts); res.put("XObject", xo);
    d.insertPage(-1, d.addPage([0, 0, W, H], 0, d.addObject(res), this.out.join("\n")));
    this.out = []; this.pages++;
  }
  save(title: string, author: string): Buffer {
    this.doc.setMetaData("info:Title", title); this.doc.setMetaData("info:Author", author);
    return Buffer.from(this.doc.saveToBuffer("compress").asUint8Array());
  }
}

type Look = { size: number; row: number; term: number };
const LOOKS: Look[] = [{ size: 9, row: 18, term: 17 }, { size: 9, row: 16, term: 15 }, { size: 8.5, row: 14.5, term: 13 }, { size: 8, row: 13, term: 11.5 }];

type Cols = { x: number[]; labels: string[]; total: boolean; units: boolean };
function columns(q: Quote, x0: number, x1: number): Cols {
  const items = q.lines.filter((l) => l.kind === "item");
  const units = new Set(items.filter((l) => l.qty.trim()).map((l) => l.unit)); // one unit: it goes in the heading, as in "QTY (KGS)"; several: beside each quantity
  const total = q.showTotal && items.some((l) => amountOf(l) !== null);
  const w = total ? [30, 0, 74, 72, 56, 84] : [36, 0, 82, 78, 66];
  w[1] = x1 - x0 - w.reduce((a, b) => a + b, 0);
  const x = [x0]; w.forEach((v) => x.push(x[x.length - 1] + v));
  const one = units.size === 1 ? [...units][0] : null;
  return { x, labels: ["SR NO", "DESCRIPTION", one ? `QTY (${PLURAL[one]})` : "QTY", "RATE RS", "UNIT", ...(total ? [q.company === "SPF" ? "TOTAL" : "AMOUNT"] : [])], total, units: units.size > 1 };
}

function rowHeight(p: Pen, l: Line, c: Cols, k: Look) { return Math.max(k.row, p.wrap(l.text, c.x[2] - c.x[1] - 6, k.size, l.kind === "head").length * (k.size + 2.5) + k.row - k.size - 2.5); }

/** The table from y down. Returns where it ends. `lines` may be a part of the list (annexure pages); the numbering goes on. */
function table(p: Pen, q: Quote, lines: Line[], c: Cols, y: number, k: Look, o: { first: number; letter: number; last: boolean }): { y: number; next: number; letter: number } {
  const sai = q.company === "SAI", hh = k.row + 4, right = c.x[c.x.length - 1];
  if (sai) p.fill(c.x[0], y, right - c.x[0], hh, [0.72, 0.8, 0.9]);
  c.labels.forEach((t, i) => p.text(t, c.x[i], y + hh / 2 + k.size * 0.36, i === 0 ? k.size - 1.5 : k.size, { bold: true, align: "center", to: c.x[i + 1] }));
  const top = y;
  p.line(c.x[0], y, right, y); y += hh; p.line(c.x[0], y, right, y);
  let n = o.first, letter = o.letter;
  for (const l of lines) {
    const bold = l.kind === "head", h = rowHeight(p, l, c, k), tx = p.wrap(l.text, c.x[2] - c.x[1] - 6, k.size, bold), base = y + k.row / 2 + k.size * 0.36;
    tx.forEach((t, i) => p.text(t, c.x[1] + 3, base + i * (k.size + 2.5), k.size, { bold }));
    if (bold) { if (!sai) p.text(String.fromCharCode(65 + (letter++ % 26)), c.x[0], base, k.size, { bold, align: "center", to: c.x[1] }); }
    else {
      p.text(String(n++), c.x[0], base, k.size, { align: "center", to: c.x[1] });
      if (l.qty.trim()) p.text(qtyText(l.qty) + (c.units ? ` ${l.unit}` : ""), c.x[2], base, k.size, { align: "right", to: c.x[3] - 4 });
      if (l.regret) p.text("REGRET", c.x[3], base, k.size, { color: RED, align: "center", to: c.x[4] });
      else {
        const r = num(l.rate);
        if (r !== null) { p.text(`₹ ${money(r)}`, c.x[3], base, k.size, { align: "right", to: c.x[4] - 4 }); p.text(PER[l.per], c.x[4], base, k.size, { align: "center", to: c.x[5] }); }
        const a = amountOf(l);
        if (c.total && a !== null) p.text(`₹ ${money(a)}`, c.x[5], base, k.size, { align: "right", to: c.x[6] - 3 });
      }
    }
    y += h;
    if (!sai) p.line(c.x[0], y, right, y);
  }
  if (sai) p.line(c.x[0], y, right, y);
  for (const x of c.x) p.line(x, top, x, y);
  if (o.last && c.total && totalIsWhole(q.lines)) {
    p.text(sai ? "BASIC TOTAL" : "BASIC TOTAL RS.", c.x[3], y + k.row / 2 + k.size * 0.36, k.size, { bold: true, color: RED, align: "center", to: c.x[5] });
    p.text(`₹ ${money(totalOf(q.lines))}`, c.x[5], y + k.row / 2 + k.size * 0.36, k.size, { bold: true, color: RED, align: "right", to: c.x[6] - 3 });
    for (const x of [c.x[3], c.x[5], c.x[6]]) p.line(x, y, x, y + k.row);
    y += k.row; p.line(c.x[3], y, right, y);
  }
  return { y, next: n, letter };
}
const totalHeight = (q: Quote, c: Cols, k: Look) => (c.total && totalIsWhole(q.lines) ? k.row : 0);

function banner(p: Pen, q: Quote, pics: Pictures): number {
  const h = 61;
  if (pics.header) { p.picture(pics.header, L + 1, TOP + 1, R - L - 2, h - 2); return TOP + h; }
  p.text(COMPANY[q.company].name + (q.company === "SAI" ? " Co." : ""), L, TOP + 32, 22, { bold: true, color: q.company === "SAI" ? TEAL : BLUE, align: "center", to: R });
  p.text(`(An ISO 9001:${q.company === "SAI" ? "2008" : "2015"} Certified Company)`, L, TOP + 47, 8.5, { align: "center", to: R });
  return TOP + h;
}
const FOOT = 44;
function foot(p: Pen, q: Quote, pics: Pictures, y: number) {
  if (pics.footer) { p.picture(pics.footer, L + 1, y + 1, R - L - 2, FOOT - 2); return; }
  const t = q.company === "SAI" ? ["Office No. 10, 2nd Floor, 23 Bhansali Bldg, 3rd Panjarapole Lane, Gulalwadi, Mumbai - 400 004.", "022-66362779   |   saisteelengg@gmail.com   |   www.saisteel.co.in"]
    : ["902, 9th Floor, Prasad Chambers, Tata Road No.2, Near Roxy Cinema, Opera House, Girgaon, Mumbai - 400004.", "+91 22 6651 8740  |  +91 22 6749 6061  |  sambhavpipes@gmail.com  |  www.sambhavpipes.com"];
  t.forEach((s, i) => p.text(s, L, y + 18 + i * 13, 8.5, { align: "center", to: R }));
}

/** The letter down to the table. `draw` false only measures. */
function opening(p: Pen, q: Quote, y: number): number {
  const x = L + 3;
  if (q.company === "SAI") {
    p.line(L, y, R, y); p.text(`Ref No. ${refOf(q)}`, x, y + 11, 9.5); p.text(`Date : ${dmy(q.date)}`, L, y + 11, 9.5, { align: "right", to: R - 60 }); y += 15; p.line(L, y, R, y); y += 8; p.line(L, y, R, y); y += 12;
    if (q.attn) { p.text(`Kind Attn:- ${q.attn}`, x, y, 9.5, { bold: true }); y += 13; }
    p.text(`M/s. ${q.party.replace(/^M\/s\.?\s*/i, "")}`, x, y, 9.5, { bold: true }); y += 13;
    for (const a of q.address.split("\n").filter(Boolean).flatMap((s) => p.wrap(s, R - L - 20, 9.5))) { p.text(a, x, y, 9.5); y += 13; }
    if (q.email || q.phone || q.clientRef) y += 5;
    if (q.email) { p.text(`Email: ${q.email}`, x, y, 9.5, { bold: true }); y += 13; }
    if (q.phone) { p.text(`PHN NO - ${q.phone}`, x, y, 9.5, { bold: true }); y += 13; }
    if (q.clientRef) { p.text(`Your Ref: ${q.clientRef}`, x, y, 9.5); y += 13; }
    return y;
  }
  p.line(L, y, R, y); p.text("QUOTATION", L, y + 14, 14, { bold: true, color: RED, align: "center", to: R }); y += 19; p.line(L, y, R, y);
  p.text(`Ref No. ${refOf(q)}`, x, y + 12, 9); p.text(`Date: ${dmy(q.date)}`, L, y + 12, 9, { align: "right", to: R - 3 }); y += 32;
  p.text("To,", x, y, 9); y += 14;
  for (const s of p.wrap(`M/s. ${q.party.replace(/^M\/s\.?\s*/i, "")}`, R - L - 20, 11.5, true)) { p.text(s, x, y, 11.5, { bold: true, color: BLUE }); y += 14; }
  for (const a of q.address.split("\n").filter(Boolean).flatMap((s) => p.wrap(s, 330, 9))) { p.text(a, x, y, 9); y += 12.5; }
  if (q.clientRef) { p.text(`Your Ref: ${q.clientRef}`, x, y, 9); y += 12.5; }
  y += 8;
  if (q.attn) { p.text(`Kind Attn: ${q.attn}`, L, y, 9, { bold: true, align: "center", to: R, underline: true }); y += 14; }
  p.text("Dear Sir", x, y, 9); y += 14;
  const say = `We are greatly privileged to be given this chance to quote for your inquiry${q.enquiryDate ? ` dated ${dmy(q.enquiryDate)}` : ""} and pleased to submit you our most competitive rates with terms as under. We would be obliged to do business with you.`;
  for (const s of p.wrap(say, R - L - 8, 8.8)) { p.text(s, x, y, 8.8); y += 11.5; }
  return y;
}

function closing(p: Pen, q: Quote, pics: Pictures, y: number, k: Look, bottom: number) {
  const x = L + 3, vx = L + 150, sai = q.company === "SAI", size = Math.min(k.size + (sai ? 0.3 : 0), 9.3);
  if (!sai) { y += 20; p.text("Terms & Conditions:-", x, y, 10.5, { bold: true, underline: true }); y += 4; }
  for (const t of q.terms) {
    y += sai ? k.term - 3 : k.term;
    p.text(t.label, x, y, size);
    p.wrap(t.value, R - vx - 10, size).forEach((s, i) => { if (i) y += size + 2; p.text(i ? `  ${s}` : `: ${s}`, vx, y, size); });
  }
  if (sai) { y += 6; p.line(L, y, R, y); }
  // the signature stands on the footer, wherever the terms end
  let s = bottom - FOOT - SIGN;
  if (s < y + 6) s = y + 6;
  p.text(sai ? "Regards," : "Thanking You,", x, s + 11, 9.3, { bold: !sai }); p.text(`For ${COMPANY[q.company].name}${sai ? " Co.," : ""}`, x, s + 24, 9.3, { bold: !sai });
  if (pics.stamp) p.picture(pics.stamp, x + 2, s + 28, sai ? 39 : 47, 28); // each stamp in its own proportions
  if (sai) p.text("PARTNER", x + 10, s + 66, 9.3); else { p.text("Partner", x, s + 66, 9); p.text("Mukesh Jain- 9920906068", x, s + 78, 9); }
}
const SIGN = 84;
function closingHeight(p: Pen, q: Quote, k: Look) {
  const sai = q.company === "SAI", size = Math.min(k.size + (sai ? 0.3 : 0), 9.3);
  return (sai ? 6 : 24) + q.terms.reduce((a, t) => a + (sai ? k.term - 3 : k.term) + (p.wrap(t.value, R - L - 160, size).length - 1) * (size + 2), 0) + 8 + SIGN + FOOT;
}

export function quotePdf(q: Quote, pics: Pictures): Buffer {
  const p = new Pen(), c = columns(q, L, R), measure = new Pen();
  const start = opening(measure, q, TOP + 61) + 6;
  const room = BOTTOM - start;
  const need = (k: Look, rows: number) => rows + closingHeight(measure, q, k);
  const whole = (k: Look) => k.row + 4 + q.lines.reduce((a, l) => a + rowHeight(measure, l, c, k), 0) + totalHeight(q, c, k);
  const fits = LOOKS.find((k) => need(k, whole(k)) <= room);

  let y = opening(p, q, banner(p, q, pics)) + 6;
  const k = fits ?? LOOKS.find((x) => need(x, 2 * x.row + 12) <= room) ?? LOOKS[LOOKS.length - 1];
  if (fits) y = table(p, q, q.lines, c, y, k, { first: 1, letter: 0, last: true }).y;
  else {
    const all = totalIsWhole(q.lines) && c.total, x = [L, L + 40, R - 110, R];
    p.line(L, y, R, y); ["SR NO", "DESCRIPTION", all ? "AMOUNT" : ""].forEach((t, i) => p.text(t, x[i], y + 14, 9, { bold: true, align: "center", to: x[i + 1] }));
    p.line(L, y + 20, R, y + 20); p.text("AS PER ATTACHED ANNEXURE", x[1], y + 34, 9, { bold: true, align: "center", to: x[2] });
    if (all) p.text(`₹ ${money(totalOf(q.lines))}`, x[2], y + 34, 9, { bold: true, align: "right", to: R - 4 });
    for (const v of x) p.line(v, y, v, y + 40);
    y += 40; p.line(L, y, R, y);
  }
  closing(p, q, pics, y, k, BOTTOM);
  p.line(L, BOTTOM - FOOT, R, BOTTOM - FOOT); foot(p, q, pics, BOTTOM - FOOT);
  p.line(L, TOP, R, TOP, 1.1); p.line(L, BOTTOM, R, BOTTOM, 1.1); p.line(L, TOP, L, BOTTOM, 1.1); p.line(R, TOP, R, BOTTOM, 1.1);
  p.endPage();

  if (!fits) {
    const s = LOOKS[1];
    let i = 0, first = 1, letter = 0;
    while (i < q.lines.length) {
      p.fill(L, TOP, R - L, 18, [1, 1, 0.35]); p.text(`ANNEXURE - QUOTATION NO - ${cleanNo(q.no)}`, L, TOP + 13, 10.5, { bold: true, color: RED, align: "center", to: R });
      for (const [a, b, d, e] of [[L, TOP, R, TOP], [L, TOP, L, TOP + 18], [R, TOP, R, TOP + 18]]) p.line(a, b, d, e);
      let h = TOP + 18 + s.row + 4, j = i;
      while (j < q.lines.length && h + rowHeight(p, q.lines[j], c, s) + (j === q.lines.length - 1 ? totalHeight(q, c, s) : 0) <= BOTTOM - 10) h += rowHeight(p, q.lines[j++], c, s);
      if (j === i) j++; // never stand still
      if (j < q.lines.length && j - 1 > i && q.lines[j - 1].kind === "head") j--; // a heading does not end a page
      const r = table(p, q, q.lines.slice(i, j), c, TOP + 18, s, { first, letter, last: j >= q.lines.length });
      first = r.next; letter = r.letter; i = j;
      p.endPage();
    }
  }
  return p.save(`Quotation ${cleanNo(q.no)} - ${q.party}`, COMPANY[q.company].name);
}

export function pagePng(pdf: Buffer, page = 0): Uint8Array {
  const d = mupdf.Document.openDocument(pdf, "application/pdf");
  return d.loadPage(page).toPixmap(mupdf.Matrix.scale(1.6, 1.6), mupdf.ColorSpace.DeviceRGB, false, true).asPNG();
}
