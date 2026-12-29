import { invoiceNos, nameKey } from "../mail/remind";

// Which invoices does a payment found in the mail pay? Suggested to the person, who ticks and corrects before anything is booked.

export type MailLine = { invoice: string; amount: number; tds?: number };
export type OpenRow = { side: "in" | "out" | "exp"; key: string; entity: string; invoice_no: string | null; party: string | null; pending: number; /** what is in RECEIVED or ADVANCE already */ received?: number; date: string | null };
export type DoneInvoice = { entity: string; invoice_no: string | null; party: string | null; amount: number; last_pending: number; done_on: string | null };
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

const near = (a: number, b: number) => Math.abs(a - b) <= Math.max(2, 0.015 * Math.max(a, b)); // TDS, charges and rounding
const DAY = 86_400_000;
/** Why this payment seems to be entered already, or null: its invoices stand under Done, or the money is in RECEIVED. Such a payment is not offered again. */
export function alreadyIn(m: { party: string | null; amount: number; paid_on: string | null; lines: MailLine[] }, done: DoneInvoice[], open: OpenRow[]): string | null {
  const same = (a: string, b: string | null) => { const x = digits(a), y = digits(b ?? ""); return x !== "" && (x === y || (/^\d{2,5}$/.test(x) && y.split("/")[0] === x)); };
  const gone = m.lines.map((l) => done.find((d) => same(l.invoice, d.invoice_no) && alike(d.party, m.party)));
  if (gone.length && gone.every(Boolean)) return `${gone.map((d) => d!.invoice_no).join(", ")} ${gone.length === 1 ? "is" : "are"} under Done`;
  const kept = open.find((r) => (r.received ?? 0) > 0 && near(r.received!, m.amount) && alike(r.party, m.party) && (!m.lines.length || m.lines.some((l) => same(l.invoice, r.invoice_no))));
  if (kept) return `${kept.invoice_no} has this money already`;
  if (m.lines.length || !m.paid_on) return null;
  const at = Date.parse(m.paid_on);
  const hit = done.find((d) => alike(d.party, m.party) && near(d.last_pending || d.amount, m.amount) && (!d.done_on || (Date.parse(d.done_on) >= at - 3 * DAY && Date.parse(d.done_on) <= at + 45 * DAY)));
  return hit ? `${hit.invoice_no} of this amount is under Done` : null;
}
