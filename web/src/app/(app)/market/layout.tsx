import type { ReactNode } from "react";
import { Allowed } from "@/components/Allowed";

export default function MarketLayout({ children }: { children: ReactNode }) {
  return <Allowed path="/market">{children}</Allowed>;
}
