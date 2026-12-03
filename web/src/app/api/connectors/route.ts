import { NextResponse } from "next/server";
import { canSeeBusiness, currentStaff } from "@/lib/auth";
import { getConnectorsStatus } from "@/lib/connectors";

export async function GET() {
  const me = await currentStaff().catch(() => null);
  if (!me) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  if (!canSeeBusiness(me.role)) return NextResponse.json({ error: "Your login may not see this." }, { status: 403 });
  const connectors = await getConnectorsStatus();
  return NextResponse.json({ connectors });
}
