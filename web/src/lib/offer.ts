// The line-by-line offer: what can be offered against each item of an enquiry, from the plates in stock. Plain module (server and browser):
// the matching of plates to one item is lib/stockfit.ts; this file shares the stock out between the items, so that one plate is never
// offered twice, and words the result.
import type { Fit, FitInput, FitLot } from "./stockfit";

export type Wanted = { grade: string; thk: string; width: string; length: string; qty: string; unit: "nos" | "kg" | "mt" };
export type OfferPlate = { lot: number; size: string; pieces: number; kg: number; heat: string | null; plateNo: string | null; company: string | null; part: boolean; exact: boolean };
export type OfferLine = {
  status: "full" | "part" | "none" | "check"; // check: the grade or thickness could not be read, so nothing can be said
  pieces: number; kg: number;                  // what is offered to this line
  gradeRead: string | null;
  plates: OfferPlate[];
  otherThk: number[];                          // same grade, a thickness close to the one asked, when nothing fits
  note: string;
};

export const MAX_LINES = 40;

const number = (s: string) => {
  const t = String(s ?? "").replace(/,/g, "").replace(/[^0-9.]/g, "");
  const n = Number(t);
  return t && Number.isFinite(n) && n > 0 ? n : null;
};

export function toInput(w: Wanted): FitInput {
  const qty = number(w.qty);
  return {
    grade: w.grade.trim(), thk: number(w.thk), width: number(w.width), length: number(w.length),
    needPcs: qty && w.unit === "nos" ? Math.round(qty) : null,
    needKg: qty && w.unit !== "nos" ? (w.unit === "mt" ? qty * 1000 : qty) : null,
  };
}

const area = (l: FitLot) => l.width_mm * l.length_mm;
const sizeOf = (l: FitLot) => `${l.thickness_mm} x ${l.width_mm} x ${l.length_mm}`;

/** Shares the stock out in the order the items are written. `fit.lots` must hold every fitting plate, not only the first few. */
export function shareOut(items: { input: FitInput; fit: Fit }[]): OfferLine[] {
  const left = new Map<number, { pieces: number; kg: number }>(); // what is left of each plate after the earlier lines
  return items.map(({ input, fit }) => {
    const base: OfferLine = { status: "none", pieces: 0, kg: 0, gradeRead: fit.grade.code, plates: [], otherThk: [], note: "" };
    if (fit.verdict === "unknown") return { ...base, status: "check", note: fit.why };
    // The exact size first. Then, for plates of a given size, the smallest that fits (least to cut off). For a weight, or with no
    // size, the heaviest first, so that a few whole plates are offered and not a heap of off-cuts.
    const bySize = input.needKg == null && input.width != null && input.length != null;
    const fitting = [...fit.lots].sort((a, b) => Number(b.exact_size) - Number(a.exact_size) || (bySize ? area(a) - area(b) : 0) || b.balance_kg - a.balance_kg);
    const notes: string[] = [];
    if (input.width == null || input.length == null) notes.push("No width and length given, so any size of this thickness is counted.");
    const needPcs = input.needPcs, needKg = input.needKg;
    let takenEarlier = false;
    for (const lot of fitting) {
      if ((needPcs != null && base.pieces >= needPcs) || (needKg != null && base.kg >= needKg)) break;
      const all = Math.max(lot.balance_pieces, 1), each = lot.balance_kg / all;
      const now = left.get(lot.lot_no) ?? { pieces: all, kg: lot.balance_kg };
      if (now.pieces < all || now.kg < lot.balance_kg) takenEarlier = true;
      if (now.pieces <= 0 || now.kg <= 0) continue;
      let pieces: number, kg: number;
      if (needKg != null) {
        kg = Math.min(needKg - base.kg, now.kg);
        pieces = Math.min(now.pieces, Math.ceil(kg / each - 0.001));
      } else {
        pieces = needPcs != null ? Math.min(needPcs - base.pieces, now.pieces) : now.pieces;
        kg = Math.min(now.kg, pieces * each);
      }
      if (pieces <= 0 && kg <= 0) continue;
      left.set(lot.lot_no, { pieces: now.pieces - pieces, kg: now.kg - kg });
      base.pieces += pieces;
      base.kg += kg;
      base.plates.push({ lot: lot.lot_no, size: sizeOf(lot), pieces, kg, heat: lot.heat_no, plateNo: lot.plate_no, company: lot.entity, part: lot.part, exact: lot.exact_size });
    }
    if (base.plates.length === 0) {
      base.otherThk = [...new Set(fit.near.map((l) => l.thickness_mm))].sort((a, b) => a - b);
      if (fitting.length > 0) notes.push("The fitting plates are already offered to an earlier line.");
      return { ...base, note: notes.join(" ") };
    }
    const short = (needPcs != null && base.pieces < needPcs) || (needKg != null && base.kg < needKg * 0.98);
    if (short && takenEarlier) notes.push("Some fitting stock is already offered to an earlier line.");
    if (needPcs == null && needKg == null) notes.push("No quantity given, so everything that fits is shown.");
    return { ...base, status: short ? "part" : "full", note: notes.join(" ") };
  });
}

// ---------------------------------------------------------------- what goes to the customer: no plate or heat numbers
const fmt = (n: number, d = 0) => n.toLocaleString("en-IN", { maximumFractionDigits: d });
export const askedSize = (w: Wanted) => [w.thk, w.width, w.length].filter((x) => x.trim()).join(" x ");
export const askedQty = (w: Wanted) => (w.qty.trim() ? `${w.qty.trim()} ${w.unit === "mt" ? "MT" : w.unit}` : "");
export function offeredQty(w: Wanted, o: OfferLine): string {
  if (o.status === "none" || o.status === "check") return "";
  return w.unit === "nos" ? `${fmt(o.pieces)} nos` : w.unit === "mt" ? `${fmt(o.kg / 1000, 3)} MT` : `${fmt(o.kg)} kg`;
}
/** The sizes of the plates offered, when they are not simply the size asked for. */
export const offeredSizes = (o: OfferLine) => (o.plates.some((p) => !p.exact) ? [...new Set(o.plates.map((p) => p.size))].join(", ") : "");

export function remark(w: Wanted, o: OfferLine): string {
  if (o.status === "check") return "To be confirmed";
  if (o.status === "none") return o.otherThk.length ? `Not available in ${w.thk} mm; ${o.otherThk.join(", ")} mm available in this grade` : "Not available from stock";
  return o.status === "part" ? "Part quantity available" : "Available";
}

export function offerText(lines: Wanted[], offers: OfferLine[]): string {
  const rows = offers.map((o, i) => {
    const w = lines[i];
    const asked = [w.grade.trim(), askedSize(w) && `${askedSize(w)} mm`, askedQty(w)].filter(Boolean).join(", ");
    const got = offeredQty(w, o), sizes = offeredSizes(o);
    const answer = got ? `${o.status === "part" ? "part quantity, " : ""}we can offer ${got}${sizes ? ` (plate size ${sizes} mm)` : ""}` : remark(w, o).toLowerCase();
    return `${i + 1}. ${asked}: ${answer}`;
  });
  return `Offer against your enquiry:\n\n${rows.join("\n")}`;
}

// a cell beginning with = + - or @ would be run as a formula by a spreadsheet
const cell = (v: string) => `"${(/^[=+\-@\t]/.test(v) ? "'" + v : v).replace(/"/g, '""')}"`;
export function offerCsv(lines: Wanted[], offers: OfferLine[]): string {
  const head = ["No", "Grade", "Thickness mm", "Width mm", "Length mm", "Asked", "We can offer", "Plate size", "Remarks", "Rate"];
  const rows = offers.map((o, i) => {
    const w = lines[i];
    return [String(i + 1), w.grade, w.thk, w.width, w.length, askedQty(w), offeredQty(w, o), offeredSizes(o), remark(w, o), ""];
  });
  return "﻿" + [head, ...rows].map((r) => r.map(cell).join(",")).join("\r\n");
}
