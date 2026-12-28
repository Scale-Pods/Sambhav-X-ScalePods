import "server-only";
import { q, serviceQuery } from "./db";
import { ARCHIVED, describe, SECTIONS, type Entry, type SectionKey } from "./activityText";

// Who did what (migration 20261231180000_activity). The database records changes made by a signed-in person by itself; logActivity is for the few things the server
// saves on a person's behalf, where the database cannot know who asked.

export async function logActivity(staffId: string, action: string, table: string, after: Record<string, unknown>): Promise<void> {
  try {
    await serviceQuery(`insert into public.audit_log (actor_type, actor_staff_id, action, table_name, after_data) values ('staff', $1::uuid, $2, $3, $4::jsonb)`, [staffId, action, table, JSON.stringify(after)]);
  } catch (e) {
    console.warn(`[activity] not recorded: ${e instanceof Error ? e.message.slice(0, 200) : String(e)}`); // the change itself has been made
  }
}

export type Line = { key: string; at: string; who: string; section: SectionKey | null; what: string; detail: string };
export const PAGE = 50;

/** The people who appear in the history. */
export const activityPeople = () => q<{ id: string; name: string }>(
  `select s.id, s.full_name name from public.staff s where exists (select 1 from public.audit_log a where a.actor_staff_id = s.id) order by s.full_name`);

export async function activity(f: { who?: string; section?: SectionKey; from?: string; to?: string; page: number }) {
  // archived rows of every section share one table, so they are matched by what kind of thing was archived
  const tables = f.section ? [...SECTIONS[f.section][1].filter((t) => t !== "pay_hidden"), ...Object.entries(ARCHIVED).filter(([, [section]]) => section === f.section).map(([kind]) => `archived:${kind}`)] : null;
  // one line per press of a button: everything saved in one go has the same time to the microsecond
  const rows = await q<{ at: string; who: string | null; entries: Entry[] }>(
    `with g as (
       select a.at, a.actor_staff_id who_id, array_agg(distinct case when a.table_name = 'pay_hidden' then 'archived:' || coalesce(a.after_data ->> 'kind', a.before_data ->> 'kind', '') else a.table_name end) tables,
              jsonb_agg(jsonb_build_object('action', a.action, 'table', a.table_name, 'before', a.before_data, 'after', a.after_data) order by a.id) entries
         from public.audit_log a
        where (a.actor_staff_id is not null or (a.action = 'stock_entry_removed' and a.note like 'Test plate%'))
          and ($1::uuid is null or a.actor_staff_id = $1) and ($2::date is null or a.at >= ($2::date::timestamp at time zone 'Asia/Kolkata'))
          and ($3::date is null or a.at < (($3::date + 1)::timestamp at time zone 'Asia/Kolkata'))
        group by 1, 2)
     select g.at, s.full_name who, g.entries from g left join public.staff s on s.id = g.who_id
      where ($4::text[] is null or g.tables && $4::text[]) order by g.at desc, g.who_id limit ${PAGE + 1} offset $5`,
    [f.who || null, f.from || null, f.to || null, tables, (Math.max(1, f.page) - 1) * PAGE]);
  const lines: Line[] = rows.slice(0, PAGE).map((r, i) => ({ key: String(i), at: r.at, who: r.who ?? "ScalePods (support)", ...describe(r.entries) }));
  return { lines, more: rows.length > PAGE };
}
