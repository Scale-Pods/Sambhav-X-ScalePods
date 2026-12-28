// Bank accounts: ours, that customers pay into, and the suppliers', that we pay into. Plain code, used by the server and by the screens.

export type Account = { holder: string; bank: string; branch: string; account: string; ifsc: string; type: string };
export type SavedAccount = Account & { id: string; side: "ours" | "supplier"; entity: "SPF" | "SAI" | null; party: string | null; source: "typed" | "bill"; invoice: string | null; by: string | null; on: string };
export const EMPTY: Account = { holder: "", bank: "", branch: "", account: "", ifsc: "", type: "Current" };
export const TYPES = ["Current", "Savings", "Cash credit", "Overdraft"];
export const canSaveBank = (role?: string) => ["owner", "admin", "approver", "accounts"].includes(role ?? "");
/** The last four digits, for places where the whole number is not needed. */
export const tail = (account: string) => `••${account.slice(-4)}`;
export const sameAccount = (a: Pick<Account, "account" | "ifsc">, b: Pick<Account, "account" | "ifsc">) => a.account.replace(/^0+/, "") === b.account.replace(/^0+/, "") && a.ifsc === b.ifsc;

const BANK_CODES: Record<string, RegExp> = { HDFC: /hdfc/i, ICIC: /icici/i, SBIN: /state bank|sbi/i, UTIB: /axis/i, KKBK: /kotak/i, PUNB: /punjab national|pnb/i, BARB: /baroda/i, IDIB: /indian bank/i, CNRB: /canara/i, UBIN: /union bank/i, YESB: /yes bank/i, IBKL: /idbi/i, INDB: /indusind/i, FDRL: /federal/i, BKID: /bank of india/i, CBIN: /central bank/i, MAHB: /maharashtra/i, SIBL: /south indian/i, KARB: /karnataka/i, RATN: /rbl|ratnakar/i };

/** The rules every bank reading must pass; each failure is a warning shown to the person. */
export function checkBank(r: { holder: string; bank: string; account: string; ifsc: string }, supplier?: string): string[] {
  const w: string[] = [];
  if (!r.holder.trim()) w.push("The account holder's name was not found.");
  if (!/^\d{9,18}$/.test(r.account)) w.push("The account number should be 9 to 18 digits; check it against the invoice.");
  if (!/^[A-Z]{4}0[A-Z0-9]{6}$/.test(r.ifsc)) w.push("The IFSC code is not in the right form (4 letters, a zero, 6 letters or digits); check it against the invoice.");
  else {
    const rule = BANK_CODES[r.ifsc.slice(0, 4)];
    if (rule && r.bank && !rule.test(r.bank)) w.push(`The IFSC starts with ${r.ifsc.slice(0, 4)} but the bank is written as “${r.bank}”: one of them is misread.`);
  }
  if (supplier && r.holder) {
    const words = (s: string) => s.toLowerCase().replace(/[^a-z0-9 ]/g, " ").split(/\s+/).filter((x) => x.length > 2 && !["pvt", "ltd", "limited", "private", "the", "and", "india"].includes(x));
    const a = new Set(words(supplier)), b = words(r.holder);
    if (a.size && b.length && !b.some((x) => a.has(x))) w.push(`The account holder “${r.holder}” does not look like the supplier “${supplier}”. Check that this is the right account.`);
  }
  return w;
}

/** What is wrong enough that it may not be saved. */
export const blocked = (a: Account): string | null => (!a.holder.trim() ? "Write the account holder's name." : !/^\d{9,18}$/.test(a.account) ? "The account number should be 9 to 18 digits." : !/^[A-Z]{4}0[A-Z0-9]{6}$/.test(a.ifsc) ? "The IFSC should be 4 letters, a zero, then 6 letters or digits." : !a.bank.trim() ? "Write the bank's name." : null);
