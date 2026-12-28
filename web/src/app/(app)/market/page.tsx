import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";
import { Download } from "lucide-react";
import { canExport, canSeeBusiness, currentStaff } from "@/lib/auth";
import { Card, PageHeader, Skeleton, Stat, Th, td } from "@/components/ui";
import { ParamSearch, ParamSelect } from "@/components/FilterBar";
import { SectionTabs } from "@/components/SectionTabs";
import { rupeesShort } from "@/lib/money";
import { marketChoices, marketList, PAGE_SIZE, readFilters, type Choice, type Company } from "@/lib/market/data";
import { RELATIONS, SEGMENTS, STATUSES, TIERS } from "@/lib/market/labels";
import { AssignShown } from "./Forms";
import { day, Locked, Relation, Status, Tier } from "./parts";
import { MARKET_TABS } from "./tabs";

export const metadata = { title: "Market · Sambhav Stock" };

type SP = Promise<Record<string, string | undefined>>;

export default function MarketPage({ searchParams }: { searchParams: SP }) {
  return (
    <>
      <PageHeader
        title="Market"
        hint="Companies that buy steel plate: who they are, what they buy, whether we already sell to them, and who is following up."
        help="The list comes from the prospect file Harshil shared. Each company is matched to Tally by its GSTIN, so one that has started buying from us shows as our customer after the next Tally sync. The buying value is the file's total for the company; the file does not say over what period."
      />
      <Suspense fallback={<Card><Skeleton rows={10} /></Card>}><Body searchParams={searchParams} /></Suspense>
    </>
  );
}

const counted = (all: string, list: Choice[]) => [{ value: "all", label: all }, ...list.map((c) => ({ value: c.value, label: `${c.value} (${c.n.toLocaleString("en-IN")})` }))];
const listed = (all: string, list: readonly (readonly [string, string])[]) => [{ value: "all", label: all }, ...list.map(([value, label]) => ({ value, label }))];

async function Body({ searchParams }: { searchParams: SP }) {
  await connection();
  const sp = await searchParams;
  const me = await currentStaff().catch(() => null);
  if (!canSeeBusiness(me?.role)) return <Locked>The market list is open to staff logins only.</Locked>;
  const admin = canExport(me?.role);
  const f = readFilters(sp);
  const [{ totals, rows }, choices] = await Promise.all([marketList(f), marketChoices(f, admin)]);
  const pages = Math.max(1, Math.ceil(totals.n / PAGE_SIZE));
  const page = Math.min(f.page, pages);

  const search = Object.fromEntries(Object.entries(sp).filter(([k, v]) => v && v !== "all" && k !== "page")) as Record<string, string>;
  const at = (n: number) => "/market?" + new URLSearchParams({ ...search, page: String(n) }).toString();

  return (
    <>
      {admin && <SectionTabs tabs={MARKET_TABS} label="Market" keep={[]} />}
      {!admin && <p className="mb-4 text-[0.9rem] text-muted">These are the companies in your states and towns, and those assigned to you.</p>}
      <div className="mb-5 flex flex-wrap items-center gap-x-4 gap-y-3">
        <ParamSearch placeholder="Name, GSTIN, area or PIN code" value={f.q} />
        <ParamSelect name="tier" label="Tier" value={f.tier || "all"} options={listed("All", TIERS)} />
        <ParamSelect name="rel" label="Tally" value={f.rel || "all"} options={listed("All", RELATIONS)} />
        <ParamSelect name="material" label="Buys" value={f.material || "all"} options={counted("Any material", choices.materials)} />
        <ParamSelect name="state" label="State" value={f.state || "all"} options={counted("All states", choices.states)} />
        {f.state && <ParamSelect name="city" label="Town" value={f.city || "all"} options={counted("All towns", choices.cities)} />}
        <ParamSelect name="segment" label="Kind" value={f.segment || "all"} options={listed("All", Object.entries(SEGMENTS))} />
        <ParamSelect name="status" label="Follow-up" value={f.status || "all"} options={[...listed("Any status", STATUSES), { value: "due", label: "Due today or late" }]} />
        <ParamSelect name="territory" label="Tagged" value={f.territory || "all"} options={counted("Any tag", choices.territories)} />
        {admin && <ParamSelect name="who" label="Assigned to" value={f.who || "all"} options={[{ value: "all", label: "Anyone" }, { value: "none", label: "Nobody yet" }, ...choices.people.map((p) => ({ value: p.id, label: p.name }))]} />}
        {admin && <ParamSelect name="competitor" label="Supplied by" value={f.competitor || "all"} options={counted("Any supplier", choices.competitors)} />}
        <ParamSelect name="sort" label="Order by" value={f.sort} options={[{ value: "value", label: "Buying value" }, { value: "score", label: "Score" }, { value: "billed", label: "Our sales" }, { value: "next", label: "Follow-up date" }, { value: "name", label: "Name" }]} />
        {Object.keys(search).some((k) => k !== "sort") && <Link href="/market" className="text-[0.82rem] font-medium text-muted underline underline-offset-2 hover:text-ink">Clear filters</Link>}
      </div>

      <div className="mb-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
        <Stat label="Companies" value={totals.n.toLocaleString("en-IN")} />
        <Stat label="Tier A" value={totals.tierA.toLocaleString("en-IN")} />
        <Stat label="Already our customers" value={totals.customers.toLocaleString("en-IN")} />
        <Stat label="Their buying value" value={rupeesShort(totals.value)} info="The total the file shows for these companies. It does not say over what period." />
        <Stat label="Follow-ups due" value={totals.due.toLocaleString("en-IN")} />
      </div>

      {admin && (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <AssignShown key={JSON.stringify(search)} search={search} count={totals.n} people={choices.people} />
          <a href={`/api/export/market?${new URLSearchParams(search)}`} className="inline-flex items-center gap-1.5 rounded-md border border-line px-3 py-1.5 text-[0.85rem] font-medium text-ink hover:bg-surface">
            <Download className="h-4 w-4" /> Download list
          </a>
        </div>
      )}

      <Card>
        {rows.length === 0 ? (
          <p className="px-5 py-10 text-[0.95rem] text-muted">{admin || Object.keys(search).length > 0 ? "No company matches these filters." : "No company has been assigned to you yet."}</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead className="border-b border-line"><tr>
                <Th>Company</Th><Th>Tier</Th><Th right>Buying value</Th><Th>Buys</Th><Th>Tally</Th><Th>Follow-up</Th>{admin && <Th>Assigned to</Th>}
              </tr></thead>
              <tbody className="divide-y divide-line">{rows.map((r) => <Row key={r.id} r={r} admin={admin} />)}</tbody>
            </table>
          </div>
        )}
        {pages > 1 && (
          <div className="flex items-center justify-between gap-3 border-t border-line px-4 py-3 text-[0.85rem] text-muted">
            <span>Page {page} of {pages}</span>
            <span className="flex gap-2">
              {page > 1 && <Link href={at(page - 1)} className="rounded-md border border-line px-3 py-1.5 font-medium hover:bg-surface">Previous</Link>}
              {page < pages && <Link href={at(page + 1)} className="rounded-md border border-line px-3 py-1.5 font-medium hover:bg-surface">Next</Link>}
            </span>
          </div>
        )}
      </Card>
    </>
  );
}

function Row({ r, admin }: { r: Company; admin: boolean }) {
  return (
    <tr className="align-top">
      <td className={td}>
        <Link href={`/market/${r.id}`} className="font-semibold text-ink hover:text-brand hover:underline">{r.name}</Link>
        <span className="block text-[0.78rem] text-muted">{[r.city, r.state].filter(Boolean).join(", ")} · {r.gstin}</span>
      </td>
      <td className={td}><Tier tier={r.tier} /></td>
      <td className={td + " num whitespace-nowrap text-right"}>{r.value ? rupeesShort(r.value) : "-"}<span className="block text-[0.76rem] text-muted">{r.txns} deals</span></td>
      <td className={td}>{r.groups.slice(0, 3).join(", ") || "-"}{r.groups.length > 3 && <span className="text-muted"> +{r.groups.length - 3}</span>}</td>
      <td className={td}><Relation rel={r.rel} />{r.rel === "customer" && <span className="mt-0.5 block text-[0.76rem] text-muted">{rupeesShort(r.billed)}, last {day(r.lastBill)}</span>}</td>
      <td className={td}><Status status={r.status} />{r.nextDate && <span className="mt-0.5 block text-[0.76rem] text-muted">{day(r.nextDate)}</span>}</td>
      {admin && <td className={td}>{r.assignee ?? <span className="text-muted">-</span>}</td>}
    </tr>
  );
}
