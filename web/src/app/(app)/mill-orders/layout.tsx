import type { ReactNode } from "react";
import { Allowed } from "@/components/Allowed";

export default function MillOrdersLayout({ children }: { children: ReactNode }) {
  return <Allowed path="/mill-orders">{children}</Allowed>;
}
