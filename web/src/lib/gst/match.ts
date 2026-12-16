// Sets the lines of GSTR-2B against the Tally books. Worked out each time the page is opened, so a bill entered in Tally later is picked up
// at the next sync without uploading anything again. Pure functions, no database.

export type Line = {
  id: string; gstin: string; name: string; no: string; date: string | null; value: number; taxable: number; tax: number;
  docType: "invoice" | "credit_note" | "debit_note"; reverseCharge: boolean; itcAvailable: boolean;
};
export type Voucher = { id: string; type: string; no: string; ref: string; date: string; party: string; gstin: string | null; amount: number; tax: number };
export type Status = "matched" | "different" | "check" | "missing";
export type Result = { status: Status; note: string; voucher: Voucher | null };

const RUPEES = 2; // rounding allowed between the portal and the books
const inr = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 2 });
const near = (a: number, b: number) => Math.abs(a - b) <= RUPEES;
const days = (a: string | null, b: string) => (a ? Math.abs(Date.parse(a) - Date.parse(b)) / 86_400_000 : Infinity);
/** The same number written differently: "GST/00434", "gst-434" and "GST 434/26-27" are one. The financial year and leading zeros are dropped. */
export function normNo(s: string) {
  const up = s.toUpperCase();
  const noYear = up.replace(/(?<!\d)(?:20)?(\d{2})\s*[-/]\s*(?:20)?(\d{2})(?!\d)/g, (all, a, b) => (Number(b) === (Number(a) + 1) % 100 ? " " : all));
  const join = (x: string) => x.split(/[^A-Z0-9]+/).map((p) => p.replace(/(^|[A-Z])0+(?=\d)/g, "$1")).join("");
  return join(noYear) || join(up);
}

/** A supplier's credit note is entered in our books as a debit note (or a journal); an invoice never is. */
function kindFits(l: Line, v: Voucher) {
  const note = /debit note|credit note/i.test(v.type);
  return l.docType === "invoice" ? !note : note || /journal/i.test(v.type);
}
const numbers = (v: Voucher) => [normNo(v.ref), normNo(v.no)].filter(Boolean);

export function match(lines: Line[], vouchers: Voucher[]): Map<string, Result> {
  const out = new Map<string, Result>();
  const used = new Set<string>();
  const byNo = new Map<string, Voucher[]>(), byGstin = new Map<string, Voucher[]>();
  for (const v of vouchers) {
    for (const n of new Set(numbers(v))) byNo.set(n, [...(byNo.get(n) ?? []), v]);
    if (v.gstin) byGstin.set(v.gstin, [...(byGstin.get(v.gstin) ?? []), v]);
  }

  // the surest rule runs over every line first, so a weaker rule cannot take a voucher that belongs to another line
  const pass = (find: (l: Line) => Voucher | undefined, result: (l: Line, v: Voucher) => Omit<Result, "voucher">) => {
    for (const l of lines) {
      if (out.has(l.id)) continue;
      const v = find(l);
      if (!v) continue;
      used.add(v.id);
      out.set(l.id, { ...result(l, v), voucher: v });
    }
  };
  const free = (list: Voucher[] | undefined, l: Line) => (list ?? []).filter((v) => !used.has(v.id) && kindFits(l, v));
  const closest = (l: Line, list: Voucher[]) => [...list].sort((a, b) => days(l.date, a.date) - days(l.date, b.date))[0];

  // the tax in the books is compared only where the voucher carries GST lines, and not for reverse charge (both sides are booked there)
  const taxNote = (l: Line, v: Voucher, note: string): Omit<Result, "voucher"> =>
    !l.reverseCharge && v.tax > 0 && !near(v.tax, l.tax)
      ? { status: "different", note: `GST differs: Tally has ₹${inr.format(v.tax)}` }
      : { status: "matched", note };

  pass((l) => closest(l, free(byNo.get(normNo(l.no)), l).filter((v) => v.gstin === l.gstin && near(v.amount, l.value))), (l, v) => taxNote(l, v, ""));
  pass((l) => closest(l, free(byNo.get(normNo(l.no)), l).filter((v) => !v.gstin && near(v.amount, l.value))), (l, v) => taxNote(l, v, "The Tally ledger has no GSTIN"));
  // bank charges and the like: the books carry only the GST, which is what the credit is claimed on
  pass((l) => closest(l, free(byNo.get(normNo(l.no)), l).filter((v) => v.gstin === l.gstin && l.tax > 0 && near(v.tax, l.tax) && near(v.amount, l.tax))),
    () => ({ status: "matched", note: "Tally has only the GST amount booked" }));
  pass((l) => closest(l, free(byNo.get(normNo(l.no)), l).filter((v) => v.gstin === l.gstin)),
    (_, v) => ({ status: "different", note: `Amount differs: Tally has ₹${inr.format(v.amount)}` }));
  // a supplier's credit note is our own debit note, under our own number
  pass((l) => (l.docType === "invoice" ? undefined : closest(l, free(byGstin.get(l.gstin), l).filter((v) => near(v.amount, l.value) && days(l.date, v.date) <= 45))),
    (l, v) => taxNote(l, v, `Booked as our debit note ${v.no}`));
  // the supplier's number is in the voucher's reference; without one there is only our own number, which cannot "differ"
  pass((l) => closest(l, free(byGstin.get(l.gstin), l).filter((v) => near(v.amount, l.value) && days(l.date, v.date) <= 45)),
    (l, v) => (v.ref ? { status: "different", note: `Invoice number differs: Tally has “${v.ref}”` } : taxNote(l, v, "Tally has no supplier invoice number")));
  pass((l) => closest(l, free(byNo.get(normNo(l.no)), l).filter((v) => near(v.amount, l.value))),
    (_, v) => ({ status: "check", note: `Same number and amount under a different GSTIN (${v.party})` }));

  // last: only the amount and the date agree. A person has to say whether it is the same bill.
  const byAmount = new Map<number, Voucher[]>();
  for (const v of vouchers) byAmount.set(Math.round(v.amount), [...(byAmount.get(Math.round(v.amount)) ?? []), v]);
  pass((l) => closest(l, free([-1, 0, 1].flatMap((d) => byAmount.get(Math.round(l.value) + d) ?? []), l).filter((v) => days(l.date, v.date) <= 10)),
    (_, v) => ({ status: "check", note: `Only the amount and date agree (${v.party})` }));

  for (const l of lines) if (!out.has(l.id)) out.set(l.id, { status: "missing", note: byGstin.has(l.gstin) ? "Not found among this supplier's entries in Tally" : "Not found in Tally", voucher: null });
  return out;
}

/** Purchases booked in Tally with GST in these months that no uploaded GSTR-2B line accounts for: tax we may not be able to claim yet. */
export function notInReturn(vouchers: Voucher[], results: Map<string, Result>, months: { from: string; to: string }[]): Voucher[] {
  const used = new Set([...results.values()].map((r) => r.voucher?.id).filter(Boolean));
  const inside = (d: string) => months.some((m) => d.slice(0, 7) >= m.from.slice(0, 7) && d.slice(0, 7) <= m.to.slice(0, 7));
  return vouchers
    // expenses paid directly count only when the party has a GSTIN: a payment of GST itself to the government also carries GST ledgers
    .filter((v) => !used.has(v.id) && (/purchase/i.test(v.type) || (v.type === "Payment" && !!v.gstin)) && !/note/i.test(v.type) && v.tax > 0 && inside(v.date))
    .sort((a, b) => b.tax - a.tax);
}
