import { Suspense } from "react";
import { ArchivedList } from "@/components/archive/ArchivedList";
import { Card, Skeleton } from "@/components/ui";

export default function OrdersArchivedPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  return (
    <Suspense fallback={<Card><Skeleton rows={8} /></Card>}>
      <ArchivedList section="orders" base="/orders/archived" title="Archived orders and vehicle trips" searchParams={searchParams} />
    </Suspense>
  );
}
