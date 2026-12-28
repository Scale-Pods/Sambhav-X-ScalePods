import type { ReactNode } from "react";
import { Allowed } from "@/components/Allowed";

export default function GstLayout({ children }: { children: ReactNode }) {
  return <Allowed path="/gst">{children}</Allowed>;
}
