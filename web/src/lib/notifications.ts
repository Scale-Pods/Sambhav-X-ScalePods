import "server-only";
import { q } from "./db";

export type Notice = { id: string; title: string; body: string | null; href: string; at: string; unread: boolean };
export type Notices = { waiting: number; unread: number; items: Notice[] };

/** What the bell shows: mill mails waiting for approval, and the latest notices with those not yet looked at. Empty if it cannot be read. */
export async function notices(): Promise<Notices> {
  try {
    const [waiting, items] = await Promise.all([
      q<{ n: number }>(`select count(*)::int n from public.mill_receipts where status = 'pending'`),
      q<Notice>(`select n.id, n.title, n.body, n.href, to_char(n.created_at at time zone 'Asia/Kolkata', 'DD Mon, HH24:MI') as at,
                        n.created_at > coalesce((select s.seen_at from public.notification_seen s limit 1), '-infinity') as unread
                   from public.notifications n where n.created_at > now() - interval '14 days' order by n.created_at desc limit 12`),
    ]);
    return { waiting: waiting[0]?.n ?? 0, unread: items.filter((i) => i.unread).length, items };
  } catch {
    return { waiting: 0, unread: 0, items: [] };
  }
}
