"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Ellipsis, ImageOff } from "lucide-react";

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const link = (s: string) => esc(s).replace(/(https?:\/\/[^\s<]+)/g, '<a href="$1">$1</a>');

// How Gmail and Outlook mark the copy of the earlier mails under a reply
const QUOTED = /class=["'][^"']*\bgmail_quote|<blockquote[^>]+type=["']?cite|id=["']?(divRplyFwdMsg|appendonsend)\b|border-top:\s*solid #(E1E1E1|B5C4DF)/i;
const HIDE = `.gmail_quote,blockquote[type=cite],#appendonsend,#appendonsend~*,#divRplyFwdMsg,#divRplyFwdMsg~*,
div:has(>div[style*="border-top:solid #E1E1E1"]),div:has(>div[style*="border-top:solid #E1E1E1"])~*,div:has(>div[style*="border-top:solid #B5C4DF"]),div:has(>div[style*="border-top:solid #B5C4DF"])~*{display:none!important}`;

/**
 * The body of one mail. It is shown in a frame that cannot run script and cannot reach this page, with outside pictures held back until the person asks
 * (a picture loaded from outside tells the sender the mail was opened). Links open in a new tab. The frame is as tall as the mail, so only the page scrolls.
 * trim: the earlier mails copied under this one are hidden behind a button (they are in the conversation above already).
 */
export function MessageBody({ html, text, trim = false }: { html: string | null; text: string | null; trim?: boolean }) {
  const [images, setImages] = useState(false);
  const [height, setHeight] = useState(120);
  const [whole, setWhole] = useState(false);
  const frame = useRef<HTMLIFrameElement>(null);
  const watch = useRef<ResizeObserver | null>(null);
  const hasRemote = useMemo(() => Boolean(html && /<img[^>]+src=["']?https?:/i.test(html)) || Boolean(html && /url\(\s*["']?https?:/i.test(html)), [html]);
  const quoted = trim && Boolean(html && QUOTED.test(html) && !/gmail_quote[\s\S]{0,300}Forwarded message/i.test(html));
  const cut = quoted && !whole;
  const doc = useMemo(() => {
    const body = html ?? `<div style="white-space:pre-wrap">${link(text ?? "")}</div>`;
    const csp = `default-src 'none'; style-src 'unsafe-inline'; font-src data:; img-src data: ${images ? "https: http:" : ""}`;
    return `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${csp}"><base target="_blank">`
      + `<style>html,body{margin:0}html{overflow-y:hidden;overflow-x:auto}body{padding:4px 6px;font:15px/1.55 Arial,sans-serif;color:#1a2530;background:#fff;word-wrap:break-word;overflow-wrap:anywhere}img{max-width:100%;height:auto}table{max-width:100%}td,th{overflow-wrap:normal}a{color:#0a76ad}blockquote{margin:8px 0 8px 4px;padding-left:10px;border-left:3px solid #d5dbe2;color:#55606d}${cut ? HIDE : ""}</style></head><body>${body}</body></html>`;
  }, [html, text, images, cut]);

  const loaded = () => {
    const d = frame.current?.contentDocument;
    if (!d?.body) return;
    // a mail whose own words are all inside the hidden part (sent as "see below") is shown whole
    if (cut && d.body.innerText.trim().length < 15 && !d.body.querySelector("img")) { setWhole(true); return; }
    let last = 0, turns = 0;
    const measure = () => {
      const side = d.documentElement.scrollWidth > d.documentElement.clientWidth + 1 ? 16 : 0; // room for the sideways scrollbar of a wide table
      const h = Math.min(Math.max(d.body.scrollHeight, d.body.offsetHeight) + side, 30_000);
      if (Math.abs(h - last) < 2 || turns++ > 60) return; // a mail sized by its own window must not grow for ever
      last = h; setHeight(Math.max(h, 40));
    };
    watch.current?.disconnect();
    watch.current = new ResizeObserver(measure);
    watch.current.observe(d.body);
    measure();
  };
  // a mail that came with the page has often finished loading before this code runs, so its "load" was missed: size it now
  useEffect(() => {
    const d = frame.current?.contentDocument;
    if (d?.readyState === "complete" && d.body?.childNodes.length) loaded();
    return () => watch.current?.disconnect();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps -- once; every later change of the mail fires onLoad

  return (
    <div>
      {hasRemote && !images && (
        <p className="mb-2 flex flex-wrap items-center gap-2 rounded-md bg-surface px-3 py-1.5 text-[0.82rem] text-muted"><ImageOff className="h-4 w-4" />Pictures from outside are not shown, so the sender cannot tell you opened this mail.
          <button type="button" onClick={() => setImages(true)} className="font-medium text-brand hover:underline">Show pictures</button></p>
      )}
      <iframe ref={frame} title="Mail" sandbox="allow-same-origin allow-popups allow-popups-to-escape-sandbox" srcDoc={doc} onLoad={loaded} style={{ height }} className="w-full rounded-md border border-line bg-white" />
      {quoted && (
        <button type="button" onClick={() => setWhole(!whole)} title={whole ? "Hide the earlier mails copied under this one" : "Show the earlier mails copied under this one"}
          className="mt-2 inline-flex items-center gap-1.5 rounded-full bg-surface px-3 py-1 text-[0.78rem] font-medium text-muted hover:text-ink"><Ellipsis className="h-4 w-4" />{whole ? "Hide the earlier mails" : "Show the earlier mails"}</button>
      )}
    </div>
  );
}
