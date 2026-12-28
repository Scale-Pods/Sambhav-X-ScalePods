import type { Hl, Tone } from "./highlight";
import { PictureMaker, type Cell, type Picture, type RowMark } from "./picture";
import type { PurchaseRow, SaleRow, Section } from "./stockSheet";

// Our live stock laid out like the client's stock sheet, so it reads the way they are used to: one line per plate, straight across. The purchase is on the
// plate's first line, its sales are beside it (one line each, by date), and what is left is on its last line. A plate that is finished is brown and says NIL.
// The colours are the sheet's own.

const C = { peach: "fbd4b4", green: "a8d08d", yellow: "ffff00", band: "d9e2f3", total: "d0e0e3", done: "996633", plot: "b7e1cd", white: "ffffff" };

const n0 = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0, useGrouping: false });
const kg = (v: number | null) => (v == null ? "" : n0.format(v));
const day = (iso: string | null) => (iso ? `${iso.slice(8, 10)}-${iso.slice(5, 7)}-${iso.slice(2, 4)}` : "");
const rs = (v: number | null) => (v == null ? "" : "₹" + v.toFixed(2));

/** The sheet's "1% Int" column: the rate plus 1% for every 30 days since the plate was bought. */
export const withInterest = (rate: number | null, bought: string | null, today: string) =>
  rate == null || !bought ? null : rate * (1 + ((Date.parse(today) - Date.parse(bought)) / 86400000 / 30) * 0.01);

export type Quarter = { label: string; from: string; to: string }; // from included, to not
type Lot = { lot_no: number; buys: PurchaseRow[]; sales: SaleRow[]; left: Section["balance"][number] | null };

/** The plates of a section, in the order of the book, each with its own purchase, sales and balance. */
export function lotsOf(s: Section): Lot[] {
  const by = new Map<number, Lot>();
  const lot = (no: number) => { let l = by.get(no); if (!l) { l = { lot_no: no, buys: [], sales: [], left: null }; by.set(no, l); } return l; };
  for (const r of s.purchases) lot(r.lot_no).buys.push(r);
  for (const r of s.sales) lot(r.lot_no).sales.push(r);
  for (const r of s.balance) lot(r.lot_no).left = r;
  return [...by.values()].sort((a, b) => a.lot_no - b.lot_no);
}

export function stockPicture(title: string, sections: Section[], opts: { today: string; quarters: Quarter[]; hl?: Hl; hideDone?: boolean }): { picture: Picture; marks: Map<number, RowMark>; done: number } {
  // who typed an entry in by hand: columns of their own, so a name is never cut off by a long remark
  const boughtBy = sections.some((s) => s.purchases.some((r) => r.by)), soldBy = sections.some((s) => s.sales.some((r) => r.by));
  const plates = sections.some((s) => s.purchases.some((r) => r.plate));
  const buy: [string, number][] = [["DATE", 58], ["THK", 34], ["WID", 42], ["LEN", 46], ["NOS", 36], ["WT", 54], ["HEAT NO", 92], ...(plates ? [["PLATE NO", 92] as [string, number]] : []), ["LINK", 66], ["HSN", 66], ["RATE", 54], ["1% Int", 56]];
  const sell: [string, number][] = [["DATE", 58], ["INV NO", 50], ["V. NO", 50], ["THK", 42], ["WID", 42], ["LEN", 46], ["NOS", 36], ["WT", 54], ["PLOT", 40], [plates ? "PLATE NO" : "HEAT NO", 92]];
  const bal: [string, number][] = [["NOTES", 120], ["NEW PLOT", 66], ["THK", 34], ["WID", 42], ["LEN", 46], ["NOS", 36], ["WT", 58], ...(boughtBy ? [["PURCHASE ADDED BY", 200] as [string, number]] : []), ...(soldBy ? [["SALE ADDED BY", 200] as [string, number]] : [])];
  const S0 = buy.length + 1, B0 = S0 + sell.length + 1, W = B0 + bal.length;
  const cols = [...buy, ["", 10], ...sell, ["", 10], ...bal].map(([, w]) => [w, 0] as [number, number]);
  const m = new PictureMaker(cols, 3);
  const marks = new Map<number, RowMark>();
  const fill = (s: number): Cell[] => Array.from({ length: W }, () => s);
  const at = (heads: [string, number][], name: string) => heads.findIndex(([h]) => h === name);

  // the two title lines, coloured block by block, and the headings; these stay in place while scrolling
  const titled = (texts: [string, string, string], bgs: [string, string, string], fg: string) => {
    const r = fill(0);
    ([[0, buy.length], [S0, sell.length], [B0, bal.length]] as const).forEach(([from, n], i) => {
      const st = m.style(bgs[i], fg, true);
      for (let c = from; c < from + n; c++) r[c] = st;
      r[from] = [texts[i], st];
    });
    const k = m.row(r);
    m.merge(k, 0, buy.length - 1); m.merge(k, S0, S0 + sell.length - 1); m.merge(k, B0, W - 1);
  };
  titled(["PURCHASE STOCK", "SALES STOCK", "BALANCE STOCK"], [C.peach, C.green, C.peach], "000000");
  titled([title, title, title], [C.yellow, C.yellow, C.yellow], "ff0000");
  const heads = (): Cell[] => {
    const st = m.style(C.white, "000000", true), r = fill(0);
    buy.forEach(([h], i) => { r[i] = [h, st]; }); sell.forEach(([h], i) => { r[S0 + i] = [h, st]; }); bal.forEach(([h], i) => { r[B0 + i] = [h, st]; });
    return r;
  };
  m.row(heads());

  let done = 0;
  for (const s of sections) {
    const band = m.style(C.band, "000000", true);
    const r0 = fill(band); r0[0] = [`${s.thk} MM`, band];
    const k0 = m.row(r0); m.merge(k0, 0, W - 1);
    marks.set(k0, { id: `t-${s.thk}` });

    for (const lot of lotsOf(s)) {
      const nil = !lot.left;
      if (nil) done++;
      const lotMarked = opts.hl?.lots.has(lot.lot_no) || [...lot.buys, ...lot.sales].some((x) => opts.hl?.moves.has(x.seq));
      if (nil && opts.hideDone && !lotMarked) continue;
      const bg = nil ? C.done : C.white, plain = m.style(bg), strong = m.style(bg, "000000", true), left = m.style(bg, "000000", false, "L"), link = m.style(bg, nil ? "ffffff" : "0563c1");
      const bought = lot.buys.reduce((a, r) => a + r.wt, 0), extra = lot.sales.reduce((a, r) => a + r.wt, 0) - bought;
      const over = extra > Math.max(1, bought * 0.05) ? extra : 0; // more than a weighing difference: a sale is on the wrong plate, or a purchase is missing
      const n = Math.max(1, lot.buys.length, lot.sales.length);
      for (let i = 0; i < n; i++) {
        const r = fill(plain);
        const b = lot.buys[i], x = lot.sales[i], tones = new Set<Tone>();
        const tone = (seq: number) => { const t = opts.hl?.moves.get(seq); if (t) tones.add(t); };
        if (b) {
          tone(b.seq);
          const url = b.links[0]?.url;
          const v: Record<string, Cell> = {
            DATE: [day(b.date), plain], THK: [String(b.thk), plain], WID: [kg(b.wid), plain], LEN: [kg(b.len), plain], NOS: [String(b.nos), plain], WT: [kg(b.wt), plain],
            "HEAT NO": [b.heat ?? (b.plate ? "" : "open"), link, `/plates/${b.lot_no}`], "PLATE NO": [b.plate ?? "", link, `/plates/${b.lot_no}`],
            LINK: url ? [b.links.map((l) => l.label).join(" · "), link, url] : plain, HSN: [b.hsn ?? "", plain], RATE: [rs(b.rate), plain], "1% Int": [rs(withInterest(b.rate, b.date, opts.today)), plain],
          };
          buy.forEach(([h], c) => { r[c] = v[h]; });
        }
        const notes: string[] = [];
        if (b?.remark) notes.push(b.remark);
        if (b?.by) r[B0 + at(bal, "PURCHASE ADDED BY")] = [`${b.by}, ${b.on}`, left];
        if (x) {
          tone(x.seq);
          const id = plates ? "PLATE NO" : "HEAT NO";
          const v: Record<string, Cell> = {
            DATE: [day(x.date), plain], "INV NO": [x.inv ?? "", plain], "V. NO": [x.vno ?? "", plain], THK: [String(x.thk), plain], WID: [kg(x.wid), plain], LEN: [kg(x.len), plain],
            NOS: [String(x.nos), plain], WT: [kg(x.wt), plain], PLOT: x.plot ? [x.plot, m.style(C.plot)] : plain, [id]: [x.ident ?? "", plain],
          };
          sell.forEach(([h], c) => { r[S0 + c] = v[h]; });
          if (x.note) notes.push(x.note);
          if (x.by) r[B0 + at(bal, "SALE ADDED BY")] = [`${x.by}, ${x.on}`, left];
        }
        if (notes.length) r[B0] = [notes.join(" · "), left];
        if (i === n - 1) {
          const q = lot.left;
          if (over > 0) r[B0] = [[...notes, `Check: ${kg(over)} kg more sold than bought`].join(" · "), m.style(bg, nil ? "ffffff" : "c00000", true, "L")];
          if (q) {
            const v: Record<string, Cell> = {
              "NEW PLOT": q.plot ? [q.plot, m.style(C.plot)] : plain, THK: [String(q.thk), plain], WID: [kg(q.wid), plain], LEN: [kg(q.len), plain], NOS: [String(q.nos), plain], WT: [kg(q.wt), strong],
            };
            bal.forEach(([h], c) => { if (v[h]) r[B0 + c] = v[h]; });
          } else r[B0 + at(bal, "WID")] = ["NIL", m.style(C.done, "ffffff", true)];
        }
        const k = m.row(r);
        const t: Tone | undefined = tones.size > 1 ? "see" : [...tones][0] ?? (opts.hl?.lots.has(lot.lot_no) ? "see" : undefined);
        if (t) marks.set(k, { tone: t });
      }
    }
    m.row(fill(m.style(C.white)));

    // the totals of the section, worked out the way the sheet does
    const tl = m.style(C.total, "000000", true), names = fill(tl), sums = fill(tl);
    const put = (c: number, label: string, value: string) => { names[c] = [label, tl]; sums[c] = [value, tl]; };
    const rates = s.purchases.map((r) => withInterest(r.rate, r.date, opts.today)).filter((v): v is number => v != null);
    put(at(buy, "WT"), "Total Pur", kg(s.totals.pur));
    put(at(buy, "1% Int"), "Avg Rate", rates.length ? (rates.reduce((a, v) => a + v, 0) / rates.length).toFixed(2) : "");
    opts.quarters.forEach((q, i) => put(S0 + 1 + i, q.label, kg(s.sales.reduce((a, r) => a + (r.date >= q.from && r.date < q.to ? r.wt : 0), 0))));
    put(S0 + at(sell, "WT"), "Total Sale", kg(s.totals.sale));
    put(B0 + at(bal, "WT"), "Total Bal", kg(s.totals.bal));
    m.row(names); m.row(sums);
  }
  return { picture: m.done(), marks, done };
}
