import type { ReactNode } from "react";
import { Allowed } from "@/components/Allowed";
import { PageHeader } from "@/components/ui";

export default function ActivityLayout({ children }: { children: ReactNode }) {
  return (
    <>
      <PageHeader
        title="Activity"
        hint="Who added, changed, archived or removed what, and when."
        help="Only things done by a person in the app are listed. What comes in by itself (the Google Sheets copy, mail reading, Tally) is not. One press of a button is one line, even when it saved many rows. Private Digital Brain chats are never listed."
      />
      <Allowed path="/activity">{children}</Allowed>
    </>
  );
}
