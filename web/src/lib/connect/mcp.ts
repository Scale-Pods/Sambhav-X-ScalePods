import "server-only";

// A small client for MCP servers over HTTP (the "streamable HTTP" transport): sign in with a key in a header, ask what the server can do, run one of those things.

export type McpTool = { name: string; description?: string; inputSchema?: Record<string, unknown>; annotations?: { readOnlyHint?: boolean; destructiveHint?: boolean } };
export type McpServer = { url: string; headers: Record<string, string> };
type Rpc = { id?: number; result?: Record<string, unknown>; error?: { message?: string } };

const VERSION = "2025-06-18";

/** The address must be a public https one: the server sends the key there, so an inside address is refused. */
export function checkUrl(raw: string): string {
  let u: URL;
  try { u = new URL(raw.trim()); } catch { throw new Error("That is not a web address."); }
  const h = u.hostname.toLowerCase();
  const local = h === "localhost" || h === "127.0.0.1";
  if (local && process.env.NODE_ENV !== "production") return u.toString();
  if (u.protocol !== "https:") throw new Error("The address must start with https://");
  if (u.username || u.password) throw new Error("Do not put a login in the address.");
  if (local || !h.includes(".") || /^[\d.]+$/.test(h) || h.startsWith("[") || /\.(local|internal|localhost)$/.test(h)) throw new Error("That address is not allowed.");
  return u.toString();
}

/** The reply to one request: either plain JSON, or a stream of events among which is the one with our id. */
async function readReply(res: Response, id: number): Promise<Rpc> {
  if (!(res.headers.get("content-type") ?? "").includes("text/event-stream")) return (await res.json()) as Rpc;
  const reader = res.body!.getReader();
  const dec = new TextDecoder();
  let buf = "";
  try {
    for (;;) {
      const { value, done } = await reader.read();
      buf += done ? "\n\n" : dec.decode(value, { stream: true }).replace(/\r/g, "");
      let end: number;
      while ((end = buf.indexOf("\n\n")) >= 0) {
        const data = buf.slice(0, end).split("\n").filter((l) => l.startsWith("data:")).map((l) => l.slice(5).trim()).join("\n");
        buf = buf.slice(end + 2);
        if (!data) continue;
        const msg = JSON.parse(data) as Rpc;
        if (msg.id === id) return msg;
      }
      if (done) throw new Error("The service ended its reply early.");
    }
  } finally {
    reader.cancel().catch(() => {});
  }
}

async function open(server: McpServer, timeoutMs: number) {
  const signal = AbortSignal.timeout(timeoutMs);
  let session: string | null = null, n = 0;
  const send = async (method: string, params: unknown, notify = false) => {
    const id = notify ? undefined : ++n;
    const res = await fetch(server.url, {
      method: "POST", signal, redirect: "error", // never follow a redirect: it would carry the key somewhere else
      headers: { ...server.headers, "Content-Type": "application/json", Accept: "application/json, text/event-stream", "MCP-Protocol-Version": VERSION, ...(session ? { "Mcp-Session-Id": session } : {}) },
      body: JSON.stringify({ jsonrpc: "2.0", ...(id ? { id } : {}), method, ...(params ? { params } : {}) }),
    });
    if (res.status === 401 || res.status === 403) throw new Error("The service did not accept the key.");
    if (!res.ok) throw new Error(`The service answered with an error (${res.status}).`);
    session = res.headers.get("mcp-session-id") ?? session;
    if (!id) { await res.body?.cancel().catch(() => {}); return {}; }
    const reply = await readReply(res, id);
    if (reply.error) throw new Error(reply.error.message?.slice(0, 300) ?? "The service reported an error.");
    return reply.result ?? {};
  };
  await send("initialize", { protocolVersion: VERSION, capabilities: {}, clientInfo: { name: "sambhav-stock", version: "1.0" } });
  await send("notifications/initialized", undefined, true);
  return send;
}

/** Everything the server offers. */
export async function listTools(server: McpServer): Promise<McpTool[]> {
  const send = await open(server, 30_000);
  const all: McpTool[] = [];
  let cursor: string | undefined;
  for (let page = 0; page < 10; page++) {
    const r = (await send("tools/list", cursor ? { cursor } : {})) as { tools?: McpTool[]; nextCursor?: string };
    all.push(...(r.tools ?? []));
    cursor = r.nextCursor;
    if (!cursor) break;
  }
  return all;
}

/** Run one function and give back what it said, as text. */
export async function callTool(server: McpServer, name: string, args: Record<string, unknown>): Promise<{ text: string; failed: boolean }> {
  const send = await open(server, 50_000); // the whole question must finish within the server's 60 seconds
  const r = (await send("tools/call", { name, arguments: args })) as { content?: { type: string; text?: string }[]; structuredContent?: unknown; isError?: boolean };
  const text = (r.content ?? []).map((c) => (c.type === "text" ? c.text ?? "" : `[${c.type}]`)).join("\n").trim();
  return { text: text || JSON.stringify(r.structuredContent ?? {}), failed: r.isError === true };
}
