import "server-only";
import { serviceQuery } from "../db";

/** Mailboxes the app must not archive or process. info@scalepods.co belongs to the n8n flows. */
export const EXCLUDED_ADDRESSES = ["info@scalepods.co"];

export type ArchiveBox = { id: string; address: string; token_enc: string; sync_cursor: string | null; backfill_cursor: string | null; backfill_done: boolean; backfill_from: string | null };

/** MAIL_ONLY_ADDRESS limits the copy and every flow to one mailbox, for testing. */
export const archiveBoxes = () =>
  serviceQuery<ArchiveBox>(
    `select m.id, m.address, t.token_enc, m.sync_cursor, m.backfill_cursor, m.backfill_done, m.backfill_from::text
       from public.mailboxes m join public.mailbox_tokens t on t.mailbox_id = m.id
      where m.active and lower(m.address) <> all($1::text[])
        and ($2 = '' or lower(m.address) = $2) order by m.address`,
    [EXCLUDED_ADDRESSES, (process.env.MAIL_ONLY_ADDRESS ?? "").trim().toLowerCase()]);
