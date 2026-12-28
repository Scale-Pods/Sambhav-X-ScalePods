import Link from "next/link";
import { Suspense } from "react";
import { ArrowLeft } from "lucide-react";
import { ArchivedList } from "@/components/archive/ArchivedList";
import { Card, PageHeader, Skeleton } from "@/components/ui";

export default function LibraryArchivedPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  return (
    <>
      <PageHeader title="Dumping ground" />
      <Link href="/library" className="mb-4 inline-flex items-center gap-1 text-[0.85rem] font-medium text-muted hover:text-ink"><ArrowLeft className="h-3.5 w-3.5" /> Dumping ground</Link>
      <Suspense fallback={<Card><Skeleton rows={8} /></Card>}>
        <ArchivedList section="library" base="/library/archived" title="Archived files" searchParams={searchParams} />
      </Suspense>
    </>
  );
}
