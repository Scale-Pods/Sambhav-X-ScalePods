import type { ReactNode } from "react";
import { Allowed } from "@/components/Allowed";

export default function ForecastingLayout({ children }: { children: ReactNode }) {
  return <Allowed path="/forecasting">{children}</Allowed>;
}
