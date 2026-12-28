import type { ReactNode } from "react";
import { Allowed } from "@/components/Allowed";

export default function StockCheckLayout({ children }: { children: ReactNode }) {
  return <Allowed path="/stock-check">{children}</Allowed>;
}
