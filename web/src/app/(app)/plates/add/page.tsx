import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";
import { Card, PageHeader, Skeleton } from "@/components/ui";
import { canUploadDocs, currentStaff } from "@/lib/auth";
import { has } from "@/lib/access";
import { todayIST } from "@/lib/filters";
import { plateChoice, stockTabs } from "@/lib/stockEntry";
import { AddStock } from "./AddStock";

export const metadata = { title: "Add stock · Sambhav Stock" };
type SP = Promise<Record<string, string | undefined>>;

export default function AddStockPage({ searchParams }: { searchParams: SP }) {
  return (
    <>
      <PageHeader title="Add stock" hint="Type in plates you bought or sold. Your name, the date and the time are saved with every entry." />
      <Suspense fallback={<Card><Skeleton rows={12} /></Card>}><Body searchParams={searchParams} /></Suspense>
    </>
  );
}

const li = "leading-relaxed";
function Guide({ mail }: { mail: boolean }) {
  return (
    <details className="rounded-lg border border-line bg-surface/60">
      <summary className="cursor-pointer select-none px-4 py-3 font-display text-[1.02rem] font-bold sm:px-5">How to add stock</summary>
      <div className="grid gap-x-8 gap-y-4 px-4 pb-4 text-[0.92rem] sm:px-5 lg:grid-cols-2">
        <div>
          <p className="font-semibold">Plates that came in</p>
          <ol className="mt-1 list-decimal space-y-1 pl-5">
            <li className={li}>Choose <b>Plates bought</b>, then the grade tab, as in your sheet.</li>
            <li className={li}>Write the date, and the supplier and invoice number if you have them.</li>
            <li className={li}>Fill one box per heat or plate number: thickness, width, length, pieces. The weight is worked out from the size. Type over it if the invoice says something else.</li>
            <li className={li}>Press <b>Save</b>. The plates show at once in Plates, Stock check and the stock sheet.</li>
          </ol>
        </div>
        <div>
          <p className="font-semibold">Plates that went out</p>
          <ol className="mt-1 list-decimal space-y-1 pl-5">
            <li className={li}>Choose <b>Plates sold</b>, and write the date and the challan or invoice number.</li>
            <li className={li}>Type the heat or plate number and pick the plate from the list. It shows what is left.</li>
            <li className={li}>Write the pieces and the weight, then press <b>Save</b>. The balance goes down at once.</li>
          </ol>
        </div>
        <div>
          <p className="font-semibold">From a mail or a challan</p>
          <ul className="mt-1 list-disc space-y-1 pl-5">
            <li className={li}>The mill&apos;s dispatch mail is read by itself. {mail ? <Link href="/mail/dispatch" className="font-semibold text-brand hover:underline">Open the mill mails</Link> : "Someone with the Mail section opens it"} and press Approve; its plates are added, so do not type them in here too.</li>
            <li className={li}>A challan uploaded under Documents can be posted to stock from there.</li>
          </ul>
        </div>
        <div>
          <p className="font-semibold">Good to know</p>
          <ul className="mt-1 list-disc space-y-1 pl-5">
            <li className={li}>The stock sheets are still copied every three hours. A plate or challan that is both here and in the sheet is recognised by its number and counted once.</li>
            <li className={li}>Made a mistake? Press Undo right after saving, or open <Link href="/plates/entries" className="font-semibold text-brand hover:underline">Added by hand</Link> and press Remove. You can remove your own entry for ten minutes; after that the owner, an administrator or an approver can.</li>
            <li className={li}>Nothing is wiped: a removed entry stays in that list with the name of who removed it.</li>
          </ul>
        </div>
      </div>
    </details>
  );
}

async function Body({ searchParams }: { searchParams: SP }) {
  await connection(); // today's date
  const [sp, me] = await Promise.all([searchParams, currentStaff()]);
  if (!canUploadDocs(me?.role)) return <Card><p className="px-5 py-10 text-center text-muted">Your login can see stock but cannot add it.</p></Card>;
  const lot = Number(sp.plate);
  const [tabs, plate] = await Promise.all([stockTabs(), Number.isInteger(lot) && lot > 0 ? plateChoice(lot) : null]);
  return (
    <div className="space-y-5">
      <Guide mail={has(me, "mail")} />
      <AddStock key={plate?.id ?? "new"} tabs={tabs} today={todayIST()} me={me!.full_name} plate={plate} start={sp.do === "sale" || plate ? "sell" : "add"} startTab={sp.tab} startBook={sp.book} />
    </div>
  );
}
