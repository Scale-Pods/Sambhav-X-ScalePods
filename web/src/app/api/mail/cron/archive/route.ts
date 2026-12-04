import { NextResponse, type NextRequest } from "next/server";
import { fromScheduler } from "@/lib/cronAuth";
import { archiveAll } from "@/lib/mail/archive";

export const maxDuration = 300;

/** Copies new mail, and the older history a slice at a time, into the database (vercel.json). */
export async function GET(req: NextRequest) {
  if (!fromScheduler(req)) return NextResponse.json({ error: "Not allowed" }, { status: 401 });
  const results = await archiveAll();
  return NextResponse.json({ ok: results.every((r) => !r.error), results });
}
