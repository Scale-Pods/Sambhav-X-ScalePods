import Link from "next/link";
import { Plus } from "lucide-react";

/** The two lists of quotations (what the Email Tracker sheet holds, and what is made here) and the way to make one. */
export function QuoteTabs({ on }: { on: "tracker" | "made" }) {
  const tab = (k: typeof on, href: string, text: string) => <Link href={href} aria-current={on === k ? "page" : undefined} className={"rounded-full px-3.5 py-1.5 text-[0.88rem] font-medium " + (on === k ? "bg-brand-soft text-brand" : "text-muted hover:bg-surface hover:text-ink")}>{text}</Link>;
  return (
    <div className="mb-4 flex flex-wrap items-center gap-2">
      {tab("tracker", "/mail/quotations", "From the Email Tracker")}
      {tab("made", "/mail/quotations/made", "Made in the app")}
      <Link href="/mail/quotations/make" className="ml-auto inline-flex items-center gap-1.5 rounded-lg bg-brand px-4 py-2 text-sm font-medium text-white hover:bg-brand-dark"><Plus className="h-4 w-4" />Make a quotation</Link>
    </div>
  );
}
