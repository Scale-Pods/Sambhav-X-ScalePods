import type { ReactNode } from "react";
import { Allowed } from "@/components/Allowed";

export default function SummaryLayout({ children }: { children: ReactNode }) {
  return <Allowed path="/summary">{children}</Allowed>;
}
