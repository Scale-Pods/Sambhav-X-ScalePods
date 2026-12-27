import "server-only";
import { q } from "./db";
import { canExport, currentStaff } from "./auth";

// What is feeding the app, read from the database. "Connected" is said only where there are records to show for it; anything not built says so.

export interface ConnectorStatus {
  id: string;
  name: string;
  category: "ERP" | "Mail" | "Sheets" | "Database" | "AI & Voice" | "Notifications";
  status: "connected" | "warning" | "pending";
  lastSync: string | null;
  detail: string;
  href?: string;
}

async function read(sql: string): Promise<{ count: number; latest: string | null; failed: boolean }> {
  try {
    const [r] = await q<{ c: number; l: string | null }>(sql);
    return { count: Number(r?.c ?? 0), latest: r?.l ?? null, failed: false };
  } catch (e) {
    console.warn(`[connectors] ${e instanceof Error ? e.message : "failed"}`);
    return { count: 0, latest: null, failed: true };
  }
}

const daysSince = (day: string | null) => (day ? Math.floor((Date.now() - new Date(day).getTime()) / 86_400_000) : null);
const nf = (v: number) => v.toLocaleString("en-IN");

export async function getConnectorsStatus(): Promise<ConnectorStatus[]> {
  const [tally, sheets, boxes, mail, lots, mill] = await Promise.all([
    read(`select count(*)::int c, (select max(last_sync_at)::date::text from public.tally_companies) l from public.tally_vouchers where deleted_at is null`),
    read(`select count(*)::int c, max(last_synced_at)::date::text l from public.sheet_sources where active`),
    read(`select count(distinct mailbox_id)::int c, max(last_message_at)::date::text l from public.mail_threads`),
    read(`select count(*)::int c, max(received_at)::date::text l from public.v_mail_inbox`),
    read(`select count(*)::int c, null::text l from public.v_lots_current where current_status = 'available' and balance_kg > 0.5`),
    read(`select count(*)::int c, null::text l from public.v_mill_po_lines where pending_kg > 0`),
  ]);
  // a source that has not synced for three days is flagged, not called connected
  const state = (r: { count: number; latest: string | null; failed: boolean }): ConnectorStatus["status"] =>
    r.failed || r.count === 0 ? "pending" : (daysSince(r.latest) ?? 0) > 3 ? "warning" : "connected";
  const admin = canExport((await currentStaff().catch(() => null))?.role); // the list of sheet copies is for administrators
  const hasAnthropic = Boolean(process.env.ANTHROPIC_API_KEY);
  const hasOpenAI = Boolean(process.env.OPENAI_API_KEY);

  return [
    {
      id: "tally-erp", name: "Tally", category: "ERP", status: state(tally), lastSync: tally.latest,
      detail: tally.failed ? "Could not be checked" : tally.count > 0 ? `${nf(tally.count)} vouchers copied (read only)` : "No Tally data yet", href: "/tally",
    },
    {
      id: "google-sheets", name: "Google Sheets", category: "Sheets", status: admin ? state(sheets) : "connected", lastSync: sheets.latest,
      detail: !admin ? "Copied into the app; details are shown to administrators" : sheets.failed ? "Could not be checked" : `${sheets.count} workbooks copied`, href: "/sheets",
    },
    {
      id: "gmail", name: "Mail", category: "Mail", status: state(boxes.count ? boxes : mail), lastSync: boxes.latest ?? mail.latest,
      detail: `${boxes.count} mailbox${boxes.count === 1 ? "" : "es"} with mail copied · ${nf(mail.count)} rows in the Email Tracker`, href: "/mail",
    },
    {
      id: "stock-ledger", name: "Stock book and mill orders", category: "Database", status: lots.failed ? "pending" : "connected", lastSync: null,
      detail: `${nf(lots.count)} plates in stock · ${mill.count} mill order lines pending`, href: "/plates",
    },
    {
      id: "ai-voice", name: "Digital Brain AI and voice", category: "AI & Voice", status: hasAnthropic || hasOpenAI ? "connected" : "warning", lastSync: null,
      detail: `${[hasAnthropic && "Anthropic", hasOpenAI && "OpenAI"].filter(Boolean).join(" and ") || "No AI key set"} · voice uses the browser's own speech feature`, href: "/digital-brain",
    },
    {
      id: "alerts", name: "E-mail and WhatsApp alerts", category: "Notifications", status: "pending", lastSync: null,
      detail: "Not built yet: alerts appear on the Forecasting screen only, nothing is sent", href: "/forecasting#alerts",
    },
  ];
}
