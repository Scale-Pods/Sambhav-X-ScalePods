import type { ReactNode } from "react";
import { Allowed } from "@/components/Allowed";

export default function DigitalBrainLayout({ children }: { children: ReactNode }) {
  return <Allowed path="/digital-brain">{children}</Allowed>;
}
