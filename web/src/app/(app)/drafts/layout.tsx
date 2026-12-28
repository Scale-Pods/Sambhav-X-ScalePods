import type { ReactNode } from "react";
import { Allowed } from "@/components/Allowed";

export default function DraftsLayout({ children }: { children: ReactNode }) {
  return <Allowed path="/drafts">{children}</Allowed>;
}
