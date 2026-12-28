import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";
import { Badge, Card, Skeleton, td, Th } from "@/components/ui";
import { activity, activityPeople } from "@/lib/activity";
import { SECTIONS, type SectionKey } from "@/lib/activityText";

export const metadata = { title: "Activity · Sambhav Stock" };
type SP = Promise<Record<string, string | undefined>>;
const DAY = /^\d{4}-\d{2}-\d{2}$/, UUID = /^[0-9a-f-]{36}$/i;
const at = (v: string) => new Date(v).toLocaleString("en-GB", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Kolkata" });
const box = "rounded-md border border-line bg-field px-2 py-1.5 text-[0.9rem] text-ink";

export default function ActivityPage({ searchParams }: { searchParams: SP }) {
  return <Suspense fallback={<Card><Skeleton rows={12} /></Card>}><Body searchParams={searchParams} /></Suspense>;
}

async function Body({ searchParams }: { searchParams: SP }) {
  await connection();
  const sp = await searchParams;
  const f = {
    who: UUID.test(sp.who ?? "") ? sp.who : undefined,
    section: sp.section && sp.section in SECTIONS ? (sp.section as SectionKey) : undefined,
    from: DAY.test(sp.from ?? "") ? sp.from : undefined,
    to: DAY.test(sp.to ?? "") ? sp.to : undefined,
    page: Math.max(1, Math.trunc(Number(sp.page)) || 1),
  };
  const [people, { lines, more }] = await Promise.all([activityPeople(), activity(f)]);
  const filtered = f.who || f.section || f.from || f.to;
  const href = (page: number) => "/activity?" + new URLSearchParams(Object.entries({ who: f.who, section: f.section, from: f.from, to: f.to, page: page > 1 ? String(page) : undefined }).filter((x): x is [string, string] => !!x[1])).toString();
  return (
    <Card>
      <form action="/activity" className="flex flex-wrap items-end gap-3 border-b border-line px-5 py-4 text-[0.82rem] text-muted">
        <label>Person<select name="who" defaultValue={f.who ?? ""} className={box + " mt-1 block"}><option value="">Everyone</option>{people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
        <label>Section<select name="section" defaultValue={f.section ?? ""} className={box + " mt-1 block"}><option value="">All sections</option>{Object.entries(SECTIONS).map(([k, v]) => <option key={k} value={k}>{v[0]}</option>)}</select></label>
        <label>From<input type="date" name="from" defaultValue={f.from ?? ""} className={box + " mt-1 block"} /></label>
        <label>To<input type="date" name="to" defaultValue={f.to ?? ""} className={box + " mt-1 block"} /></label>
        <button type="submit" className="rounded-md bg-brand px-4 py-1.5 text-[0.9rem] font-semibold text-white hover:bg-brand-dark">Show</button>
        {filtered && <Link href="/activity" className="py-1.5 font-semibold text-brand hover:underline">Clear</Link>}
      </form>
      {lines.length === 0 ? <p className="px-5 py-10 text-center text-muted">Nothing recorded{filtered ? " for this choice" : " yet"}.</p> : (
        <table className="whole-words w-full">
          <thead className="border-b border-line bg-surface/60"><tr><Th>When</Th><Th>Who</Th><Th>What was done</Th><Th>Details</Th></tr></thead>
          <tbody className="divide-y divide-line">
            {lines.map((l) => (
              <tr key={l.key}>
                <td className={td + " whitespace-nowrap text-muted"}>{at(l.at)}</td>
                <td className={td + " font-semibold"}>{l.who}</td>
                <td className={td}><span className="font-medium">{l.what}</span>{l.section && <span className="ml-2"><Badge tone="neutral">{SECTIONS[l.section][0]}</Badge></span>}</td>
                <td className={td + " text-[0.88rem]"}>{l.detail || "-"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {(f.page > 1 || more) && (
        <div className="flex items-center justify-between border-t border-line px-5 py-3 text-sm text-muted">
          <span>Page {f.page}</span>
          <span className="flex gap-2">{f.page > 1 && <Link href={href(f.page - 1)} className="rounded-md border border-line px-3 py-1.5 font-medium hover:bg-surface">Newer</Link>}{more && <Link href={href(f.page + 1)} className="rounded-md border border-line px-3 py-1.5 font-medium hover:bg-surface">Older</Link>}</span>
        </div>
      )}
    </Card>
  );
}
