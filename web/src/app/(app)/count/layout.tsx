import type { ReactNode } from "react";
import { Allowed } from "@/components/Allowed";

export default function CountLayout({ children }: { children: ReactNode }) {
  return <Allowed path="/count">{children}</Allowed>;
}
