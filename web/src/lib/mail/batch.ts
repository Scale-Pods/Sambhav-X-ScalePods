import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { serviceQuery } from "../db";
import { categoryRequest, jsonOf, outcomeRequest, RECENT_DAYS, ruleOutcome, saveCategory, saveOutcome, sinceDays, textOf, threadMessages, passing } from "./pipeline";

// Older mail goes to Anthropic's batch service: the same model and the same prompt as for new mail, at half the price, answered within a day.
// A conversation waiting for its answer is marked 'batched'. A new mail in it makes it 'pending' again, and the late answer is then ignored.

const SIZE = 500; // conversations in one batch: about what can be read from Gmail in one run
const MAX_OPEN = 20;
const READERS = 6; // conversations read from Gmail at once; each mailbox still keeps its own pace

export type Kind = "category" | "outcome";
const K = {
  category: { status: "classify_status", claimed: "classify_claimed_at", error: "classify_error", request: categoryRequest, save: saveCategory },
  outcome: { status: "outcome_status", claimed: "outcome_claimed_at", error: "outcome_error", request: outcomeRequest, save: saveOutcome },
} as const;

const message = (e: unknown) => (e instanceof Error ? e.message : String(e)).slice(0, 300);
const client = () => new Anthropic({ maxRetries: 2, timeout: 60_000 });
const setStatus = (kind: Kind, ids: string[], status: "pending" | "error", error: string | null = null) =>
  serviceQuery(`update public.mail_threads set ${K[kind].status} = $2, ${K[kind].error} = $3 where id = any($1::uuid[]) and ${K[kind].status} = 'batched'`, [ids, status, error]);

/** Saves the answers of every batch that has finished. Safe to run again after being cut off. */
// until the table that tracks the batches exists, older mail simply waits and nothing is sent
const tableExists = async () => !!(await serviceQuery<{ t: string | null }>(`select to_regclass('public.mail_batches')::text t`))[0]?.t;

export async function collectBatches(deadline: number): Promise<number> {
  if (!(await tableExists())) return 0;
  const open = await serviceQuery<{ id: string; kind: Kind }>(`select id, kind from public.mail_batches where done_at is null order by created_at`);
  let done = 0;
  for (const b of open) {
    if (Date.now() > deadline) break;
    if ((await client().messages.batches.retrieve(b.id)).processing_status !== "ended") continue;
    const k = K[b.kind];
    const waiting = new Set((await serviceQuery<{ id: string }>(`select id from public.mail_threads where ${k.status} = 'batched'`)).map((r) => r.id));
    let cut = false;
    for await (const r of await client().messages.batches.results(b.id)) {
      const id = r.custom_id;
      if (!waiting.has(id)) continue;
      if (Date.now() > deadline) { cut = true; break; }
      if (r.result.type === "succeeded") {
        try { await k.save(id, jsonOf(textOf(r.result.message))); done++; }
        catch (e) { await setStatus(b.kind, [id], "error", message(e)); }
      } else if (r.result.type === "errored") await setStatus(b.kind, [id], "error", "The batch could not answer this one.");
      else await setStatus(b.kind, [id], "pending"); // expired or cancelled: try again
    }
    if (cut) break;
    await serviceQuery(`update public.mail_batches set done_at = now() where id = $1`, [b.id]);
    await client().messages.batches.delete(b.id).catch(() => {}); // do not leave mail text with the service longer than needed
  }
  return done;
}

/** Takes older conversations that are waiting, reads them from Gmail and sends them off together. */
/** Is any older conversation waiting for this step? When none is, the other step need not leave it any time. */
export async function hasWaiting(boxIds: string[], kind: Kind): Promise<boolean> {
  const [r] = await serviceQuery<{ n: boolean }>(
    `select exists (select 1 from public.mail_threads where ${K[kind].status} = 'pending' and mailbox_id = any($1::uuid[])
       and last_message_at <= now() - $3 * interval '1 day' and last_message_at > now() - $2 * interval '1 day') n`, [boxIds, sinceDays(), RECENT_DAYS]);
  return !!r?.n;
}

export async function submitBatch(boxIds: string[], kind: Kind, deadline: number): Promise<number> {
  if (!(await tableExists())) return 0;
  const k = K[kind];
  // a batch always ends within a day: anything still waiting after that was lost on the way and is queued again
  await serviceQuery(`update public.mail_threads set ${k.status} = 'pending' where ${k.status} = 'batched' and ${k.claimed} < now() - interval '30 hours' and mailbox_id = any($1::uuid[])`, [boxIds]);
  const [open] = await serviceQuery<{ n: number }>(`select count(*)::int n from public.mail_batches where done_at is null`);
  if (open.n >= MAX_OPEN || Date.now() > deadline) return 0;

  const ids = (await serviceQuery<{ id: string }>(
    `update public.mail_threads set ${k.status} = 'batched', ${k.claimed} = now() where id in (
       select id from public.mail_threads where ${k.status} = 'pending' and mailbox_id = any($1::uuid[])
          and last_message_at <= now() - $3 * interval '1 day' and last_message_at > now() - $2 * interval '1 day'
        order by last_message_at desc limit ${SIZE} for update skip locked) returning id`, [boxIds, sinceDays(), RECENT_DAYS])).map((r) => r.id);

  const requests: Anthropic.Messages.Batches.BatchCreateParams.Request[] = [];
  let next = 0;
  const readers = Promise.all(Array.from({ length: READERS }, async () => {
    while (next < ids.length && Date.now() <= deadline) {
      const id = ids[next++];
      try {
        const msgs = await threadMessages(id);
        const rule = kind === "outcome" ? ruleOutcome(msgs) : null; // decided without the AI, so it costs nothing
        if (rule) await saveOutcome(id, rule);
        else requests.push({ custom_id: id, params: k.request(msgs) });
      } catch (e) {
        const reason = message(e);
        if (passing(reason)) await setStatus(kind, [id], "pending");
        else await setStatus(kind, [id], "error", reason);
      }
    }
  }));
  // a read that Gmail has slowed down can outlast the deadline by a minute: stop waiting for it, or the whole run is cut off with its claims unsent
  let timer: ReturnType<typeof setTimeout> | undefined;
  await Promise.race([readers, new Promise<void>((done) => { timer = setTimeout(done, Math.max(0, deadline - Date.now())); })]);
  clearTimeout(timer);
  readers.catch(() => {}); // a late failure was either recorded by its reader or leaves the conversation to the next run
  next = ids.length; // no reader starts another
  const sending = requests.slice();
  const sent = new Set(sending.map((r) => r.custom_id));
  const left = ids.filter((id) => !sent.has(id));
  if (left.length) await setStatus(kind, left, "pending"); // out of time: the next run takes them (only those still claimed)
  if (!sending.length) return 0;
  try {
    const batch = await client().messages.batches.create({ requests: sending });
    await serviceQuery(`insert into public.mail_batches (id, kind, requests) values ($1, $2, $3)`, [batch.id, kind, sending.length]);
  } catch (e) {
    await setStatus(kind, sending.map((r) => r.custom_id), "pending");
    throw e;
  }
  return sending.length;
}
