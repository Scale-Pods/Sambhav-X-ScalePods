import Link from "next/link";
import { Suspense, type ReactNode } from "react";
import { Search } from "lucide-react";
import { Logo } from "./Logo";
import { SideNav } from "./SideNav";
import { NavProgress } from "./NavProgress";
import { PhoneTables } from "./PhoneTables";
import { SidebarShell } from "./SidebarShell";
import { PeriodPill } from "./PeriodPill";
import { ThemeToggle } from "./ThemeToggle";
import { TopSearchGate } from "./TopSearchGate";
import { MillMailBell } from "./MillMailNav";
import { MobileMenu } from "./MobileMenu";
import { UserChip } from "./UserChip";
import { ViewToggle } from "./ViewToggle";
import { UndoToasts } from "./UndoToasts";

export function Shell({ children }: { children: ReactNode }) {
  // the menu is built once: the sidebar (large screens) and the slide-in menu (phones and tablets) show the same links
  const menu = (
        <Suspense fallback={<div className="flex-1" />}>
          <nav className="nav-scroll -mr-2 flex flex-1 flex-col gap-6 overflow-y-auto pr-2 group-data-[rail=true]/side:mr-0 group-data-[rail=true]/side:pr-0">
            <Suspense fallback={null}><SideNav /></Suspense>
          </nav>
        </Suspense>
  );
  const legal = (
    <p className="mt-3 flex gap-x-3 px-1 text-[0.72rem] text-steel-muted group-data-[rail=true]/side:hidden">
      <Link href="/privacy" className="hover:text-white hover:underline">Privacy</Link>
      <Link href="/terms" className="hover:text-white hover:underline">Terms</Link>
      <Link href="/welcome" className="hover:text-white hover:underline">About</Link>
    </p>
  );
  return (
    <div className="flex min-h-screen">
      <Suspense fallback={null}><NavProgress /></Suspense>
      <SidebarShell logo={<Logo variant="dark" priority />}>
        {menu}
        <div className="mt-4 group-data-[rail=true]/side:hidden border-l-2 border-accent bg-white/[0.04] px-3 py-2.5 text-[0.78rem] leading-snug text-steel-ink">
          <p className="font-semibold text-white">Practice data</p>
          <p className="mt-0.5 text-steel-muted">Loaded from your WB1 and WB2 sheets. Nothing here changes your sheets.</p>
        </div>
        {legal}
      </SidebarShell>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-10 flex flex-wrap items-center gap-2 border-b border-line bg-surface/90 px-3 py-2.5 backdrop-blur sm:flex-nowrap sm:gap-2 sm:px-4 sm:py-3 lg:gap-3 lg:px-8">
          <Suspense fallback={<span className="h-9 w-9 shrink-0 lg:hidden" />}>
          <MobileMenu
            logo={<Logo variant="dark" />}
            footer={
              <div className="flex flex-col gap-3">
                <div className="flex items-center justify-between gap-3 px-1 text-[0.85rem] text-steel-ink"><span>Dark mode</span><ThemeToggle className="!border-white/20 !text-steel-ink hover:!bg-white/10" /></div>
                <div className="px-1 text-steel-ink"><Suspense fallback={null}><UserChip stacked /></Suspense></div>
                {legal}
              </div>
            }
          >
            {menu}
          </MobileMenu>
          </Suspense>
          <Link href="/" className="w-28 shrink-0 sm:w-40 lg:hidden">
            <Logo />
          </Link>
          {/* on a phone the search sits on its own row under the buttons; from sm up the wrapper vanishes (display: contents) and the bar looks as before */}
          <div className="order-last w-full sm:order-none sm:contents">
          <Suspense fallback={
            <form action="/plates" className="relative ml-auto w-full max-w-md lg:ml-0">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
              <input name="q" placeholder="Search a plate, heat number or invoice, or ask a question" className="w-full rounded-md border border-line bg-field py-2 pl-9 pr-3 text-[0.95rem] placeholder:text-muted/80" />
            </form>
          }>
            <TopSearchGate />
          </Suspense>
          </div>
          <div className="ml-auto hidden items-center gap-3 sm:flex">
            <Suspense fallback={null}><PeriodPill /></Suspense>
          </div>
          <div className="ml-auto flex shrink-0 items-center gap-1.5 sm:contents">
            <Suspense fallback={null}><ViewToggle /></Suspense>
            <Suspense fallback={null}><MillMailBell /></Suspense>
          </div>
          <ThemeToggle className="max-sm:hidden" />
          <div className="max-sm:hidden">
            <Suspense fallback={<span className="h-9 w-9 rounded-full bg-line" />}>
              <UserChip />
            </Suspense>
          </div>
        </header>
        <main className="mx-auto w-full max-w-[110rem] flex-1 px-3 py-5 sm:px-8 sm:py-8 2xl:px-12">{children}</main>
        <PhoneTables />
      </div>
      <Suspense fallback={null}><UndoToasts /></Suspense>
    </div>
  );
}
