import { NextResponse, type NextRequest } from "next/server";
import { fromScheduler } from "@/lib/cronAuth";
import { collectBatches, submitBatch } from "@/lib/mail/batch";
import { enrichClients, finalizeThreads, findCategories, findOutcomes, labelSenders } from "@/lib/mail/pipeline";
import { archiveBoxes } from "@/lib/mail/scope";

export const maxDuration = 300;

/** The AI steps on stored mail. Off unless MAIL_AI_PIPELINE=on. */
export async function GET(req: NextRequest) {
  if (!fromScheduler(req)) return NextResponse.json({ error: "Not allowed" }, { status: 401 });
  const ids = (await archiveBoxes()).map((b) => b.id);
  const threads = await finalizeThreads(ids, Date.now() + 30_000);
  if (process.env.MAIL_AI_PIPELINE !== "on") return NextResponse.json({ ok: true, threads, ai: "off" });
  const deadline = Date.now() + 230_000;
  const errors: string[] = [];
  const step = (p: Promise<number>) => p.catch((e) => { errors.push(e instanceof Error ? e.message.slice(0, 200) : "failed"); return 0; });
  const senders = await step(labelSenders(ids));
  const categories = await step(findCategories(ids, deadline));
  const outcomes = await step(findOutcomes(ids, deadline));
  const clients = await step(enrichClients(ids, deadline));
  // older mail, at half price: save what has come back, then send the next lot (categories get the first half of the time left)
  const collected = await step(collectBatches(deadline));
  const sentCategories = await step(submitBatch(ids, "category", Date.now() + Math.max(0, deadline - Date.now()) / 2));
  const sentOutcomes = await step(submitBatch(ids, "outcome", deadline));
  return NextResponse.json({ ok: errors.length === 0, threads, senders, categories, outcomes, clients, collected, sentCategories, sentOutcomes, errors });
}
