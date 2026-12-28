import { canOpen } from "@/lib/access";
import { NoAccess } from "@/components/Allowed";
import { Suspense, type ReactNode } from "react";
import { Lock } from "lucide-react";
import { canDecide, canSeeBusiness, canUploadDocs, currentStaff } from "@/lib/auth";
import { OrderTabs } from "@/components/OrderTabs";
import { Card, PageHeader, Skeleton } from "@/components/ui";

export default function OrdersLayout({ children }: { children: ReactNode }) {
  return (
    <>
      <PageHeader
        title="Orders and dispatch" help="Open means at least one order line has not been sent; Complete means every line has. A status can also be chosen by hand, including Closed for an order with nothing more to send. Orders come from the order form (Dispatch FMS sheet), and can also be typed in under Add order. The vehicle register shows what left the yard."
        hint="Customer orders from your order form and Dispatch FMS sheet, which ones are still open, and the vehicle register. The sheet is copied in a few times a day and is never changed. Enter each order once: in the order form or under Add order."
      />
      <Suspense fallback={<Card><Skeleton rows={8} /></Card>}>
        <Gate>{children}</Gate>
      </Suspense>
    </>
  );
}

/** Open to every staff login; an outside partner login sees nothing here. */
async function Gate({ children }: { children: ReactNode }) {
  const me = await currentStaff();
  if (me && !canOpen(me, "/orders")) return <NoAccess />;
  if (!canSeeBusiness(me?.role)) {
    return <Card><p className="flex items-center gap-2 px-5 py-10 text-[0.95rem] text-muted"><Lock className="h-4 w-4" /> Orders and dispatch are open to staff logins only.</p></Card>;
  }
  return (
    <>
      <Suspense fallback={null}><OrderTabs canAdd={canUploadDocs(me?.role)} canArchive={canDecide(me?.role)} /></Suspense>
      {children}
    </>
  );
}
