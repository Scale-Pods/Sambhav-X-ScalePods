import { Suspense, type ReactNode } from "react";
import { Lock } from "lucide-react";
import { canOpen } from "@/lib/access";
import { currentStaff } from "@/lib/auth";
import { Card, Skeleton } from "@/components/ui";

export function NoAccess() {
  return <Card><p className="flex items-center gap-2 px-5 py-10 text-[0.95rem] text-muted"><Lock className="h-4 w-4" /> Your login does not include this part of the app. Ask your administrator if you need it.</p></Card>;
}

async function Check({ path, children }: { path: string; children: ReactNode }) {
  const me = await currentStaff().catch(() => null);
  return canOpen(me, path) ? <>{children}</> : <NoAccess />;
}

/** A section's layout: its pages show only to a person who has that part. */
export function Allowed({ path, children }: { path: string; children: ReactNode }) {
  return <Suspense fallback={<Card><Skeleton rows={8} /></Card>}><Check path={path}>{children}</Check></Suspense>;
}
