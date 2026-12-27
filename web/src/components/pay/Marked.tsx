import { RemoveButton } from "@/components/RemoveButton";
import { Card, Th, td } from "@/components/ui";
import { canDecide, currentStaff } from "@/lib/auth";
import { q } from "@/lib/db";
import { date } from "@/lib/format";
import { rupees2 } from "@/lib/money";

type Row = { id: string; party: string | null; invoice_no: string | null; amount: string; paid_on: string; by: string | null };

/** The payments marked in the app on this side, newest first, so a wrong one can be found and removed. */
export async function Marked({ side, title }: { side: "in" | "out" | "exp"; title: string }) {
  const [me, rows] = await Promise.all([
    currentStaff(),
    q<Row>(`select p.id, p.party, p.invoice_no, p.amount, p.paid_on::text as paid_on, s.full_name as by
              from public.pay_payments p left join public.staff s on s.id = p.created_by where p.side = $1 order by p.created_at desc limit 100`, [side]),
  ]);
  if (rows.length === 0) return null;
  const removable = canDecide(me?.role);
  return (
    <Card title={title} className="mt-5">
      <div className="max-h-[24rem] overflow-auto">
        <table className="w-full">
          <thead className="sticky top-0 border-b border-line bg-card"><tr><Th>Date</Th><Th>Name</Th><Th>Invoice</Th><Th right>Amount</Th><Th>Marked by</Th>{removable && <th />}</tr></thead>
          <tbody className="divide-y divide-line">
            {rows.map((r) => (
              <tr key={r.id}>
                <td className={td + " whitespace-nowrap"}>{date(r.paid_on)}</td>
                <td className={td}>{r.party ?? "-"}</td>
                <td className={td}>{r.invoice_no ?? "-"}</td>
                <td className={td + " num whitespace-nowrap text-right"}>{rupees2(r.amount)}</td>
                <td className={td}>{r.by ?? "-"}</td>
                {removable && <td className={td + " text-right"}><RemoveButton kind="pay_payment" id={r.id} icon label="Remove this payment" done="Payment removed" question={`Remove the payment of ${rupees2(r.amount)}? The money goes back to pending.`} /></td>}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}
