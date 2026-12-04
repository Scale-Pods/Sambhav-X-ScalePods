import { NextResponse, type NextRequest } from "next/server";
import { fromScheduler } from "@/lib/cronAuth";
import { clientRecords, dailyStatus, queueOutcomes } from "@/lib/mail/pipeline";
import { archiveBoxes } from "@/lib/mail/scope";

export const maxDuration = 300;

/** Client records, lead and client status, and the queue for outcome reading. No AI. */
export async function GET(req: NextRequest) {
  if (!fromScheduler(req)) return NextResponse.json({ error: "Not allowed" }, { status: 401 });
  const ids = (await archiveBoxes()).map((b) => b.id);
  await clientRecords(ids);
  const queued = await queueOutcomes(ids);
  await dailyStatus(ids);
  return NextResponse.json({ ok: true, queued });
}
