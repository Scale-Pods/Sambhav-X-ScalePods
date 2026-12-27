import { Suspense } from "react";
import { ArchivedList } from "@/components/archive/ArchivedList";
import { Card, Skeleton } from "@/components/ui";

export default function PaymentsArchivedPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  return (
    <Suspense fallback={<Card><Skeleton rows={8} /></Card>}>
      <ArchivedList section="payments" base="/payments/archived" title="Archived invoices and payments" searchParams={searchParams} />
    </Suspense>
  );
}
