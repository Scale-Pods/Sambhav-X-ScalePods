import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { connection } from "next/server";
import { ArrowLeft } from "lucide-react";
import { Card, Skeleton } from "@/components/ui";
import { isAdmin } from "@/lib/access";
import { currentStaff } from "@/lib/auth";
import { marketPlaces, teamList } from "@/lib/team";
import { PersonForm } from "../PersonForm";

type P = Promise<{ id: string }>;

export default function PersonPage({ params }: { params: P }) {
  return <Suspense fallback={<Card><Skeleton rows={10} /></Card>}><Body params={params} /></Suspense>;
}

async function Body({ params }: { params: P }) {
  await connection();
  const { id } = await params;
  const me = await currentStaff().catch(() => null);
  if (!isAdmin(me)) return null;
  const [people, places] = await Promise.all([teamList(), marketPlaces()]);
  const person = id === "new" ? null : people.find((p) => p.id === id);
  if (person === undefined) notFound();
  return (
    <div className="space-y-4">
      <div>
        <Link href="/team" className="mb-2 inline-flex items-center gap-1 text-[0.85rem] font-medium text-muted hover:text-ink"><ArrowLeft className="h-3.5 w-3.5" /> All staff</Link>
        <h2 className="font-display text-[1.6rem] font-extrabold tracking-[-0.02em]">{person ? person.full_name : "Add a person"}</h2>
      </div>
      <PersonForm key={person?.id ?? "new"} person={person} places={places} self={!!person && person.id === me!.id} />
    </div>
  );
}
