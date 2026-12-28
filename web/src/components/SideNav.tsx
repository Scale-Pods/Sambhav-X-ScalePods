import { BookOpenCheck, Factory, FileSpreadsheet, FileText, History, FolderArchive, Home, Landmark, Layers, ListChecks, Mail, Package, PackageSearch, Plug, ReceiptIndianRupee, ShieldAlert, Sparkles, Table2, Target, TrendingUp, Users } from "lucide-react";
import { canOpen } from "@/lib/access";
import { currentStaff } from "@/lib/auth";
import { NavLink } from "./NavLink";

const icon = "h-[1.15rem] w-[1.15rem] shrink-0";
const group = "px-3 pb-1.5 font-display text-[0.68rem] font-bold uppercase tracking-[0.14em] text-steel-muted group-data-[rail=true]/side:hidden";

const MENU = [
  ["Stock", [["/", "Overview", Home], ["/digital-brain", "Digital Brain", Sparkles], ["/forecasting", "Forecasting", TrendingUp], ["/connectors", "Connectors", Plug],
    ["/summary", "Summary", Table2], ["/plates", "Plates", Layers], ["/stock-check", "Stock check", PackageSearch], ["/mill-orders", "Mill orders", Factory], ["/library", "Dumping ground", FolderArchive]]],
  ["Business", [["/orders", "Orders & dispatch", Package], ["/mail", "Mail & leads", Mail], ["/payments", "Invoices & payments", ReceiptIndianRupee], ["/tally", "Tally", BookOpenCheck], ["/market", "Market", Target], ["/gst", "GST check", Landmark]]],
  ["Your sheets", [["/sheets", "Sheet view", FileSpreadsheet]]],
  ["Control", [["/review", "Needs review", ShieldAlert], ["/documents", "Documents", FileText], ["/drafts", "Drafts", ListChecks], ["/team", "Staff & access", Users], ["/activity", "Activity", History]]],
] as const;

/** The menu: each person sees only the parts their login includes. */
export async function SideNav() {
  const me = await currentStaff().catch(() => null);
  return (
    <>
      {MENU.map(([title, items]) => {
        const mine = items.filter(([href]) => canOpen(me, href));
        return mine.length === 0 ? null : (
          <div key={title} className="flex flex-col gap-1">
            <p className={group}>{title}</p>
            {mine.map(([href, label, Icon]) => <NavLink key={href} href={href}><Icon className={icon} />{label}</NavLink>)}
          </div>
        );
      })}
    </>
  );
}
