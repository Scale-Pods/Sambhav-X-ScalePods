import { NextResponse, type NextRequest } from "next/server";
import { fromScheduler } from "@/lib/cronAuth";
import { collectBatches, hasWaiting, submitBatch } from "@/lib/mail/batch";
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
  // Two lines of work side by side. Before, older mail waited for the newest mail's live steps and got only the seconds left over.
  // They cannot take the same conversation: each claims what it works on, and a claimed one is skipped by the other.
  const newest = async () => ({
    senders: await step(labelSenders(ids)),
    categories: await step(findCategories(ids, deadline)),
    outcomes: await step(findOutcomes(ids, deadline)),
    clients: await step(enrichClients(ids, deadline)),
  });
  // older mail, at half price: save what has come back, then send the next lot (categories leave half the time only if outcomes are waiting)
  const older = async () => {
    const collected = await step(collectBatches(deadline));
    const stop = deadline - 20_000; // leaves room to send the batch before the route's time limit
    const share = (await hasWaiting(ids, "outcome").catch(() => true)) ? 2 : 1;
    const sentCategories = await step(submitBatch(ids, "category", Date.now() + Math.max(0, stop - Date.now()) / share));
    const sentOutcomes = await step(submitBatch(ids, "outcome", stop));
    return { collected, sentCategories, sentOutcomes };
  };
  const [live, batched] = await Promise.all([newest(), older()]);
  return NextResponse.json({ ok: errors.length === 0, threads, ...live, ...batched, errors });
}
