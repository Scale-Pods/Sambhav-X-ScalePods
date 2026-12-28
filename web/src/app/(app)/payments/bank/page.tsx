import { Suspense } from "react";
import { connection } from "next/server";
import { Card, Skeleton } from "@/components/ui";
import { currentStaff } from "@/lib/auth";
import { closedAccounts, savedAccounts, withoutAccount } from "@/lib/bank/data";
import { canSaveBank, tail } from "@/lib/bank/model";
import { OurAccount, Suppliers } from "./Accounts";

export const metadata = { title: "Bank details · Sambhav Stock" };

export default function BankPage() {
  return <Suspense fallback={<Card><Skeleton rows={10} /></Card>}><Body /></Suspense>;
}

async function Body() {
  await connection();
  const [me, accounts, waiting, closed] = await Promise.all([currentStaff().catch(() => null), savedAccounts().catch(() => null), withoutAccount().catch(() => []), closedAccounts()]);
  if (!accounts) return <Card><p className="px-5 py-10 text-center text-muted">The bank details could not be read just now. Please try again.</p></Card>;
  const edit = canSaveBank(me?.role), ours = (e: "SPF" | "SAI") => accounts.find((a) => a.side === "ours" && a.entity === e) ?? null;
  return (
    <div className="space-y-7">
      <section>
        <h2 className="font-display text-[1.2rem] font-bold">Our accounts</h2>
        <p className="mb-3 text-[0.9rem] text-muted">Where customers pay us. They are printed in every payment reminder of that company.</p>
        <div className="grid gap-4 lg:grid-cols-2"><OurAccount entity="SPF" name="Sambhav Pipes & Fittings" account={ours("SPF")} edit={edit} /><OurAccount entity="SAI" name="Sai Steel & Engineering" account={ours("SAI")} edit={edit} /></div>
      </section>
      <section>
        <h2 className="font-display text-[1.2rem] font-bold">Suppliers&apos; accounts</h2>
        <p className="mb-3 text-[0.9rem] text-muted">Where we pay suppliers. They fill the RTGS / NEFT form by themselves, and each new bill is compared with them.{!edit && " Only the owner, an administrator, an approver or accounts can change them."}</p>
        <Suppliers accounts={accounts.filter((a) => a.side === "supplier")} waiting={waiting} edit={edit} />
      </section>
      {closed.length > 0 && (
        <details className="rounded-lg border border-line bg-card px-4 py-3"><summary className="cursor-pointer text-[0.92rem] font-medium">Accounts no longer used ({closed.length})</summary>
          <ul className="mt-2 divide-y divide-line text-[0.86rem]">{closed.map((c) => <li key={c.id} className="flex flex-wrap gap-x-4 py-1.5"><span className="font-medium">{c.whose}</span><span className="font-mono">{tail(c.account)}</span><span>{c.bank}</span><span className="text-muted">{c.from} to {c.until}{c.by && `, changed by ${c.by}`}</span></li>)}</ul>
        </details>
      )}
    </div>
  );
}
