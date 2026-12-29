import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";
import { Plus } from "lucide-react";
import { Badge, Card, Skeleton } from "@/components/ui";
import { PayTable, type Col } from "@/components/PayList";
import { AREAS, isAdmin, ROLES } from "@/lib/access";
import { currentStaff } from "@/lib/auth";
import { teamList, type Person } from "@/lib/team";
import { shownId } from "@/lib/userId";

export const metadata = { title: "Staff and access · Sambhav Stock" };

export default function TeamPage() {
  return <Suspense fallback={<Card><Skeleton rows={10} /></Card>}><Body /></Suspense>;
}

const roleName = (r: string) => ROLES.find(([v]) => v === r)?.[1] ?? r;
const sees = (p: Person) => {
  if (p.role === "owner" || p.role === "admin" || p.sections === null) return "Everything";
  return AREAS.filter(([k]) => p.sections!.includes(k)).map(([, t]) => t).join(", ") || "Nothing yet";
};

async function Body() {
  await connection();
  if (!isAdmin(await currentStaff().catch(() => null))) return null;
  const people = await teamList();
  const cols: Col<Person>[] = [
    { label: "Name", cell: (p) => <Link href={`/team/${p.id}`} className="font-semibold text-brand hover:underline">{p.full_name}</Link>, nowrap: false },
    { label: "Role", cell: (p) => roleName(p.role) },
    { label: "Sign-in", cell: (p) => !p.auth_user_id ? <Badge tone="neutral">No login yet</Badge> : (
      <span className="block">
        {shownId(p.email).split("@").flatMap((x, i) => (i ? [<wbr key={i} />, "@" + x] : [x]))} {!p.active && <Badge tone="warning">Switched off</Badge>}
        <span className="block text-[0.76rem] text-muted">{p.last_in ? `last in ${p.last_in}` : "not signed in yet"}</span>
      </span>
    ), nowrap: false },
    { label: "Sees", cell: sees, nowrap: false },
    { label: "Market", cell: (p) => {
      const parts = p.areas.map((a) => a.city ?? a.state);
      const text = [parts.length ? parts.join(", ") : "", p.assigned ? `${p.assigned} companies assigned` : ""].filter(Boolean).join(" · ");
      return text || <span className="text-muted">None</span>;
    }, nowrap: false },
    { label: "Actions", cell: (p) => <Link href={`/team/${p.id}`} className="whitespace-nowrap font-medium text-brand hover:underline">{p.auth_user_id ? "Change" : "Set up"}</Link> },
  ];
  const withLogin = people.filter((p) => p.auth_user_id).length;
  return (
    <Card title={`${people.length} people, ${withLogin} with a login`} aside={<Link href="/team/new" className="inline-flex items-center gap-1.5 rounded-md bg-brand px-3 py-1.5 text-[0.85rem] font-semibold text-white hover:bg-brand-dark"><Plus className="h-4 w-4" /> Add person</Link>}>
      <PayTable cols={cols} rows={people} />
    </Card>
  );
}
