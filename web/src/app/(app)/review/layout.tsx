import type { ReactNode } from "react";
import { Allowed } from "@/components/Allowed";

export default function ReviewLayout({ children }: { children: ReactNode }) {
  return <Allowed path="/review">{children}</Allowed>;
}
