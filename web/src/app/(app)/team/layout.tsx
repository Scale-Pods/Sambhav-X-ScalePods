import type { ReactNode } from "react";
import { Allowed } from "@/components/Allowed";
import { PageHeader } from "@/components/ui";

export default function TeamLayout({ children }: { children: ReactNode }) {
  return (
    <>
      <PageHeader
        title="Staff and access"
        hint="Who can sign in, and what each person sees. Changes take effect on their next page."
        help="These limits are applied where the data is stored, so they also hold for downloads, search and Digital Brain. Switching a person off keeps their name and everything they recorded."
      />
      <Allowed path="/team">{children}</Allowed>
    </>
  );
}
