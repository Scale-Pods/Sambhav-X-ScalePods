import type { ReactNode } from "react";
import { Allowed } from "@/components/Allowed";

export default function LibraryLayout({ children }: { children: ReactNode }) {
  return <Allowed path="/library">{children}</Allowed>;
}
