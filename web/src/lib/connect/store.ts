import "server-only";
import { serviceQuery } from "../db";
import { seal, unseal } from "../mail/crypto";
import { listTools, type McpServer, type McpTool } from "./mcp";

// The connected services. Every caller has already checked that the person is an owner or administrator.

export type Connector = { id: string; name: string; url: string; enabled: boolean; daily_limit: number; functions: number; used_today: number };
type Row = { id: string; name: string; url: string; auth_header: string; auth_prefix: string; key_enc: string; enabled: boolean; daily_limit: number; tools: McpTool[] };

const TODAY = `created_at >= date_trunc('day', now() at time zone 'Asia/Kolkata') at time zone 'Asia/Kolkata'`;

/** False until the tables have been created in the database; the screens then say so and nothing else changes. */
export async function ready(): Promise<boolean> {
  return !!(await serviceQuery<{ t: string | null }>(`select to_regclass('public.app_connectors')::text t`))[0]?.t;
}

export async function listConnectors(): Promise<Connector[]> {
  if (!(await ready())) return [];
  return serviceQuery<Connector>(
    `select c.id, c.name, c.url, c.enabled, c.daily_limit, jsonb_array_length(c.tools) functions,
            (select count(*)::int from public.app_connector_calls k where k.connector_id = c.id and k.status in ('running', 'ok', 'error') and k.${TODAY}) used_today
       from public.app_connectors c order by c.name`);
}

async function row(id: string): Promise<Row | null> {
  return (await serviceQuery<Row>(`select * from public.app_connectors where id = $1`, [id]))[0] ?? null;
}

const serverOf = (r: Pick<Row, "url" | "auth_header" | "auth_prefix">, key: string): McpServer => ({ url: r.url, headers: { [r.auth_header]: r.auth_prefix + key } });

/** An enabled connector with its functions and the way to reach it. */
export async function getConnector(id: string): Promise<{ id: string; name: string; tools: McpTool[]; dailyLimit: number; server: McpServer } | null> {
  const r = await row(id);
  if (!r?.enabled) return null;
  return { id: r.id, name: r.name, tools: r.tools, dailyLimit: r.daily_limit, server: serverOf(r, unseal(r.key_enc)) };
}

/** Try the key first: it is saved only if the service accepts it and says what it can do. Returns how many functions it offers. */
export async function saveConnector(c: { id: string; name: string; url: string; header: string; prefix: string; key: string }): Promise<number> {
  const tools = await listTools(serverOf({ url: c.url, auth_header: c.header, auth_prefix: c.prefix }, c.key));
  if (!tools.length) throw new Error("The service answered but offered nothing to use.");
  await serviceQuery(
    `insert into public.app_connectors (id, name, url, auth_header, auth_prefix, key_enc, tools) values ($1, $2, $3, $4, $5, $6, $7::jsonb)
     on conflict (id) do update set name = excluded.name, url = excluded.url, auth_header = excluded.auth_header, auth_prefix = excluded.auth_prefix,
       key_enc = excluded.key_enc, tools = excluded.tools, enabled = true, updated_at = now()`,
    [c.id, c.name, c.url, c.header, c.prefix, seal(c.key), JSON.stringify(tools)]);
  return tools.length;
}

export async function refreshConnector(id: string): Promise<number> {
  const r = await row(id);
  if (!r) throw new Error("That service is not connected.");
  const tools = await listTools(serverOf(r, unseal(r.key_enc)));
  await serviceQuery(`update public.app_connectors set tools = $2::jsonb, updated_at = now() where id = $1`, [id, JSON.stringify(tools)]);
  return tools.length;
}

export const setEnabled = (id: string, on: boolean) => serviceQuery(`update public.app_connectors set enabled = $2, updated_at = now() where id = $1`, [id, on]);
export const setLimit = (id: string, n: number) => serviceQuery(`update public.app_connectors set daily_limit = $2, updated_at = now() where id = $1`, [id, n]);
export const removeConnector = (id: string) => serviceQuery(`delete from public.app_connectors where id = $1`, [id]);

// ------------------------------------------------------------------------------------------------------------------------------- calls

/** Note what is about to be done and wait for the person to say yes. A newer request replaces an older one for the same function in the same chat. */
export async function holdCall(connectorId: string, tool: string, args: Record<string, unknown>, userId: string | null, chatId: string | null) {
  await serviceQuery(`update public.app_connector_calls set status = 'cancelled' where connector_id = $1 and tool = $2 and chat_id is not distinct from $3::uuid and status = 'waiting'`, [connectorId, tool, chatId]);
  await serviceQuery(`insert into public.app_connector_calls (connector_id, tool, arguments, status, user_id, chat_id) values ($1, $2, $3::jsonb, 'waiting', $4::uuid, $5::uuid)`, [connectorId, tool, JSON.stringify(args), userId, chatId]);
}

/** The request this person was asked about in this chat, in the last 15 minutes. Taking it makes it run once only. */
export async function takeHeldCall(connectorId: string, tool: string, userId: string | null, chatId: string | null): Promise<{ id: string; arguments: Record<string, unknown> } | null> {
  return (await serviceQuery<{ id: string; arguments: Record<string, unknown> }>(
    `update public.app_connector_calls set status = 'running', created_at = now() where status = 'waiting' and id = (
       select id from public.app_connector_calls where connector_id = $1 and tool = $2 and user_id = $3::uuid and chat_id = $4::uuid and status = 'waiting'
          and created_at > now() - interval '15 minutes' order by id desc limit 1)
     returning id::text, arguments`, [connectorId, tool, userId, chatId]))[0] ?? null;
}

export async function startCall(connectorId: string, tool: string, args: Record<string, unknown>, userId: string | null, chatId: string | null): Promise<string> {
  return (await serviceQuery<{ id: string }>(`insert into public.app_connector_calls (connector_id, tool, arguments, status, user_id, chat_id) values ($1, $2, $3::jsonb, 'running', $4::uuid, $5::uuid) returning id::text`, [connectorId, tool, JSON.stringify(args), userId, chatId]))[0].id;
}

export const finishCall = (id: string, ok: boolean) => serviceQuery(`update public.app_connector_calls set status = $2 where id = $1::bigint`, [id, ok ? "ok" : "error"]);

export async function usedToday(connectorId: string): Promise<number> {
  return (await serviceQuery<{ n: number }>(`select count(*)::int n from public.app_connector_calls where connector_id = $1 and status in ('running', 'ok', 'error') and ${TODAY}`, [connectorId]))[0].n;
}
