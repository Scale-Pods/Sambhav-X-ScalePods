import { invoiceNos, nameKey } from "../mail/remind";

// Which invoices does a payment found in the mail pay? Suggested to the person, who ticks and corrects before anything is booked.

export type MailLine = { invoice: string; amount: number; tds?: number };
export type OpenRow = { side: "in" | "out" | "exp"; key: string; entity: string; invoice_no: string | null; party: string | null; pending: number; date: string | null };
export type Pick = OpenRow & { on: boolean; amount: number };

const digits = (s: string) => { const own = invoiceNos(s)[0]; return own ?? s.toUpperCase().replace(/\s+/g, "").replace(/^(INV(OICE)?(NO)?[.:\-/#]*)/, ""); };
/** The same company, written differently: one name begins with the other's first two real words. */
export function alike(a: string | null, b: string | null): boolean {
  const words = (s: string | null) => nameKey((s ?? "").replace(/^\s*m\s*\/\s*s\.?\s*/i, "")).split(" ").filter(Boolean), x = words(a), y = words(b);
  if (!x.length || !y.length || x[0].length < 3 && x.length < 2) return false;
  const n = Math.min(2, x.length, y.length);
  return x.slice(0, n).join(" ") === y.slice(0, n).join(" ") || x.join("") === y.join("");
}

const r2 = (n: number) => Math.round(n * 100) / 100;

/** The rows to show for one payment, the ones it seems to pay ticked, with the amount for each. The ticked amounts never add up to more than the payment. */
export function matchPayment(m: { party: string | null; amount: number; lines: MailLine[] }, open: OpenRow[]): Pick[] {
  let left = r2(m.amount);
  const out: Pick[] = [];
  const take = (r: OpenRow, want: number) => { const amount = r2(Math.min(want, r.pending, left)); if (amount <= 0 || out.some((x) => x.key === r.key)) return; left = r2(left - amount); out.push({ ...r, on: true, amount }); };
  const party = open.filter((r) => alike(r.party, m.party));
  // 1. invoice numbers named in the mail. A bare number ("734") or a number both companies use counts only with the name.
  for (const l of m.lines) {
    const no = digits(l.invoice);
    if (!no) continue;
    const hits = open.filter((r) => { const own = digits(r.invoice_no ?? ""); return own === no || (/^\d{2,5}$/.test(no) && own.split("/")[0] === no); });
    const named = hits.filter((r) => alike(r.party, m.party));
    const hit = named[0] ?? (hits.length === 1 && no.includes("/") ? hits[0] : undefined);
    if (hit) take(hit, l.amount > 0 ? l.amount : hit.pending);
  }
  // 2. no number fitted: one invoice of the party for exactly this amount, or all of them together
  if (!out.length && party.length) {
    const same = party.filter((r) => Math.abs(r.pending - m.amount) <= 1);
    const all = r2(party.reduce((a, r) => a + r.pending, 0));
    if (same.length === 1) take(same[0], m.amount);
    else if (Math.abs(all - m.amount) <= 1) party.forEach((r) => take(r, r.pending));
  }
  // the party's other open invoices, oldest first, for the person to tick
  const rest = party.filter((r) => !out.some((x) => x.key === r.key)).sort((a, b) => (a.date ?? "").localeCompare(b.date ?? "")).slice(0, 25);
  return [...out, ...rest.map((r) => ({ ...r, on: false, amount: r2(r.pending) }))];
}
