import { Suspense } from "react";
import { connection } from "next/server";
import { Card, Skeleton } from "@/components/ui";
import { PayTable, type Col } from "@/components/PayList";
import { canExport, currentStaff } from "@/lib/auth";
import { monthly, RULES, ruleValues, type MonthRow } from "@/lib/mail/tracker";
import { Rule } from "../Controls";
import { SubNav } from "../parts";

export const metadata = { title: "Mail study · Sambhav Stock" };

export default function StudyPage() {
  return <Suspense fallback={<Card><Skeleton rows={12} /></Card>}><Body /></Suspense>;
}

async function Body() {
  await connection();
  const me = await currentStaff().catch(() => null);
  const [rows, rules] = await Promise.all([monthly(), ruleValues()]);
  const cols: Col<MonthRow>[] = [
    { label: "Month", cell: (r) => new Date(r.month + "-01T00:00:00Z").toLocaleDateString("en-GB", { month: "short", year: "numeric", timeZone: "UTC" }) },
    { label: "Customer conversations", right: true, cell: (r) => r.conversations },
    { label: "Won", right: true, cell: (r) => r.won },
    { label: "Lost", right: true, cell: (r) => r.lost },
    { label: "No reply", right: true, cell: (r) => r.no_reply },
  ];
  return (
    <>
      <SubNav at="/mail/tracker/study" />
      {canExport(me?.role) && (
        <Card title="Rules for lead status" className="mb-5">
          <div className="space-y-2 px-5 py-4">{RULES.map(([k, label]) => <Rule key={k} name={k} label={label} value={rules.get(k) ?? 0} />)}</div>
        </Card>
      )}
      <Card title="Month by month"><PayTable cols={cols} rows={rows} empty="Nothing analysed yet." /></Card>
    </>
  );
}
