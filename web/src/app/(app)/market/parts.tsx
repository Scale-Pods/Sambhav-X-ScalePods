import { Lock } from "lucide-react";
import { Badge, Card } from "@/components/ui";
import { relationLabel, statusLabel } from "@/lib/market/labels";

export const day = (iso: string | null) => (iso ? `${iso.slice(8, 10)}-${iso.slice(5, 7)}-${iso.slice(0, 4)}` : "-");

export const Locked = ({ children }: { children: string }) => (
  <Card><p className="flex items-center gap-2 px-5 py-10 text-[0.95rem] text-muted"><Lock className="h-4 w-4" /> {children}</p></Card>
);

// no line breaks inside a label: on a narrower screen "Not contacted" must not split into "Not contacte / d"
export const Tier = ({ tier }: { tier: string }) => <span className="whitespace-nowrap"><Badge tone={tier === "A" ? "warning" : tier === "B" ? "info" : "neutral"}>{tier}</Badge></span>;

export const Relation = ({ rel }: { rel: string }) => <span className="whitespace-nowrap"><Badge tone={rel === "customer" ? "ok" : rel === "new" ? "neutral" : "info"}>{relationLabel(rel)}</Badge></span>;

export const Status = ({ status }: { status: string }) => (
  <span className="whitespace-nowrap"><Badge tone={status === "converted" ? "ok" : status === "not_contacted" || status === "not_interested" ? "neutral" : "info"}>{statusLabel(status)}</Badge></span>
);
