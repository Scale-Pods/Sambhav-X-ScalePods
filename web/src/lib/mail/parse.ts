// Turns one Gmail API message (format=full) into the row the mail tables hold. Ported from the n8n "Email fetching flow" / "Live mail" Code node.
// No server-only imports here, so scripts/check-mail-parse.ts can run it.

import type { Message, Part } from "./google";

const MAX_BODY_CHARS = 30_000;
const KEEP_HEADERS = ["list-unsubscribe", "list-id", "precedence", "auto-submitted", "reply-to", "in-reply-to", "references", "message-id"];

export type FileRef = { filename: string; mime: string; size: number; attachmentId: string | null; data: string | null };
export type ParsedMail = {
  gmailMessageId: string; gmailThreadId: string; subject: string; direction: "in" | "out";
  from: string | null; to: string[]; cc: string[]; sentAt: string;
  snippet: string; bodyText: string | null; headers: Record<string, string>; files: FileRef[];
};

/** Postgres rejects NUL characters and half surrogate pairs (a cut-off emoji). */
export const clean = (s: unknown, max = Infinity) => String(s ?? "").replace(/\u0000/g, "").slice(0, max).replace(/[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g, "");

/** The addresses of a From / To / Cc header, lower case. A comma inside a quoted name does not split. */
export function addresses(value: string): string[] {
  return value
    .split(/,(?=(?:[^"]*"[^"]*")*[^"]*$)/)
    .map((p) => /<([^<>]+)>/.exec(p)?.[1] ?? /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i.exec(p)?.[0] ?? "")
    .map((a) => clean(a).trim().toLowerCase())
    .filter(Boolean);
}

const headerOf = (p: Part, name: string) => p.headers?.find((h) => h.name.toLowerCase() === name)?.value ?? "";

function decode(data: string, contentType: string): string {
  const bytes = Buffer.from(data, "base64url");
  const charset = /charset="?([^";\s]+)/i.exec(contentType)?.[1] ?? "utf-8";
  try { return new TextDecoder(charset).decode(bytes); } catch { return bytes.toString("utf8"); }
}

export function stripHtml(html: string): string {
  return html
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, " ")
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, " ")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|tr|li|h[1-6])>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;|&#160;/gi, " ")
    .replace(/&lt;/gi, "<").replace(/&gt;/gi, ">").replace(/&quot;/gi, '"').replace(/&#39;|&apos;/gi, "'").replace(/&amp;/gi, "&")
    .replace(/[ \t]+/g, " ")
    .replace(/\n\s*\n+/g, "\n\n")
    .trim();
}

type Walked = { text: string[]; html: string[]; files: FileRef[]; bigBodies: { mime: string; attachmentId: string; contentType: string }[] };
function walk(p: Part, out: Walked): Walked {
  const mime = (p.mimeType ?? "").toLowerCase();
  const body = p.body;
  if (p.filename) {
    out.files.push({ filename: clean(p.filename, 300), mime: mime || "application/octet-stream", size: body?.size ?? 0, attachmentId: body?.attachmentId ?? null, data: body?.data ?? null });
  } else if (mime === "text/plain" || mime === "text/html") {
    if (body?.data) (mime === "text/html" ? out.html : out.text).push(decode(body.data, headerOf(p, "content-type")));
    else if (body?.attachmentId) out.bigBodies.push({ mime, attachmentId: body.attachmentId, contentType: headerOf(p, "content-type") });
  }
  for (const c of p.parts ?? []) walk(c, out);
  return out;
}

// Our side: the firm's domains and the addresses of ours that are on Gmail.
export const OUR_DOMAINS = ["sambhavpipes.com", "scalepods.co", "scalepods.tech"];
export const OUR_ADDRESSES = ["sambhavpipes@gmail.com", "saisteelengg@gmail.com", "operations.spf@gmail.com"];
export const isOurs = (address: string | null | undefined) => {
  const a = (address ?? "").toLowerCase();
  return OUR_ADDRESSES.includes(a) || OUR_DOMAINS.includes(a.split("@")[1] ?? "");
};
/** Words we use to turn an enquiry down. Such a conversation is not one to chase. */
export const DECLINE = /unable to (provide (you )?(with )?a? ?quot|quote|supply)/i;

/** `fetchBody` is only called for a body so large that Gmail hands it over separately. */
export async function parseMail(m: Message & { snippet?: string }, ownAddress: string, fetchBody: (attachmentId: string) => Promise<string>): Promise<ParsedMail> {
  const w = walk(m.payload, { text: [], html: [], files: [], bigBodies: [] });
  if (!w.text.join("").trim() && !w.html.join("").trim()) {
    for (const b of w.bigBodies) (b.mime === "text/html" ? w.html : w.text).push(decode(await fetchBody(b.attachmentId), b.contentType));
  }
  const body = clean(w.text.join("\n\n").trim() || stripHtml(w.html.join("\n")), MAX_BODY_CHARS);
  const subject = clean(headerOf(m.payload, "subject"), 1000).trim() || "(No subject)";
  const from = addresses(headerOf(m.payload, "from"))[0] ?? null;
  const headers: Record<string, string> = {};
  for (const h of m.payload.headers ?? []) if (KEEP_HEADERS.includes(h.name.toLowerCase())) headers[h.name.toLowerCase()] = clean(h.value, 500);
  const to = addresses(headerOf(m.payload, "to")), cc = addresses(headerOf(m.payload, "cc"));
  // ours going out: sent by this mailbox, or by another address of ours to someone outside. A mail passed between our own people stays "in".
  const direction = from === ownAddress.toLowerCase() || (isOurs(from) && [...to, ...cc].some((a) => !isOurs(a))) ? "out" : "in";
  // the text is not kept, so what the outcome queue looks for in it is noted now
  if (direction === "out" && /(quotation|our offer|best rate|price list)/i.test(body)) headers["x-quote-hint"] = "1";
  // only what was written this time, not the conversation quoted underneath
  if (direction === "out" && DECLINE.test(body.split(/\n\s*(?:>|On .{0,200}wrote:|From:\s)/)[0])) headers["x-declined"] = "1";
  const sent = Number(m.internalDate) || Date.parse(headerOf(m.payload, "date")) || 0;
  return {
    gmailMessageId: m.id,
    gmailThreadId: m.threadId || m.id,
    subject,
    direction,
    from,
    to,
    cc,
    sentAt: new Date(sent).toISOString(),
    snippet: clean(m.snippet || body || subject, 300),
    bodyText: body || null,
    headers,
    files: w.files,
  };
}
