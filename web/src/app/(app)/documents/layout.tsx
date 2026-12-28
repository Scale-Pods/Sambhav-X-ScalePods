import type { ReactNode } from "react";
import { Allowed } from "@/components/Allowed";

export default function DocumentsLayout({ children }: { children: ReactNode }) {
  return <Allowed path="/documents">{children}</Allowed>;
}
