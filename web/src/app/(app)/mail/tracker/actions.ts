"use server";

import { has } from "@/lib/access";
import { revalidatePath } from "next/cache";
import { canExport, canUploadDocs, currentStaff } from "@/lib/auth";
import { serviceQuery } from "@/lib/db";
import { logActivity } from "@/lib/activity";
import { RULES } from "@/lib/mail/tracker";

export type Result = { ok: true; message: string } | { ok: false; error: string };
const UUID = /^[0-9a-f-]{36}$/i;
const done = (message: string): Result => { revalidatePath("/mail/tracker", "layout"); return { ok: true, message }; };

/** A person says what happened to a quotation. Their answer stands: the AI never changes it afterwards. "" hands it back to the AI. */
export async function tickOutcome(threadId: string, outcome: string, competitor: string, rate: string): Promise<Result> {
  const me = await currentStaff().catch(() => null);
  if (!me || !canUploadDocs(me.role) || !has(me, "mail")) return { ok: false, error: "Your login cannot change this." };
  if (!UUID.test(threadId) || !["", "won", "lost", "no_reply"].includes(outcome)) return { ok: false, error: "Bad request." };
  const comp = competitor.trim().slice(0, 200) || null, price = rate.trim().slice(0, 100) || null;
  await serviceQuery(
    `with before as (select to_jsonb(c) j from public.thread_classification c where c.thread_id = $1::uuid),
     saved as (
       insert into public.thread_classification (thread_id, outcome, competitor, competitor_rate, manual_override, needs_review, classified_at)
       values ($1::uuid, nullif($2::text, ''), $3::text, $4::text, $2::text <> '', false, now())
       on conflict (thread_id) do update set outcome = excluded.outcome, competitor = excluded.competitor, competitor_rate = excluded.competitor_rate,
         manual_override = excluded.manual_override, needs_review = false, classified_at = now()
       returning thread_id),
     thr as (
       update public.mail_threads set outcome_status = case when $2::text = '' then null else 'done' end,
         lead_status = case when $2::text in ('won', 'lost') then null else lead_status end where id = $1::uuid)
     insert into public.audit_log (actor_type, actor_staff_id, action, table_name, record_id, before_data, after_data)
     select 'staff', $5::uuid, 'mail_outcome', 'thread_classification', saved.thread_id, (select j from before),
            jsonb_build_object('outcome', nullif($2::text, ''), 'competitor', $3::text, 'competitor_rate', $4::text) from saved`,
    [threadId, outcome, comp, price, me.id]);
  return done(outcome ? "Saved." : "Cleared: the AI may judge it again.");
}

/** Decide who a client belongs to. Anyone who can work on mail may settle it. */
export async function resolveClash(partyId: string, staffId: string): Promise<Result> {
  const me = await currentStaff().catch(() => null);
  if (!me || !canUploadDocs(me.role) || !has(me, "mail")) return { ok: false, error: "Your login cannot change this." };
  if (!UUID.test(partyId) || !UUID.test(staffId)) return { ok: false, error: "Choose a person." };
  await serviceQuery(
    `with c as (update public.party_conflicts set resolved_owner_staff_id = $2::uuid, resolved_by = $3::uuid, resolved_at = now() where party_id = $1::uuid),
     p as (update public.parties set owner_staff_id = $2::uuid, updated_at = now() where id = $1::uuid)
     update public.mail_threads set owner_staff_id = $2::uuid where party_id = $1::uuid`,
    [partyId, staffId, me.id]);
  const [n] = await serviceQuery<{ party: string | null; name: string | null }>(`select (select name from public.parties where id = $1::uuid) party, (select full_name from public.staff where id = $2::uuid) name`, [partyId, staffId]);
  await logActivity(me.id, "client_owner", "party_conflicts", { party: n?.party, name: n?.name });
  return done("Owner saved.");
}

export async function saveRule(key: string, days: number): Promise<Result> {
  const me = await currentStaff().catch(() => null);
  if (!me || !canExport(me.role)) return { ok: false, error: "Only the owner or an administrator may change the rules." };
  if (!RULES.some(([k]) => k === key) || !Number.isInteger(days) || days < 1 || days > 3650) return { ok: false, error: "Give a number of days between 1 and 3650." };
  await serviceQuery(`update public.mail_settings set value = $2 where key = $1`, [key, days]);
  await logActivity(me.id, "mail_rule", "mail_settings", { rule: RULES.find(([k]) => k === key)?.[1] ?? key, note: `${days} days` });
  return done("Saved. Statuses change at the next daily run.");
}
