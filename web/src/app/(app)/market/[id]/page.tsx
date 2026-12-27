import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { connection } from "next/server";
import { ArrowLeft } from "lucide-react";
import { canExport, canSeeBusiness, currentStaff } from "@/lib/auth";
import { Card, Skeleton, Th, td } from "@/components/ui";
import { rupees, rupeesShort } from "@/lib/money";
import { marketChoices, marketCompany, readFilters } from "@/lib/market/data";
import { RELEVANCE, SEGMENTS } from "@/lib/market/labels";
import { RemoveButton } from "@/components/RemoveButton";
import { AssignOne, FollowupForm } from "../Forms";
import { day, Locked, Relation, Status, Tier } from "../parts";

type P = Promise<{ id: string }>;

export default function CompanyPage({ params }: { params: P }) {
  return <Suspense fallback={<Card><Skeleton rows={10} /></Card>}><Body params={params} /></Suspense>;
}

async function Body({ params }: { params: P }) {
  await connection();
  const { id } = await params;
  const me = await currentStaff().catch(() => null);
  if (!canSeeBusiness(me?.role)) return <Locked>The market list is open to staff logins only.</Locked>;
  const admin = canExport(me?.role);
  const found = await marketCompany(id);
  if (!found) notFound();
  const { company: c, suppliers, notes, nearby } = found;
  const people = admin ? (await marketChoices(readFilters({}), true)).people : [];

  const facts: [string, string][] = [
    ["GSTIN", c.gstin], ["Kind", SEGMENTS[c.segment] ?? c.segment], ["Score", String(c.score)], ["Fit with our stock", RELEVANCE[c.relevance] ?? c.relevance],
    ["Buying value", c.value ? rupees(c.value) : "-"], ["Deals", String(c.txns)], ["Our sales to them", c.rel === "customer" ? `${rupees(c.billed)} on ${c.bills} bills, last ${day(c.lastBill)}` : "-"],
    ["Town", [c.city, c.state].filter(Boolean).join(", ")], ["Area", c.areas.join("; ")], ["PIN codes", c.pins.join(", ")], ["Address", c.address ?? ""], ["Tagged", c.territory.join(", ")],
  ];

  return (
    <div className="space-y-5">
      <div>
        <Link href="/market" className="mb-2 inline-flex items-center gap-1 text-[0.85rem] font-medium text-muted hover:text-ink"><ArrowLeft className="h-3.5 w-3.5" /> All companies</Link>
        <h1 className="font-display text-[1.5rem] font-extrabold leading-tight tracking-[-0.02em] sm:text-[1.8rem]">{c.name}</h1>
        <div className="mt-2 flex flex-wrap items-center gap-2"><Tier tier={c.tier} /><Relation rel={c.rel} /><Status status={c.status} /></div>
      </div>

      <Card title="Details" aside={admin ? <AssignOne companyId={c.id} assignedTo={c.assignedTo ?? ""} people={people} /> : <span className="text-[0.84rem] text-muted">{c.assignee}</span>}>
        <dl className="grid gap-x-6 gap-y-3 p-4 sm:grid-cols-2 sm:p-5 xl:grid-cols-3">
          {facts.filter(([, v]) => v).map(([label, value]) => (
            <div key={label}><dt className="text-[0.72rem] font-semibold uppercase tracking-wider text-muted">{label}</dt><dd className="mt-0.5 break-words text-[0.92rem]">{value}</dd></div>
          ))}
        </dl>
      </Card>

      <div className="grid gap-5 lg:grid-cols-2">
        <Card title="Materials they buy">
          {c.materials.length === 0 ? <p className="px-5 py-6 text-[0.92rem] text-muted">The file lists no materials for this company.</p> : (
            <ul className="max-h-72 list-disc space-y-1 overflow-auto py-4 pl-9 pr-5 text-[0.9rem]">{c.materials.map((m) => <li key={m}>{m}</li>)}</ul>
          )}
          {admin && suppliers.length > 0 && <p className="border-t border-line px-5 py-3 text-[0.88rem]"><span className="font-semibold">Supplied by:</span> {suppliers.join(", ")}</p>}
        </Card>

        <Card title="Follow-up">
          {me?.role !== "viewer" && <FollowupForm key={`${c.status}|${c.nextDate}`} companyId={c.id} status={c.status} nextDate={c.nextDate ?? ""} />}
          {notes.length > 0 && (
            <ul className="max-h-72 divide-y divide-line overflow-auto border-t border-line">
              {notes.map((n) => (
                <li key={n.id} className="px-5 py-3 text-[0.9rem]">
                  <span className="flex flex-wrap items-center gap-2">
                    <Status status={n.status} /><span className="text-[0.78rem] text-muted">{n.at}{n.by ? ` · ${n.by}` : ""}{n.nextDate ? ` · next ${day(n.nextDate)}` : ""}</span>
                    {(admin || n.staffId === me?.id) && <span className="ml-auto"><RemoveButton kind="market_note" id={n.id} icon label="Remove this entry" question="Remove this follow-up entry? The company goes back to what the entry before it said." /></span>}
                  </span>
                  {n.note && <span className="mt-1 block whitespace-pre-wrap">{n.note}</span>}
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      {nearby.length > 0 && (
        <Card title={`Nearby companies, same PIN code (${nearby.length === 15 ? "top 15" : nearby.length})`}>
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead className="border-b border-line"><tr><Th>Company</Th><Th>Tier</Th><Th right>Buying value</Th><Th>Buys</Th><Th>Tally</Th></tr></thead>
              <tbody className="divide-y divide-line">
                {nearby.map((n) => (
                  <tr key={n.id} className="align-top">
                    <td className={td}><Link href={`/market/${n.id}`} className="font-semibold hover:text-brand hover:underline">{n.name}</Link></td>
                    <td className={td}><Tier tier={n.tier} /></td>
                    <td className={td + " num text-right"}>{n.value ? rupeesShort(n.value) : "-"}</td>
                    <td className={td}>{n.groups.slice(0, 3).join(", ") || "-"}</td>
                    <td className={td}><Relation rel={n.rel} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}
    </div>
  );
}
