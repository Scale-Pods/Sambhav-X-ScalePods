import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";
import { canExport, currentStaff } from "@/lib/auth";
import { Card, PageHeader, Skeleton, Th, td } from "@/components/ui";
import { SectionTabs } from "@/components/SectionTabs";
import { marketActivity } from "@/lib/market/data";
import { day, Locked, Status } from "../parts";
import { MARKET_TABS } from "../tabs";

export const metadata = { title: "Market team activity · Sambhav Stock" };

export default function ActivityPage() {
  return (
    <>
      <PageHeader title="Market" hint="Who holds which companies, what is due, and the latest calls and visits." />
      <Suspense fallback={<Card><Skeleton rows={10} /></Card>}><Body /></Suspense>
    </>
  );
}

async function Body() {
  await connection();
  const me = await currentStaff().catch(() => null);
  if (!canExport(me?.role)) return <Locked>Team activity is open to the owner and administrators only.</Locked>;
  const { people, upcoming, notes } = await marketActivity();
  const none = (text: string) => <p className="px-5 py-8 text-[0.95rem] text-muted">{text}</p>;

  return (
    <>
      <SectionTabs tabs={MARKET_TABS} label="Market" keep={[]} />
      <Card title="By person" className="mb-5">
        {people.length === 0 ? none("No company has been assigned yet. Filter the Companies tab and assign from there.") : (
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead className="border-b border-line"><tr>
                <Th>Person</Th><Th right>Companies</Th><Th right>Not contacted</Th><Th right>Called</Th><Th right>Meetings</Th><Th right>Quoted</Th><Th right>Converted</Th><Th right>Due</Th><Th>Last entry</Th>
              </tr></thead>
              <tbody className="divide-y divide-line">
                {people.map((p) => (
                  <tr key={p.id}>
                    <td className={td}><Link href={`/market?who=${p.id}`} className="font-semibold hover:text-brand hover:underline">{p.name}</Link></td>
                    {[p.total, p.open, p.contacted, p.meetings, p.quoted, p.converted, p.due].map((v, i) => <td key={i} className={td + " num text-right"}>{v.toLocaleString("en-IN")}</td>)}
                    <td className={td}>{p.last ?? "-"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <div className="grid gap-5 lg:grid-cols-2">
        <Card title="Follow-ups due or coming (14 days)">
          {upcoming.length === 0 ? none("Nothing is scheduled.") : (
            <ul className="max-h-[28rem] divide-y divide-line overflow-auto">
              {upcoming.map((c) => (
                <li key={c.id} className="flex flex-wrap items-center justify-between gap-2 px-5 py-3 text-[0.9rem]">
                  <span><Link href={`/market/${c.id}`} className="font-semibold hover:text-brand hover:underline">{c.name}</Link><span className="block text-[0.78rem] text-muted">{c.assignee ?? "Nobody"}</span></span>
                  <span className="flex items-center gap-2"><Status status={c.status} /><span className="num text-[0.82rem] text-muted">{day(c.nextDate)}</span></span>
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card title="Latest entries">
          {notes.length === 0 ? none("No calls or visits have been recorded yet.") : (
            <ul className="max-h-[28rem] divide-y divide-line overflow-auto">
              {notes.map((n) => (
                <li key={n.id} className="px-5 py-3 text-[0.9rem]">
                  <span className="flex flex-wrap items-center gap-2"><Link href={`/market/${n.companyId}`} className="font-semibold hover:text-brand hover:underline">{n.company}</Link><Status status={n.status} /></span>
                  <span className="block text-[0.78rem] text-muted">{n.at}{n.by ? ` · ${n.by}` : ""}</span>
                  {n.note && <span className="mt-1 block whitespace-pre-wrap">{n.note}</span>}
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </>
  );
}
