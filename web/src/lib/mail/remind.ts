import "server-only";
import { q } from "../db";
import { overdueDebtors } from "../reminders";
import { isOurs } from "./ours";

// Which customer is this conversation about? Asked when a payment reminder is written from inside a mail. The answers, surest first:
//   1. an invoice number in the subject or in the name of an attached file ("INVOICE NO : 1038/26-27")
//   2. the customer's name in the subject
//   3. an address of this conversation that an earlier reminder was sent to
//   4. an address of this conversation that an earlier invoice mail went to
//   5. the customer's name in the sender's mail domain (a guess)
// The person always sees which customer was found and why, and can choose another. A guess is only offered, never chosen for them: a statement must never go to
// the wrong company.

export type Entity = "SPF" | "SAI";
export type Guess = { party: string; entity: Entity; why: string; sure: boolean };
export type Owing = { party: string; entity: Entity; pending: number; invoices: number };
export type MailClue = { subjects: string[]; files: string[]; people: string[] };

const GENERIC = new Set(["gmail.com", "googlemail.com", "yahoo.com", "yahoo.co.in", "yahoo.in", "hotmail.com", "outlook.com", "live.com", "rediffmail.com", "icloud.com", "ymail.com"]);

const DROP = /\b(pvt|private|ltd|limited|llp|inc|co|company|corp|corporation|india|the|m\/s|messrs)\b/g;
/** A company's name without the parts people leave out or write differently. */
export const nameKey = (s: string) => s.toLowerCase().replace(/\([^)]*\)/g, " ").replace(/&/g, " and ").replace(/[^a-z0-9]+/g, " ").replace(DROP, " ").replace(/\band\b/g, " ").replace(/\s+/g, " ").trim();
/** Invoice numbers as written in a subject or a file name: 1038/26-27. */
export const invoiceNos = (s: string) => [...s.matchAll(/(?<![\d/-])(\d{1,5})\s*\/\s*(\d{2})-(\d{2})(?!\d)/g)].filter((m) => (Number(m[2]) + 1) % 100 === Number(m[3])).map((m) => `${Number(m[1])}/${m[2]}-${m[3]}`);
const holds = (text: string, name: string) => name.length >= 5 && ` ${text} `.includes(` ${name} `);

type Inv = { party: string; entity: string; invoice_no: string };
const ent = (e: string): Entity => (e === "SAI" ? "SAI" : "SPF");

/** Pure: the candidates from what was looked up, best first, no customer twice. */
export function rank(clue: MailClue, d: { invoices: Inv[]; parties: { party: string; entity: string }[]; remembered: string[]; earlier: string[] }): Guess[] {
  const out: Guess[] = [];
  const add = (party: string, entity: string, why: string, sure: boolean) => { if (!out.some((g) => g.party === party && g.entity === ent(entity))) out.push({ party, entity: ent(entity), why, sure }); };
  const said = nameKey(clue.subjects.concat(clue.files).join(" "));
  // the two companies number their invoices alike, so a number that fits both is settled by the name in the subject
  const byNo = d.invoices.map((i) => ({ ...i, named: holds(said, nameKey(i.party)) }));
  const clear = new Set(byNo.map((i) => i.party + i.entity)).size === 1;
  for (const i of byNo.filter((x) => x.named)) add(i.party, i.entity, `Invoice ${i.invoice_no} is in this conversation`, true);
  for (const p of d.parties) if (holds(said, nameKey(p.party))) add(p.party, p.entity, "The customer's name is in the subject", true);
  for (const i of byNo.filter((x) => !x.named)) add(i.party, i.entity, `Invoice ${i.invoice_no} is in this conversation`, clear);
  const low = (s: string) => s.trim().toLowerCase();
  for (const r of d.remembered) for (const p of d.parties) if (low(p.party) === low(r)) add(p.party, p.entity, "An earlier reminder went to an address in this conversation", true);
  // an address that got invoice mails of several customers (a transporter, an agent) says nothing sure
  const past = d.earlier.map(nameKey);
  const named = d.parties.filter((p) => { const k = nameKey(p.party); return past.some((s) => holds(s, k)); });
  const one = new Set(named.map((p) => p.party)).size === 1;
  for (const p of named) add(p.party, p.entity, one ? "Earlier invoice mails to this address name this customer" : "Invoice mails of several customers went to this address: please check", one);
  // the whole name must fit the domain: jindalsteel.com is not Jindal Stainless
  const domains = [...new Set(clue.people.filter((a) => !isOurs(a)).map((a) => a.toLowerCase().split("@")[1] ?? "").filter((x) => x && !GENERIC.has(x)))].map((x) => x.split(".")[0].replace(/[^a-z0-9]/g, "").replace(/(india|group|ltd|pvt)$/, "")).filter((x) => x.length >= 5);
  for (const p of d.parties) { const k = nameKey(p.party).replace(/ /g, ""); if (k.length >= 5 && domains.some((x) => k.startsWith(x) || x.startsWith(k))) add(p.party, p.entity, "The name looks like the mail address: please check", false); }
  return out.slice(0, 6);
}

export async function findCustomer(clue: MailClue): Promise<{ guesses: Guess[]; owing: Owing[] }> {
  const text = clue.subjects.concat(clue.files).join(" | ");
  const nos = [...new Set(invoiceNos(text))].slice(0, 20);
  const outside = [...new Set(clue.people.map((a) => a.toLowerCase()).filter((a) => !isOurs(a)))].slice(0, 30);
  const [owed, parties, invoices, remembered, earlier] = await Promise.all([
    overdueDebtors(null),
    q<{ party: string; entity: string }>(`select distinct party, entity from public.v_receivables where pending > 0 and coalesce(party, '') <> ''`),
    nos.length ? q<Inv>(`select distinct party, entity, invoice_no from public.v_receivables where invoice_no = any($1::text[]) and coalesce(party, '') <> ''`, [nos]) : Promise.resolve([]),
    outside.length ? q<{ party: string }>(`select party from public.customer_contacts where exists (select 1 from unnest($1::text[]) a where position(a in lower(to_emails || ',' || cc_emails)) > 0)`, [outside]).catch(() => []) : Promise.resolve([]),
    outside.length ? q<{ subject: string }>(
      `select distinct t.subject from public.mail_messages m join public.mail_threads t on t.id = m.thread_id
        where m.to_addresses && $1::text[] and m.direction = 'out' and t.subject ~* 'invoice no' and m.sent_at > now() - interval '400 days' limit 60`, [outside]).catch(() => []) : Promise.resolve([]),
  ]);
  return {
    guesses: rank(clue, { invoices, parties, remembered: remembered.map((r) => r.party), earlier: earlier.map((e) => e.subject) }),
    owing: owed.map((o) => ({ party: o.party, entity: o.entity, pending: o.pending, invoices: o.invoices })),
  };
}
