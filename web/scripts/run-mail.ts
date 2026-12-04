// Runs the mail copy and the mail flows from this computer for ONE mailbox, in the order of the n8n flows. Safe to stop and start again.
//   npx tsx --conditions=react-server --require ./scripts/stub-server-only.cjs --env-file=.env.local scripts/run-mail.ts <mailbox address> [--ai]
// --ai also runs the AI steps (sender labels, categories, client details, won / lost): sends mail text to Anthropic and costs money.
import { archiveAll } from "../src/lib/mail/archive";
import { clientRecords, dailyStatus, enrichClients, finalizeThreads, findCategories, findOutcomes, labelSenders, queueOutcomes } from "../src/lib/mail/pipeline";
import { archiveBoxes } from "../src/lib/mail/scope";
import { serviceQuery } from "../src/lib/db";

async function main() {
  const address = process.argv[2]?.toLowerCase();
  const ai = process.argv.includes("--ai");
  if (!address || address.startsWith("-")) throw new Error("Give the mailbox address");
  const need = ["DATABASE_URL", "GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET", "MAIL_TOKEN_KEY", "NEXT_PUBLIC_SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY", ...(ai ? ["ANTHROPIC_API_KEY"] : [])].filter((k) => !process.env[k]);
  if (need.length) throw new Error(`Missing in web/.env.local: ${need.join(", ")}`);
  process.env.MAIL_ONLY_ADDRESS = address;
  process.env.MAIL_BACKFILL = "on"; // running this by hand means: fetch the history
  const ids = (await archiveBoxes()).map((b) => b.id);
  if (ids.length !== 1) throw new Error(`${address} is not a connected mailbox this app handles`);

  for (;;) {
    const [r] = await archiveAll(600_000);
    console.log(JSON.stringify(r));
    if (r.error) throw new Error(r.error);
    if (r.backfillDone || (await archiveBoxes())[0].backfill_done) break;
  }
  while (await finalizeThreads(ids)) { /* until every thread's dates are worked out */ }

  const drain = async (name: string, step: () => Promise<number>) => {
    let total = 0;
    for (let n = await step(); n > 0; n = await step()) { total += n; console.log(`${name}: ${total}`); }
  };
  const later = () => Date.now() + 600_000;
  if (ai) {
    await drain("senders labelled", () => labelSenders(ids));
    await drain("threads categorised", () => findCategories(ids, later()));
  }
  await clientRecords(ids);
  if (ai) await drain("clients filled in", () => enrichClients(ids, later()));
  console.log(`queued for outcome: ${await queueOutcomes(ids)}`);
  if (ai) await drain("outcomes read", () => findOutcomes(ids, later()));
  await dailyStatus(ids);

  console.log(await serviceQuery(`select count(*)::int months, sum(gmail_count)::int gmail, sum(stored_count)::int stored from public.mail_backfill_months where mailbox_id = $1`, [ids[0]]));
  console.log(await serviceQuery(`select t.category, c.outcome, t.classify_status, count(*)::int from public.mail_threads t left join public.thread_classification c on c.thread_id = t.id where t.mailbox_id = $1 group by 1, 2, 3 order by 4 desc`, [ids[0]]));
}

main().then(() => process.exit(0), (e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
