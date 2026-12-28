import { canOpen } from "@/lib/access";
import { NoAccess } from "@/components/Allowed";
import { Suspense, type ReactNode } from "react";
import { Lock } from "lucide-react";
import { canDecide, canSeeBusiness, currentStaff } from "@/lib/auth";
import { PayTabs } from "@/components/PayTabs";
import { Card, PageHeader, Skeleton } from "@/components/ui";

export default function PaymentsLayout({ children }: { children: ReactNode }) {
  return (
    <>
      <PageHeader
        title="Invoices and payments" help="Figures come from the Payment Better sheets and from what is entered here. Due date = invoice date plus the credit days. Overdue means past that date and still unpaid. A payment marked here comes off what is owed; archiving a row takes it off these lists and totals and leaves the sheet as it is; restore it from Archived, under the three dots."
        hint="Sales and purchase invoices, expenses, and who owes what. Upload a bill or add it by hand, and mark money received or paid. What is in your Payment Better sheets is still copied in."
      />
      <Suspense fallback={<Card><Skeleton rows={8} /></Card>}>
        <Gate>{children}</Gate>
      </Suspense>
    </>
  );
}

/** Money pages are for the owner and administrators for now. */
async function Gate({ children }: { children: ReactNode }) {
  const me = await currentStaff();
  if (me && !canOpen(me, "/payments")) return <NoAccess />;
  if (!canSeeBusiness(me?.role)) {
    return <Card><p className="flex items-center gap-2 px-5 py-10 text-[0.95rem] text-muted"><Lock className="h-4 w-4" /> Invoices and payments are open to staff logins only.</p></Card>;
  }
  return (
    <>
      <Suspense fallback={null}><PayTabs canArchive={canDecide(me?.role)} /></Suspense>
      {children}
    </>
  );
}
