import { NextResponse, type NextRequest } from "next/server";
import { canSeeBusiness, currentStaff } from "@/lib/auth";
import { COL_RE } from "@/lib/colstate";
import { brokerageList, expensesList, gpayList, payablesList, pettyList, purchasesList, readPayParams, receivablesList, salesList, type Page } from "@/lib/payments";
import { ordersList, readOrderParams, tripsList } from "@/lib/orders";
import { clientsList, inboxList, leadsList, quotesList, readMailParams } from "@/lib/mail";

type Sp = Record<string, string | string[] | undefined>;
// each list's own filters come from the same address as its page, so the values offered match what the page shows
const LISTS: Record<string, (sp: Sp, col: string) => Promise<Page<unknown>>> = {
  "pay-sales": (sp, col) => salesList({ ...readPayParams(sp), valuesFor: col }),
  "pay-purchases": (sp, col) => purchasesList({ ...readPayParams(sp), valuesFor: col }),
  "pay-expenses": (sp, col) => expensesList({ ...readPayParams(sp), valuesFor: col }),
  "pay-receivables": (sp, col) => receivablesList({ ...readPayParams(sp), valuesFor: col }),
  "pay-payables": (sp, col) => payablesList({ ...readPayParams(sp), valuesFor: col }),
  "pay-gpay": (sp, col) => gpayList({ ...readPayParams(sp), valuesFor: col }),
  "pay-cash": (sp, col) => pettyList({ ...readPayParams(sp), valuesFor: col }),
  "pay-brokerage": (sp, col) => brokerageList({ ...readPayParams(sp), valuesFor: col }),
  "orders": (sp, col) => ordersList({ ...readOrderParams(sp), valuesFor: col }),
  "trips": (sp, col) => tripsList({ ...readOrderParams(sp), valuesFor: col }),
  "mail-quotes": (sp, col) => quotesList({ ...readMailParams(sp), valuesFor: col }),
  "mail-leads": (sp, col) => leadsList({ ...readMailParams(sp), valuesFor: col }),
  "mail-clients": (sp, col) => clientsList({ ...readMailParams(sp, "all"), valuesFor: col }),
  "mail-inbox": (sp, col) => inboxList({ ...readMailParams(sp), valuesFor: col }),
};

/** The values of one column of a list (under the list's other filters), with counts, for the column's filter menu. */
export async function GET(req: NextRequest) {
  const me = await currentStaff().catch(() => null);
  if (!me) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  if (!canSeeBusiness(me.role)) return NextResponse.json({ error: "Not allowed" }, { status: 403 });
  const sp = Object.fromEntries(req.nextUrl.searchParams) as Sp;
  const run = LISTS[String(sp.list ?? "")], col = String(sp.col ?? "");
  if (!run || !COL_RE.test(col)) return NextResponse.json({ error: "Bad request" }, { status: 400 });
  try {
    const page = await run(sp, col);
    return NextResponse.json({ values: page.values ?? [] }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (e) {
    console.error(`[colvalues] ${sp.list}/${col}: ${e instanceof Error ? e.message : "failed"}`);
    return NextResponse.json({ error: "The values could not be read" }, { status: 500 });
  }
}
