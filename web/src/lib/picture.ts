// A "picture" of a sheet tab: cells with their colours, column widths, merged titles and hidden rows. Two things are drawn from it with the same code, so
// they look the same: the exact copy of the client's Google Sheet (tools/sync/sheet_looks.py makes that picture) and our own live stock laid out like it
// (lib/stockPicture.ts). Plain module, no server or browser code.

/** [background, text colour, 1 bold + 2 italic + 4 struck out, "L" | "C" | "R" | "", 1 = a drawn line round the cell, font size in points] */
export type Style = [string, string, number, string, number, number];
/** An empty cell is just its style number; else [text, style, link, note]. */
export type Cell = number | [string, number, string?, string?];
/** [1 = hidden in the sheet, cells] */
export type Row = [number, Cell[]];
export type Picture = {
  frozen: number;
  cols: [number, number][];          // width in pixels, 1 = hidden
  styles: Style[];
  merges: [number, number, number, number][]; // first row, row after the last, first column, column after the last
  rows: Row[];
};
export type RowMark = { id?: string; tone?: "add" | "del" | "see" };

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const HEX = /^[0-9a-f]{6}$/;
const hex = (s: string, or: string) => (HEX.test(s) ? s : or);
const textOf = (c: Cell | undefined) => (Array.isArray(c) ? c[0] : "");
const styleOf = (c: Cell | undefined) => (Array.isArray(c) ? c[1] : c ?? 0);
const PT = 1.2; // a sheet's 10-point text drawn at 12px
/** About how wide a text is at 12px: capitals are wider than small letters and figures. */
const textWidth = (s: string, bold: boolean) => { let w = 0; for (const ch of s) w += /[A-Z%₹]/.test(ch) ? 8.2 : /[\s.,:;'|()/il-]/.test(ch) ? 4 : 6.7; return bold ? w * 1.06 : w; };

/** How wide the visible columns are together, in pixels (before zooming). */
export const pictureWidth = (p: Picture) => p.cols.reduce((a, [w, hidden]) => a + (hidden ? 0 : w), 0);
export const hiddenRows = (p: Picture) => p.rows.filter((r) => r[0]).length;

/** The rows that hold the searched text (row positions). */
export function findRows(p: Picture, q: string): Set<number> {
  const want = q.trim().toLowerCase();
  const out = new Set<number>();
  if (want) p.rows.forEach((r, i) => { if (i >= p.frozen && r[1].some((c) => textOf(c).toLowerCase().includes(want))) out.add(i); });
  return out;
}

/**
 * The picture as an HTML table (a string: a tab can have 20,000 cells, and as text it loads and scrolls quickly). Every text from the sheet is escaped and
 * only web links are kept. Text longer than its cell runs over the empty cells beside it, as in Google Sheets, and is cut off at the next filled one.
 */
export function pictureHtml(p: Picture, opts: { showHidden?: boolean; marks?: Map<number, RowMark> } = {}): string {
  const cols = p.cols.map((_, i) => i).filter((i) => !p.cols[i][1]);
  const at = new Map(cols.map((c, i) => [c, i]));
  const width = (c: number) => Math.max(12, Math.min(600, Number(p.cols[c][0]) || 60));
  const shown = p.rows.map((_, i) => i).filter((i) => opts.showHidden || !p.rows[i][0]);
  const shownSet = new Set(shown);

  // merged cells: the first visible cell of the area is drawn across it, the others are left out
  const span = new Map<string, [number, number]>(), covered = new Set<string>();
  for (const [r0, r1, c0, c1] of p.merges) {
    const rs: number[] = [], cs: number[] = [];
    for (let r = r0; r < r1; r++) if (shownSet.has(r)) rs.push(r);
    for (let c = c0; c < c1; c++) if (at.has(c)) cs.push(c);
    if (!rs.length || !cs.length || (r0 < p.frozen && r1 > p.frozen)) continue;
    for (const r of rs) for (const c of cs) covered.add(`${r}:${c}`);
    span.set(`${rs[0]}:${cs[0]}`, [rs.length, cs.length]);
  }

  const css = p.styles.map(([bg, fg, m, al, line, pt], i) =>
    `.sp .k${i}{` + (bg !== "ffffff" ? `background-color:#${hex(bg, "ffffff")};` : "") + (fg !== "000000" ? `color:#${hex(fg, "000000")};` : "") +
    (m & 1 ? "font-weight:700;" : "") + (m & 2 ? "font-style:italic;" : "") + (m & 4 ? "text-decoration:line-through;" : "") +
    (al === "C" ? "text-align:center;" : al === "R" ? "text-align:right;" : "") + (line ? "border-color:#8a8a8a;" : "") +
    (pt && pt !== 10 ? `font-size:${Math.max(8, Math.min(30, Math.round(pt * PT)))}px;` : "") + "}").join("");

  const drawRow = (r: number): string => {
    const cells = p.rows[r][1], mark = opts.marks?.get(r);
    let out = `<tr${mark?.id ? ` id="${esc(mark.id)}"` : ""}${mark?.tone ? ` class="m-${mark.tone}" data-hl="${mark.tone}"` : ""}>`;
    for (let k = 0; k < cols.length; k++) {
      const c = cols[k], key = `${r}:${c}`, sp = span.get(key);
      if (!sp && covered.has(key)) continue;
      const cell = cells[c], text = textOf(cell), st = p.styles[styleOf(cell)] ?? p.styles[0];
      const attrs = `class="k${styleOf(cell)}"` + (sp && sp[1] > 1 ? ` colspan="${sp[1]}"` : "") + (sp && sp[0] > 1 ? ` rowspan="${sp[0]}"` : "");
      if (!text) { out += `<td ${attrs}></td>`; continue; }
      const url = Array.isArray(cell) && cell[2] ? cell[2] : /^https?:\/\/\S+$/i.test(text) ? text : "";
      const note = Array.isArray(cell) ? cell[3] : undefined;
      let inner = esc(text);
      if (/^https?:\/\//i.test(url)) inner = `<a href="${esc(url)}" target="_blank" rel="noreferrer">${inner}</a>`;
      else if (/^\/[a-z]/.test(url)) inner = `<a href="${esc(url)}">${inner}</a>`; // a page of the app
      let own = 0; for (let x = k; x < k + (sp?.[1] ?? 1) && x < cols.length; x++) own += width(cols[x]);
      const need = textWidth(text, (st[2] & 1) > 0) * ((st[5] || 10) / 10) + 10;
      const tip = note ? ` title="${esc(note)}"` : need > own ? ` title="${esc(text)}"` : "";
      if (need > own && !sp) {
        // room over the empty cells beside it: to the right for left-aligned text, both ways for centred, to the left for right-aligned
        const free = (dir: 1 | -1) => { let w = 0; for (let x = k + dir; x >= 0 && x < cols.length && w < need; x += dir) { if (textOf(cells[cols[x]]) || covered.has(`${r}:${cols[x]}`)) break; w += width(cols[x]); } return w; };
        const more = need - own;
        const right = st[3] === "R" ? 0 : Math.min(free(1), st[3] === "C" ? more / 2 : more);
        const left = st[3] === "R" ? Math.min(free(-1), more) : st[3] === "C" ? Math.min(free(-1), more / 2) : 0;
        if (left + right > 4) { out += `<td ${attrs.replace('class="', 'class="o ')}${tip}><div style="margin-left:-${Math.round(left)}px;width:${Math.round(own + left + right - 6)}px">${inner}</div></td>`; continue; }
      }
      out += `<td ${attrs}${note ? attrs && " data-note" : ""}${tip}>${inner}</td>`;
    }
    return out + "</tr>";
  };

  const head = shown.filter((r) => r < p.frozen), body = shown.filter((r) => r >= p.frozen);
  return `<style>${css}</style><table data-keep-table class="sp sheet-grid no-grid" style="width:${pictureWidth(p)}px"><colgroup>${cols.map((c) => `<col style="width:${width(c)}px">`).join("")}</colgroup>`
    + (head.length ? `<thead>${head.map(drawRow).join("")}</thead>` : "") + `<tbody>${body.map(drawRow).join("")}</tbody></table>`;
}

/** Puts a picture together cell by cell, keeping one entry per different style. */
export class PictureMaker {
  readonly styles: Style[] = [["ffffff", "000000", 0, "", 0, 10]];
  readonly rows: Row[] = [];
  readonly merges: Picture["merges"] = [];
  private index = new Map<string, number>([[JSON.stringify(this.styles[0]), 0]]);
  readonly cols: Picture["cols"];
  readonly frozen: number;
  constructor(cols: Picture["cols"], frozen: number) { this.cols = cols; this.frozen = frozen; }
  style(bg: string, fg = "000000", bold = false, align = "C", line = 1, pt = 10): number {
    const s: Style = [bg, fg, bold ? 1 : 0, align, line, pt], k = JSON.stringify(s);
    let i = this.index.get(k);
    if (i == null) { i = this.styles.length; this.styles.push(s); this.index.set(k, i); }
    return i;
  }
  /** Adds a row and gives its position. */
  row(cells: Cell[]): number { this.rows.push([0, cells]); return this.rows.length - 1; }
  merge(row: number, from: number, to: number) { this.merges.push([row, row + 1, from, to + 1]); }
  done(): Picture { return { frozen: this.frozen, cols: this.cols, styles: this.styles, merges: this.merges, rows: this.rows }; }
}
