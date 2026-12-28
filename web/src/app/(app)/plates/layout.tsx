import type { ReactNode } from "react";
import { Allowed } from "@/components/Allowed";

export default function PlatesLayout({ children }: { children: ReactNode }) {
  return <Allowed path="/plates">{children}</Allowed>;
}
