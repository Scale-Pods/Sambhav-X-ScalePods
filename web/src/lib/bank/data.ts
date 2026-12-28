import "server-only";
import { q } from "../db";
import type { SavedAccount } from "./model";

// Reading the saved bank accounts (table bank_accounts, migration 20261231210000). Every reader answers "none" when they cannot be read, so the pages that only
// mention an account keep working.

const COLS = `b.id, b.side, b.entity, b.party, b.holder, b.bank, b.branch, b.account, b.ifsc, b.account_type "type", b.source, b.invoice_no invoice, s.full_name "by", to_char(b.created_at at time zone 'Asia/Kolkata', 'DD Mon YYYY') as "on"`;
const FROM = `from public.bank_accounts b left join public.staff s on s.id = b.created_by`;
/** A supplier's name as the accounts are matched: letters and digits only (the same as app.norm_text). */
export const partyKey = (s: string | null | undefined) => (s ?? "").toUpperCase().replace(/[^A-Z0-9]+/g, "");

export const savedAccounts = () => q<SavedAccount>(`select ${COLS} ${FROM} where b.closed_at is null order by b.side, b.entity desc, b.party`);
export const ourAccount = async (entity: "SPF" | "SAI"): Promise<SavedAccount | null> => (await q<SavedAccount>(`select ${COLS} ${FROM} where b.side = 'ours' and b.entity = $1 and b.closed_at is null`, [entity]).catch(() => []))[0] ?? null;
export const supplierAccount = async (party: string): Promise<SavedAccount | null> => (await q<SavedAccount>(`select ${COLS} ${FROM} where b.side = 'supplier' and app.norm_text(b.party) = app.norm_text($1) and b.closed_at is null`, [party]).catch(() => []))[0] ?? null;
/** The saved accounts of the suppliers on one page of a list, by partyKey. */
export async function accountsOf(parties: (string | null)[]): Promise<Map<string, SavedAccount>> {
  const keys = [...new Set(parties.map(partyKey).filter(Boolean))];
  if (!keys.length) return new Map();
  return new Map((await q<SavedAccount>(`select ${COLS} ${FROM} where b.side = 'supplier' and b.closed_at is null and app.norm_text(b.party) = any($1::text[])`, [keys]).catch(() => [])).map((a) => [partyKey(a.party), a]));
}

export type Waiting = { party: string; pending: number; invoices: number; invoice: string | null; link: string | null };
/** Suppliers with something still to pay and no saved account, the biggest amount first, each with its latest bill (the account can be read from it). */
export async function withoutAccount(): Promise<Waiting[]> {
  const rows = await q<{ party: string; pending: string; invoices: string; invoice: string | null; link: string | null }>(
    `with due as (select app.norm_text(vendor) k, min(btrim(vendor)) party, sum(pending) pending, count(*) n from public.v_payables where pending > 0 and coalesce(btrim(vendor), '') <> '' group by 1),
          bill as (select distinct on (app.norm_text(vendor)) app.norm_text(vendor) k, invoice_no, file_url from public.v_purchase_invoices where entry_no = 1 and coalesce(file_url, '') <> '' order by app.norm_text(vendor), invoice_date desc nulls last)
     select d.party, d.pending, d.n invoices, b.invoice_no invoice, b.file_url link from due d left join bill b on b.k = d.k
      where not exists (select 1 from public.bank_accounts a where a.side = 'supplier' and a.closed_at is null and app.norm_text(a.party) = d.k) order by d.pending desc limit 200`);
  return rows.map((r) => ({ party: r.party, pending: Number(r.pending), invoices: Number(r.invoices), invoice: r.invoice, link: r.link }));
}

export type Closed = { id: string; whose: string; account: string; bank: string; ifsc: string; from: string; until: string; by: string | null };
export const closedAccounts = () => q<Closed>(
  `select b.id, coalesce(b.party, b.entity) whose, b.account, b.bank, b.ifsc, to_char(b.created_at at time zone 'Asia/Kolkata', 'DD Mon YYYY') as "from", to_char(b.closed_at at time zone 'Asia/Kolkata', 'DD Mon YYYY') as until, s.full_name "by"
     from public.bank_accounts b left join public.staff s on s.id = b.closed_by where b.closed_at is not null order by b.closed_at desc limit 50`).catch(() => [] as Closed[]);
