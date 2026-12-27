"use client";

import Link from "next/link";
import { useEffect, useRef } from "react";
import { usePathname } from "next/navigation";
import { Archive, MoreVertical } from "lucide-react";

/** The three dots at the right of a section's tabs. */
export function MoreMenu({ items }: { items: [string, string][] }) {
  const ref = useRef<HTMLDetailsElement>(null);
  const path = usePathname();
  useEffect(() => { if (ref.current) ref.current.open = false; }, [path]);
  return (
    <details ref={ref} className="relative ml-auto self-start">
      <summary className="cursor-pointer list-none rounded-md p-1.5 text-muted hover:bg-surface hover:text-ink [&::-webkit-details-marker]:hidden" aria-label="More" title="More">
        <MoreVertical className="h-5 w-5" />
      </summary>
      <div className="absolute right-0 z-30 mt-1 w-60 rounded-md border border-line bg-card py-1 shadow-lg">
        {items.map(([href, label]) => (
          <Link key={href} href={href} className="flex items-center gap-2 px-3 py-2 text-[0.9rem] font-medium text-ink hover:bg-surface"><Archive className="h-4 w-4 text-muted" /> {label}</Link>
        ))}
      </div>
    </details>
  );
}
