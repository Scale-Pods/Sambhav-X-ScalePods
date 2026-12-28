import type { ReactNode } from "react";
import { Allowed } from "@/components/Allowed";

export default function ConnectorsLayout({ children }: { children: ReactNode }) {
  return <Allowed path="/connectors">{children}</Allowed>;
}
