import Link from "next/link";
import { Suspense } from "react";
import { ArrowLeft } from "lucide-react";
import { ArchivedList } from "@/components/archive/ArchivedList";
import { Card, PageHeader, Skeleton } from "@/components/ui";

export default function MillArchivedPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  return (
    <>
      <PageHeader title="Mill orders and vehicle weights" />
      <Link href="/mill-orders" className="mb-4 inline-flex items-center gap-1 text-[0.85rem] font-medium text-muted hover:text-ink"><ArrowLeft className="h-3.5 w-3.5" /> Mill orders</Link>
      <Suspense fallback={<Card><Skeleton rows={8} /></Card>}>
        <ArchivedList section="mill" base="/mill-orders/archived" title="Archived mill orders" searchParams={searchParams} />
      </Suspense>
    </>
  );
}
