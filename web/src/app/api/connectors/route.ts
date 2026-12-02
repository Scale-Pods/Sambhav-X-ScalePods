import { NextResponse } from "next/server";
import { currentStaff } from "@/lib/auth";
import { getConnectorsStatus } from "@/lib/connectors";

export async function GET() {
  const me = await currentStaff().catch(() => null);
  if (!me) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  const connectors = await getConnectorsStatus();
  return NextResponse.json({ connectors });
}
