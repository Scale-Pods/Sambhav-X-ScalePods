import { Suspense, type ReactNode } from "react";
import { Allowed } from "@/components/Allowed";
import { SectionTabs } from "@/components/SectionTabs";

export default function StockCheckLayout({ children }: { children: ReactNode }) {
  return (
    <Allowed path="/stock-check">
      <Suspense fallback={null}><SectionTabs tabs={[["/stock-check", "Ask"], ["/stock-check/offer", "Offer list"]]} label="Stock check" keep={[]} /></Suspense>
      {children}
    </Allowed>
  );
}
