"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Bold, Italic, Link2, List, ListOrdered, Loader2, Maximize2, Minimize2, Minus, Paperclip, PenSquare, Send, Sparkles, Trash2, Underline, Undo2, X } from "lucide-react";
import { offerUndo } from "@/lib/undo";
import { COMPOSE_EVENT, openCompose, type ComposeInit } from "@/lib/mail/compose";
import { askText, askYes, tell } from "@/lib/ask";

const MAX_BYTES = 3_500_000;
const box = "w-full border-b border-line bg-transparent px-3 py-1.5 text-[0.9rem] outline-none";
const size = (n: number) => (n >= 1_000_000 ? `${(n / 1_000_000).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1000))} KB`);

/** Mail from outside is put through this before it enters the editor: no script, no frames, no event handlers, no javascript: links. */
function safeHtml(html: string): string {
  const doc = new DOMParser().parseFromString(html, "text/html");
  doc.querySelectorAll("script,iframe,object,embed,form,meta,link,base,style,noscript").forEach((n) => n.remove());
  doc.querySelectorAll("*").forEach((el) => {
    for (const a of [...el.attributes]) {
      const n = a.name.toLowerCase(), v = a.value.trim().toLowerCase();
      if (n.startsWith("on") || ((n === "href" || n === "src" || n === "xlink:href") && /^(javascript|vbscript|data:text)/.test(v))) el.removeAttribute(a.name);
    }
  });
  return doc.body.innerHTML;
}

/** The button that starts a new mail. */
export function ComposeButton({ mb, address, disabled, why }: { mb: string; address: string; disabled: boolean; why: string }) {
  return (
    <button type="button" disabled={disabled} title={disabled ? why : "Write a new mail"} onClick={() => openCompose({ mb, address, mode: "new", title: "New message", to: "", cc: "", bcc: "", subject: "", html: "" })}
      className="inline-flex items-center gap-2 rounded-2xl bg-brand-soft px-4 py-2 text-[0.9rem] font-semibold text-brand hover:bg-brand hover:text-white disabled:opacity-50 disabled:hover:bg-brand-soft disabled:hover:text-brand">
      <PenSquare className="h-4 w-4" />Compose
    </button>
  );
}

/** The writing window, bottom right like Gmail's. It opens when a button asks for it (new, reply, reply all, forward, edit a draft). */
export function ComposeHost({ canSend, onDone }: { canSend: boolean; onDone?: (sent: boolean) => void }) {
  const router = useRouter();
  const [init, setInit] = useState<ComposeInit | null>(null);
  const [small, setSmall] = useState(false);
  const [large, setLarge] = useState(false); // a wider and taller window: a reminder with its table of invoices opens so
  const [to, setTo] = useState(""); const [cc, setCc] = useState(""); const [bcc, setBcc] = useState(""); const [subject, setSubject] = useState("");
  const [showCc, setShowCc] = useState(false);
  const [files, setFiles] = useState<File[]>([]);
  const [draftId, setDraftId] = useState<string | undefined>();
  const [busy, setBusy] = useState<null | "send" | "draft">(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [dirty, setDirty] = useState(false);
  const editor = useRef<HTMLDivElement>(null);
  const pending = useRef<string>("");
  // AI help: the person describes the mail, or asks for a change; the AI's text goes into the editor to be read, changed and approved
  const [ai, setAi] = useState("");
  const [aiBusy, setAiBusy] = useState(false);
  const [aiMsg, setAiMsg] = useState<string | null>(null);
  const [undo, setUndo] = useState<string | null>(null);
  const [hasText, setHasText] = useState(false);
  const autoDone = useRef<ComposeInit | null>(null);

  useEffect(() => {
    const on = async (e: Event) => {
      const d = (e as CustomEvent<ComposeInit>).detail;
      if (init && dirty && !(await askYes("Replace the mail you are writing? What you wrote will be lost.", "Replace it", true))) return;
      pending.current = d.html;
      setAi(""); setAiMsg(null); setUndo(null); setHasText(false);
      setInit(d); setTo(d.to); setCc(d.cc); setBcc(d.bcc); setSubject(d.subject); setShowCc(Boolean(d.cc || d.bcc)); setFiles(d.files ?? []); setDraftId(d.draftId); setMsg(null); setSmall(false); setLarge(Boolean(d.reminder)); setDirty(false);
    };
    window.addEventListener(COMPOSE_EVENT, on);
    return () => window.removeEventListener(COMPOSE_EVENT, on);
  }, [init, dirty]);

  // the opening text goes into the editor once it is on the screen
  useEffect(() => { if (init && editor.current) { editor.current.innerHTML = pending.current ? safeHtml(pending.current) : "<p><br></p>"; if (init.mode === "new" || init.mode === "reply" || init.mode === "replyall" || init.mode === "forward") editor.current.focus(); } }, [init]);

  // what the person wrote is everything before the quoted mail (the part marked mail-quote)
  const mine = useCallback((): ChildNode[] => {
    const out: ChildNode[] = [];
    for (const n of Array.from(editor.current?.childNodes ?? [])) { if (n instanceof HTMLElement && n.classList.contains("mail-quote")) break; out.push(n); }
    return out;
  }, []);
  const myText = useCallback(() => mine().map((n) => (n instanceof HTMLElement ? n.innerText : n.textContent ?? "")).join("\n").trim(), [mine]);
  const syncText = useCallback(() => setHasText(myText().length > 0), [myText]);

  const runAi = useCallback(async (instruction: string) => {
    if (!init || aiBusy || !editor.current) return;
    const existing = myText();
    setAiBusy(true); setAiMsg(null);
    try {
      const r = await fetch("/api/mail/assist", { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify(existing ? { mode: "refine", instruction, text: existing } : { mode: "write", instruction, original: init.original, subject: init.subject }) });
      const j = (await r.json().catch(() => ({}))) as { ok?: boolean; html?: string; error?: string };
      if (!r.ok || !j.ok || !j.html) { setAiMsg(j.error ?? "The AI could not answer."); return; }
      const ed = editor.current;
      const before = mine();
      setUndo(before.map((n) => (n instanceof HTMLElement ? n.outerHTML : n.textContent ?? "")).join(""));
      const holder = document.createElement("div");
      holder.innerHTML = safeHtml(j.html);
      const quote = before.length ? before[before.length - 1].nextSibling : ed.querySelector(".mail-quote");
      before.forEach((n) => n.remove());
      const first = ed.querySelector(".mail-quote");
      const at = first ?? quote ?? null;
      for (const n of Array.from(holder.childNodes)) ed.insertBefore(n, at);
      setDirty(true); syncText(); setAi("");
      setAiMsg("Written by the AI: read it and change what you like before you send.");
    } catch { setAiMsg("The connection failed. Please try again."); } finally { setAiBusy(false); }
  }, [init, aiBusy, myText, mine, syncText]);

  const undoAi = () => {
    if (undo === null || !editor.current) return;
    mine().forEach((n) => n.remove());
    const holder = document.createElement("div");
    holder.innerHTML = safeHtml(undo || "<p><br></p>");
    const at = editor.current.querySelector(".mail-quote");
    for (const n of Array.from(holder.childNodes)) editor.current.insertBefore(n, at);
    setUndo(null); setAiMsg(null); syncText();
  };

  // "Draft a reply with AI" opens the window and has the text written at once
  useEffect(() => {
    if (!init || init.assist === undefined || autoDone.current === init || !editor.current) return;
    autoDone.current = init;
    void runAi(init.assist);
  }, [init, runAi]);

  const cmd = (c: string, v?: string) => { editor.current?.focus(); document.execCommand(c, false, v); setDirty(true); };
  const addLink = async () => {
    const sel = window.getSelection(), at = sel?.rangeCount && editor.current?.contains(sel.anchorNode) ? sel.getRangeAt(0).cloneRange() : null; // the words that become the link: the question takes the cursor away
    if (!at || at.collapsed) { await tell("Select the words first", "Mark the words in your mail that should become the link, then press the link button."); return; }
    const u = await askText("Add a link", "Add the link", { label: "Link address", placeholder: "https://…" });
    if (!u) return;
    const url = /^(https?:\/\/|mailto:)/i.test(u) ? u : /^[^\s:/]+\.[^\s:]+$/.test(u) ? `https://${u}` : null;
    if (!url) { await tell("That is not a web address", "A link starts with https:// or is an address like www.sambhavpipes.com."); return; }
    editor.current?.focus();
    const now = window.getSelection(); now?.removeAllRanges(); now?.addRange(at);
    cmd("createLink", url);
  };
  const attach = (list: FileList | null) => {
    if (!list) return;
    const next = [...files, ...Array.from(list)];
    if (next.reduce((a, f) => a + f.size, 0) > MAX_BYTES) { setMsg({ ok: false, text: "Attachments can be about 3.5 MB in all, for now." }); return; }
    setFiles(next); setDirty(true); setMsg(null);
  };

  const form = useCallback((action: "send" | "draft" | "discard") => {
    const f = new FormData();
    if (!init) return f;
    f.set("action", action); f.set("mb", init.mb); f.set("to", to); f.set("cc", cc); f.set("bcc", bcc); f.set("subject", subject);
    f.set("html", editor.current?.innerHTML ?? ""); f.set("text", editor.current?.innerText ?? "");
    if (init.threadId) f.set("threadId", init.threadId); if (init.inReplyTo) f.set("inReplyTo", init.inReplyTo); if (init.references) f.set("references", init.references);
    if (draftId) f.set("draftId", draftId); if (init.fwdMessageId) f.set("fwd", init.fwdMessageId);
    if (init.reminder) f.set("reminder", JSON.stringify(init.reminder));
    if (init.quotation) f.set("quotation", init.quotation);
    files.forEach((x) => f.append("files", x));
    return f;
  }, [init, to, cc, bcc, subject, draftId, files]);

  async function run(action: "send" | "draft") {
    if (busy) return;
    setBusy(action); setMsg(null);
    try {
      const r = await fetch("/api/mail/send", { method: "POST", body: form(action) });
      const j = (await r.json().catch(() => ({}))) as { ok?: boolean; error?: string; draftId?: string };
      if (!r.ok || !j.ok) { setMsg({ ok: false, text: j.error ?? "It could not be done." }); return; }
      if (action === "draft") { if (j.draftId) setDraftId(j.draftId); setDirty(false); setMsg({ ok: true, text: "Saved as a draft." }); router.refresh(); onDone?.(false); return; }
      setInit(null); setDirty(false); router.refresh();
      offerUndo({ label: "Message sent" });
      onDone?.(true);
    } catch { setMsg({ ok: false, text: "The connection failed. Please try again." }); } finally { setBusy(null); }
  }
  async function discard() {
    if (!init) return;
    if ((dirty || draftId) && !(await askYes(draftId ? "Delete this draft?" : "Discard this mail? What you wrote will be lost.", draftId ? "Delete" : "Discard", true))) return;
    if (draftId) { await fetch("/api/mail/send", { method: "POST", body: form("discard") }).catch(() => {}); router.refresh(); }
    setInit(null); setDirty(false);
  }
  async function close() {
    if (dirty && !(await askYes("Close without saving? What you wrote will be lost. Use “Save draft” to keep it.", "Close without saving", true))) return;
    setInit(null); setDirty(false);
  }

  if (!init) return null;
  return (
    <div className={"fixed bottom-0 right-3 z-[60] flex flex-col " + (large && !small ? "w-[min(62rem,calc(100vw-1.5rem))]" : "w-[min(36rem,calc(100vw-1.5rem))]") + " overflow-hidden rounded-t-xl border border-line bg-card shadow-2xl"} role="dialog" aria-label={init.title}>
      <div className="flex items-center gap-1 bg-steel px-3 py-2 text-steel-ink">
        <button type="button" onClick={() => setSmall((s) => !s)} className="flex-1 truncate text-left text-[0.9rem] font-semibold">{subject.trim() ? `${init.title}: ${subject}` : init.title}</button>
        <button type="button" onClick={() => setSmall((s) => !s)} className="rounded p-1 hover:bg-white/10" aria-label="Minimise"><Minus className="h-4 w-4" /></button>
        {!small && <button type="button" onClick={() => setLarge(!large)} className="hidden rounded p-1 hover:bg-white/10 sm:block" aria-label={large ? "Smaller window" : "Larger window"} title={large ? "Smaller window" : "Larger window"}>{large ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}</button>}
        <button type="button" onClick={() => void close()} className="rounded p-1 hover:bg-white/10" aria-label="Close"><X className="h-4 w-4" /></button>
      </div>
      {!small && (
        <>
          <p className="border-b border-line px-3 py-1.5 text-[0.82rem] text-muted">From <span className="font-medium text-ink">{init.address}</span></p>
          <div className="relative">
            <input value={to} onChange={(e) => { setTo(e.target.value); setDirty(true); }} placeholder="To" aria-label="To" className={box + " pr-16"} autoComplete="off" />
            {!showCc && <button type="button" onClick={() => setShowCc(true)} className="absolute right-3 top-1.5 text-[0.8rem] text-muted hover:text-ink">Cc Bcc</button>}
          </div>
          {showCc && <><input value={cc} onChange={(e) => { setCc(e.target.value); setDirty(true); }} placeholder="Cc" aria-label="Cc" className={box} autoComplete="off" /><input value={bcc} onChange={(e) => { setBcc(e.target.value); setDirty(true); }} placeholder="Bcc" aria-label="Bcc" className={box} autoComplete="off" /></>}
          <input value={subject} onChange={(e) => { setSubject(e.target.value); setDirty(true); }} placeholder="Subject" aria-label="Subject" className={box} autoComplete="off" />
          <div ref={editor} contentEditable suppressContentEditableWarning onInput={() => { setDirty(true); syncText(); }} role="textbox" aria-multiline="true" aria-label="Message"
            className={(large ? "h-[52vh] " : "max-h-[48vh] min-h-[16rem] ") + "overflow-y-auto bg-white px-3 py-2 text-[0.92rem] leading-relaxed text-[#1a2530] outline-none [&_a]:text-[#0a76ad] [&_blockquote]:border-l [&_blockquote]:pl-2 [&_p]:mb-2 [&_ol]:ml-5 [&_ol]:list-decimal [&_ul]:ml-5 [&_ul]:list-disc"} />
          <div className="space-y-1.5 border-t border-line px-3 py-2">
            <div className="flex items-center gap-2 rounded-full bg-surface px-3 py-1.5">
              {aiBusy ? <Loader2 className="h-4 w-4 shrink-0 animate-spin text-brand" /> : <Sparkles className="h-4 w-4 shrink-0 text-brand" />}
              <input value={ai} onChange={(e) => setAi(e.target.value)} disabled={aiBusy} aria-label="Ask the AI"
                onKeyDown={(e) => { if (e.key === "Enter" && ai.trim()) { e.preventDefault(); void runAi(ai.trim()); } }}
                placeholder={hasText ? "Tell the AI how to change it, e.g. make it shorter" : init.original ? "Describe your reply and press Enter (or leave empty and press Enter to suggest one)" : "Describe your message and press Enter"}
                className="min-w-0 flex-1 bg-transparent text-[0.88rem] outline-none" />
              {!hasText && init.original && !ai.trim() && <button type="button" disabled={aiBusy} onClick={() => void runAi("")} className="shrink-0 text-[0.8rem] font-medium text-brand hover:underline">Suggest a reply</button>}
            </div>
            {hasText && (
              <div className="flex flex-wrap items-center gap-1.5">
                {[["Fix grammar", "Fix spelling and grammar and change nothing else"], ["Shorter", "Make it shorter and to the point"], ["More formal", "Make the tone more formal and professional"], ["Friendlier", "Make the tone warmer and friendlier"]].map(([l, ins]) => (
                  <button key={l} type="button" disabled={aiBusy} onClick={() => void runAi(ins)} className="rounded-full border border-line px-2.5 py-0.5 text-[0.78rem] font-medium hover:border-brand hover:text-brand disabled:opacity-50">{l}</button>
                ))}
              </div>
            )}
            {(aiMsg || undo !== null) && (
              <p className="flex items-center gap-2 text-[0.78rem] text-muted">{aiMsg}{undo !== null && <button type="button" onClick={undoAi} className="inline-flex items-center gap-1 font-medium text-brand hover:underline"><Undo2 className="h-3 w-3" />Undo</button>}</p>
            )}
          </div>
          {(files.length > 0 || (init.fwdCount ?? 0) > 0) && (
            <ul className="flex flex-wrap gap-1.5 border-t border-line px-3 py-2">
              {(init.fwdCount ?? 0) > 0 && <li className="rounded-md bg-surface px-2 py-1 text-[0.78rem] text-muted">{init.fwdCount} attachment{init.fwdCount === 1 ? "" : "s"} of the original mail will go along</li>}
              {files.map((f, i) => <li key={i} className="inline-flex items-center gap-1.5 rounded-md border border-line bg-surface px-2 py-1 text-[0.78rem]"><Paperclip className="h-3 w-3" />{f.name} <span className="text-muted">{size(f.size)}</span><button type="button" onClick={() => { setFiles(files.filter((_, j) => j !== i)); setDirty(true); }} aria-label={`Remove ${f.name}`}><X className="h-3 w-3" /></button></li>)}
            </ul>
          )}
          {msg && <p className={"border-t border-line px-3 py-1.5 text-[0.82rem] " + (msg.ok ? "text-ok" : "text-bad")}>{msg.text}</p>}
          {!canSend && <p className="border-t border-line bg-warn-soft px-3 py-1.5 text-[0.78rem] text-warn">Only an approver, an administrator or the owner can send. Save it as a draft and ask one of them.</p>}
          <div className="flex flex-wrap items-center gap-1 border-t border-line px-2 py-2">
            <button type="button" disabled={!canSend || busy !== null} onClick={() => void run("send")} title={canSend ? "Send" : "Only an approver, an administrator or the owner can send"}
              className="inline-flex items-center gap-1.5 rounded-lg bg-brand px-4 py-1.5 text-sm font-medium text-white hover:bg-brand-dark disabled:opacity-50">{busy === "send" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}Send</button>
            <button type="button" disabled={busy !== null} onClick={() => void run("draft")} className="rounded-lg border border-line px-3 py-1.5 text-sm font-medium hover:bg-surface disabled:opacity-50">{busy === "draft" ? "Saving…" : "Save draft"}</button>
            <span className="mx-1 h-5 w-px bg-line" />
            <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => cmd("bold")} className="rounded p-1.5 hover:bg-surface" aria-label="Bold"><Bold className="h-4 w-4" /></button>
            <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => cmd("italic")} className="rounded p-1.5 hover:bg-surface" aria-label="Italic"><Italic className="h-4 w-4" /></button>
            <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => cmd("underline")} className="rounded p-1.5 hover:bg-surface" aria-label="Underline"><Underline className="h-4 w-4" /></button>
            <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => cmd("insertUnorderedList")} className="rounded p-1.5 hover:bg-surface" aria-label="Bulleted list"><List className="h-4 w-4" /></button>
            <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => cmd("insertOrderedList")} className="rounded p-1.5 hover:bg-surface" aria-label="Numbered list"><ListOrdered className="h-4 w-4" /></button>
            <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => void addLink()} className="rounded p-1.5 hover:bg-surface" aria-label="Link"><Link2 className="h-4 w-4" /></button>
            <label className="cursor-pointer rounded p-1.5 hover:bg-surface" title="Attach files" aria-label="Attach files"><Paperclip className="h-4 w-4" /><input type="file" multiple className="hidden" onChange={(e) => { attach(e.target.files); e.target.value = ""; }} /></label>
            <button type="button" onClick={() => void discard()} className="ml-auto rounded p-1.5 text-muted hover:bg-surface hover:text-bad" aria-label="Discard" title="Discard"><Trash2 className="h-4 w-4" /></button>
          </div>
        </>
      )}
    </div>
  );
}
