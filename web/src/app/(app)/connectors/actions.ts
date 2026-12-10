"use server";

import { revalidatePath } from "next/cache";
import { canExport, currentStaff } from "@/lib/auth";
import { checkUrl } from "@/lib/connect/mcp";
import { PRESETS } from "@/lib/connect/presets";
import { listConnectors, ready, refreshConnector, removeConnector, saveConnector, setEnabled, setLimit } from "@/lib/connect/store";

export type Result = { ok: true; message: string } | { ok: false; error: string };

/** Owners and administrators only: a connected service spends the company's money. */
async function guard<T extends Result>(run: () => Promise<T>): Promise<Result> {
  const me = await currentStaff().catch(() => null);
  if (!me || !canExport(me.role)) return { ok: false, error: "Only an owner or administrator can change connected services." };
  try {
    if (!(await ready())) return { ok: false, error: "The database tables for this have not been created yet." };
    const out = await run();
    revalidatePath("/connectors");
    return out;
  } catch (e) {
    // our own messages are safe to show; anything else is only logged
    const m = e instanceof Error ? e.message : "";
    console.warn(`[connectors] ${m.slice(0, 300)}`);
    if (/MAIL_TOKEN_KEY/.test(m)) return { ok: false, error: "The server has no key to encrypt this with (MAIL_TOKEN_KEY)." };
    return { ok: false, error: /^(The service|That |The address|Do not)/.test(m) ? m : "The service could not be reached. Check the address and key." };
  }
}

const cleanKey = (k: string) => k.trim().replace(/^Bearer\s+/i, "");
const badKey = (k: string) => k.length < 8 || k.length > 500 || /[^\x21-\x7e]/.test(k);

export async function connectPreset(presetId: string, key: string): Promise<Result> {
  return guard(async () => {
    const p = PRESETS.find((x) => x.id === presetId);
    const k = cleanKey(key);
    if (!p || badKey(k)) return { ok: false, error: "Paste the key exactly as the service shows it." };
    const n = await saveConnector({ id: p.id, name: p.name, url: p.url, header: p.header, prefix: p.prefix, key: k });
    return { ok: true, message: `Connected. ${n} functions are now available in Digital Brain.` };
  });
}

export async function connectCustom(name: string, url: string, header: string, key: string): Promise<Result> {
  return guard(async () => {
    const label = name.trim().slice(0, 40);
    const id = label.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
    const h = header.trim() || "Authorization";
    const k = cleanKey(key);
    if (!id) return { ok: false, error: "Give the service a name." };
    if (PRESETS.some((p) => p.id === id) || (await listConnectors()).some((c) => c.id === id)) return { ok: false, error: "A service with that name already exists." };
    if (!/^[A-Za-z0-9-]{1,40}$/.test(h)) return { ok: false, error: "That header name is not valid." };
    if (badKey(k)) return { ok: false, error: "Paste the key exactly as the service shows it." };
    const n = await saveConnector({ id, name: label, url: checkUrl(url), header: h, prefix: h.toLowerCase() === "authorization" ? "Bearer " : "", key: k });
    return { ok: true, message: `Connected. ${n} functions are now available in Digital Brain.` };
  });
}

export async function switchConnector(id: string, on: boolean): Promise<Result> {
  return guard(async () => { await setEnabled(id, on); return { ok: true, message: on ? "Switched on." : "Switched off." }; });
}

export async function limitConnector(id: string, n: number): Promise<Result> {
  return guard(async () => {
    if (!Number.isInteger(n) || n < 0 || n > 10000) return { ok: false, error: "Use a whole number from 0 to 10000." };
    await setLimit(id, n);
    return { ok: true, message: "Saved." };
  });
}

export async function refreshFunctions(id: string): Promise<Result> {
  return guard(async () => ({ ok: true, message: `${await refreshConnector(id)} functions available.` }));
}

export async function disconnect(id: string): Promise<Result> {
  return guard(async () => { await removeConnector(id); return { ok: true, message: "Removed, along with its key." }; });
}
