import { Suspense } from "react";
import { connection } from "next/server";
import { OrderForm } from "./OrderForm";
import { Card, Skeleton } from "@/components/ui";
import { canUploadDocs, currentStaff } from "@/lib/auth";
import { todayIST } from "@/lib/filters";
import { orderFormOptions } from "@/lib/orders";

export default function NewOrderPage() {
  return <Suspense fallback={<Card><Skeleton rows={12} /></Card>}><Body /></Suspense>;
}

const STEPS: [string, string][] = [
  ["Enter each order only once.", "Use the Google order form or this page, not both, or the order is counted twice."],
  ["Client details.", "Choose the company, then type the concern person, client name, PO number and dates. Attach the customer's PO, and the invoice if it is already made. Both can also be added later from All orders."],
  ["Order entries.", "One box for each grade and size. Write the size as you do in the form. Press “Add another item” for the next one."],
  ["Other details, charges, transport and testing.", "Tick what is needed. Write NA where there is no charge. Fields without a * can be left empty."],
  ["Press “Save order”.", "The order gets a number that starts with APP- and shows in All orders as Open."],
  ["When material goes out,", "open the order and press “Mark sent” on each item. When every item is sent the order shows Complete. Vehicle, transporter and the dispatch screenshot go under Dispatch on the same page, and the status can be chosen by hand."],
  ["Made a mistake?", "Open the order, press “Archive order” (owner, administrator or approver), then enter it again. Undo is offered for 15 seconds, and archived orders can be restored later from the three dots."],
];

async function Body() {
  await connection(); // today's date
  const me = await currentStaff();
  if (!canUploadDocs(me?.role)) return <Card><p className="px-5 py-10 text-center text-muted">Your login can see orders but cannot add them.</p></Card>;
  const options = await orderFormOptions();
  return (
    <div className="space-y-5">
      <details open className="rounded-lg border border-line bg-surface/60">
        <summary className="cursor-pointer select-none px-4 py-3 font-display text-[1.02rem] font-bold sm:px-5">How to put an order</summary>
        <ol className="list-decimal space-y-1.5 px-4 pb-4 pl-10 text-[0.92rem] leading-relaxed sm:pr-5 sm:pl-11">
          {STEPS.map(([first, rest]) => <li key={first}><span className="font-semibold">{first}</span> {rest}</li>)}
        </ol>
      </details>
      <OrderForm options={options} today={todayIST()} />
    </div>
  );
}
