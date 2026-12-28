import { Suspense, type ReactNode } from "react";
import { Allowed } from "@/components/Allowed";
import { SectionTabs } from "@/components/SectionTabs";
import { canUploadDocs, currentStaff } from "@/lib/auth";

const LOOK: [string, string][] = [["/plates", "Plates"], ["/plates/entries", "Added by hand"]];

export default function PlatesLayout({ children }: { children: ReactNode }) {
  return (
    <Allowed path="/plates">
      <Suspense fallback={null}><Tabs /></Suspense>
      {children}
    </Allowed>
  );
}

async function Tabs() {
  const me = await currentStaff().catch(() => null);
  return <SectionTabs tabs={canUploadDocs(me?.role) ? [LOOK[0], ["/plates/add", "Add stock"], LOOK[1]] : LOOK} label="Plates" keep={[]} />;
}
