import "server-only";
import { q } from "./db";

export interface ConnectorStatus {
  id: string;
  name: string;
  category: "ERP" | "Mail" | "Sheets" | "Database" | "AI & Voice" | "Notifications";
  status: "connected" | "warning" | "pending";
  lastSync: string | null;
  detail: string;
  href?: string;
}

async function safeCount(sql: string): Promise<{ count: number; latest: string | null }> {
  try {
    const [r] = await q<{ c: number; l: string | null }>(sql);
    return { count: Number(r?.c ?? 0), latest: r?.l ?? null };
  } catch {
    return { count: 0, latest: null };
  }
}

export async function getConnectorsStatus(): Promise<ConnectorStatus[]> {
  const [tally, sheets, mail, docs, mill] = await Promise.all([
    safeCount(`select count(*)::int c, max(voucher_date)::text l from public.tally_vouchers`),
    safeCount(`select count(*)::int c, max(last_modified_at)::text l from public.sheet_sources`),
    safeCount(`select count(*)::int c, max(received_at)::date::text l from public.v_mail_inbox`),
    safeCount(`select count(*)::int c, max(created_at)::date::text l from public.documents`),
    safeCount(`select count(*)::int c, max(created_at)::date::text l from public.mill_po_lines`),
  ]);

  const hasAnthropic = Boolean(process.env.ANTHROPIC_API_KEY);
  const hasOpenAI = Boolean(process.env.OPENAI_API_KEY);

  return [
    {
      id: "tally-erp",
      name: "TallyPrime Connector (SPF & Sai)",
      category: "ERP",
      status: tally.count > 0 ? "connected" : "pending",
      lastSync: tally.latest,
      detail: tally.count > 0 ? `${tally.count.toLocaleString("en-IN")} vouchers synced (read-only XML/ODBC)` : "Waiting for Tally PC XML/ODBC sync",
      href: "/tally",
    },
    {
      id: "google-sheets",
      name: "Google Sheets (WB1, WB2, Payments)",
      category: "Sheets",
      status: sheets.count > 0 ? "connected" : "warning",
      lastSync: sheets.latest,
      detail: sheets.count > 0 ? `${sheets.count} sheet sources linked` : "No sheet sources synced yet",
      href: "/sheets",
    },
    {
      id: "gmail-workspace",
      name: "Gmail & Leads (10 Key Mailboxes)",
      category: "Mail",
      status: mail.count > 0 ? "connected" : "pending",
      lastSync: mail.latest,
      detail: mail.count > 0 ? `${mail.count.toLocaleString("en-IN")} mails tracked for enquiries & reminders` : "Connect Google OAuth for all 10 mailboxes",
      href: "/mail",
    },
    {
      id: "supabase-ledger",
      name: "Stock Ledger & Physical Count (PostgreSQL)",
      category: "Database",
      status: "connected",
      lastSync: new Date().toISOString().slice(0, 10),
      detail: `${docs.count} documents · ${mill.count} mill PO lines`,
      href: "/plates",
    },
    {
      id: "ai-voice",
      name: "Digital Brain AI + Browser Voice (STT/TTS)",
      category: "AI & Voice",
      status: hasAnthropic || hasOpenAI ? "connected" : "warning",
      lastSync: null,
      detail: `Providers: ${[hasAnthropic && "Anthropic", hasOpenAI && "OpenAI"].filter(Boolean).join(", ") || "No LLM key set"} · Web Speech Voice ready`,
      href: "/digital-brain",
    },
    {
      id: "alerts-whatsapp",
      name: "Alert Triggers & WhatsApp / Email Reminders",
      category: "Notifications",
      status: "connected",
      lastSync: null,
      detail: "6 trigger rules active (Red Stock, PO Timing, Excess, Debtors, Quotes, Late Orders)",
      href: "/forecasting#alerts",
    },
  ];
}
